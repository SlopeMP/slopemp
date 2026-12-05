import { audioBlockFrames, AudioOutputBuffer, nextAudioBlock } from "./audio-output-buffer";
import { applyAudioResourceUpdate } from "./audio-resources";
import type { AudioResourceUpdate } from "./audio-resources";
import { AudioThreadPool } from "./audio-thread-pool";
import { normalizeAudioThreads } from "./audio-threads";
import {
  applyTransportCommand,
  configureRenderer,
  isDedicatedWorker,
  rendererPosition,
  updateLiveAuditions,
} from "./audio-transport";
import type { AudioCommand, AudioReply } from "./audio-transport";
import { SongRenderer } from "./song-renderer";

const refillBlocksPerYield = 2;

// Commands and rendering share a block boundary across all workers. In particular,
// an edit received during synthesis cannot apply a new tempo to only half the mix.
export class AudioWorkerSession {
  private renderer: SongRenderer | null = null;
  private pool: AudioThreadPool | null = null;
  private output: AudioOutputBuffer | null = null;
  private volume = 0.75;
  private threadCount = 1;
  private observedRead = 0;
  private queued = 0;
  private pendingCommands = 0;
  private work: Promise<void> = Promise.resolve();
  private readonly live = new Map<number, string>();
  private readonly resources = new Map<string, AudioResourceUpdate>();
  private readonly report: (reply: AudioReply) => void;

  public constructor(report: (reply: AudioReply) => void) {
    this.report = report;
  }

  public async handle(command: AudioCommand): Promise<void> {
    this.pendingCommands++;
    await this.enqueue(async () => {
      this.pendingCommands--;
      await this.apply(command);
      if (this.output) {
        await this.fillAudio(this.output);
      }
    });
  }

  private async enqueue(task: () => Promise<void>): Promise<void> {
    const previous = this.work;
    this.work = (async (): Promise<void> => {
      await previous;
      try {
        await task();
      } catch (error) {
        this.report({ type: "error", message: String(error) });
      }
    })();
    await this.work;
  }

  private async apply(command: AudioCommand): Promise<void> {
    if (command.type === "resource") {
      const { update } = command;
      if (update.type === "remove") {
        this.resources.delete(update.id);
      } else {
        this.resources.set(update.id, update);
      }
      applyAudioResourceUpdate(update);
      this.pool?.update(command);
      return;
    }
    if (command.type === "init") {
      if (this.output) {
        throw new Error("Audio synthesis is already initialized.");
      }
      const output = new AudioOutputBuffer(command.output);
      const renderer = new SongRenderer(command.song, command.sampleRate, command.bar, undefined, {
        channelIds: new Set(),
      });
      configureRenderer(renderer, command);
      this.renderer = renderer;
      this.volume = command.volume;
      this.threadCount = normalizeAudioThreads(command.threadCount);
      this.output = output;
      this.createPool(renderer);
      await this.restart(output, command.generation);
      this.report({ type: "ready" });
      void this.refillOnRead(output);
      return;
    }
    const { renderer, pool, output } = this;
    if (!renderer || !pool || !output) {
      return;
    }
    if (command.type === "threads") {
      const count = normalizeAudioThreads(command.threadCount);
      if (count !== this.threadCount) {
        this.threadCount = count;
        pool.close();
        this.createPool(renderer);
      }
      return;
    }
    if (command.type === "volume") {
      this.volume = command.volume;
      return;
    }
    updateLiveAuditions(this.live, command);
    applyTransportCommand(renderer, command);
    pool.update(command, rendererPosition(renderer));
    if ("generation" in command) {
      await this.restart(output, command.generation);
    }
  }

  private createPool(renderer: SongRenderer): void {
    this.pool = new AudioThreadPool(
      {
        song: renderer.song,
        sampleRate: renderer.sampleRate,
        ...rendererPosition(renderer),
        playing: renderer.playing,
        recording: renderer.recording,
        muted: [...renderer.muted],
        threadCount: this.threadCount,
      },
      [...this.resources.values()],
    );
    for (const [pitch, channelId] of this.live) {
      this.pool.update({ type: "audition", channelId, pitch });
    }
  }

  private async restart(output: AudioOutputBuffer, generation: number): Promise<void> {
    this.collectConsumed(output);
    output.generation = generation;
    this.queued = 0;
    await this.fillAudio(output);
  }

  private async refillOnRead(output: AudioOutputBuffer): Promise<void> {
    try {
      for (;;) {
        // Wait outside the command queue so transport edits can run while audio is suspended.
        await output.waitForRead(this.observedRead);
        await this.enqueue(async () => {
          await this.fillAudio(output);
        });
      }
    } catch (error) {
      this.report({ type: "error", message: String(error) });
    }
  }

  private collectConsumed(output: AudioOutputBuffer): void {
    const { readIndex: read, generation } = output;
    while (this.observedRead !== read) {
      const id = this.observedRead;
      this.observedRead = nextAudioBlock(id);
      if (output.blockGeneration(id) === generation) {
        this.queued--;
        this.report({ type: "consumed", generation, id, time: output.consumedTime(id) });
      }
    }
  }

  private async fillAudio(output: AudioOutputBuffer): Promise<void> {
    const { renderer, pool } = this;
    if (!renderer || !pool) {
      return;
    }
    this.collectConsumed(output);
    let blocksUntilYield = 1;
    // Reclaim a slot only after recording its playback time.
    while (this.needsAudio(output)) {
      await this.writeAudio(output, renderer, pool);
      this.queued++;
      if (--blocksUntilYield === 0 && this.needsAudio(output)) {
        // Yield after the first block for commands, then amortize timer delays during catch-up.
        await new Promise<void>((resolve) => {
          setTimeout(resolve, 0);
        });
        blocksUntilYield = refillBlocksPerYield;
      }
    }
  }

  private needsAudio(output: AudioOutputBuffer): boolean {
    return (
      this.pendingCommands === 0 &&
      this.queued < output.queuedBlocks &&
      output.hasSpace(this.observedRead)
    );
  }

  private async writeAudio(
    output: AudioOutputBuffer,
    renderer: SongRenderer,
    pool: AudioThreadPool,
  ): Promise<void> {
    const start = renderer.bar + renderer.beat / renderer.song.beatsPerBar;
    const { left, right } = await pool.renderBlock(renderer, audioBlockFrames);
    const gain = Math.max(0, Math.min(1, this.volume)) ** 2;
    for (let index = 0; index < audioBlockFrames; index++) {
      left[index] = (left[index] ?? 0) * gain;
      right[index] = (right[index] ?? 0) * gain;
    }
    this.report({
      type: "block",
      generation: output.generation,
      block: {
        id: output.writeIndex,
        start,
        end: renderer.bar + renderer.beat / renderer.song.beatsPerBar,
        duration: audioBlockFrames / renderer.sampleRate,
        loopStart: renderer.song.loopStart,
        loopEnd: renderer.song.loopEnd,
      },
      state: {
        bar: renderer.bar,
        beat: renderer.beat,
        playing: renderer.playing,
      },
    });
    output.writeBlock(left, right);
  }
}

declare const postMessage: (reply: AudioReply) => void;

if (isDedicatedWorker()) {
  const session = new AudioWorkerSession((reply) => {
    postMessage(reply);
  });
  addEventListener("message", (event: MessageEvent<AudioCommand>) => {
    void session.handle(event.data);
  });
}
