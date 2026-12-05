import { clamp } from "./audio-math";
import { AudioOutputBuffer } from "./audio-output-buffer";
import { audioResourceIds } from "./audio-resource-ids";
import { snapshotAudioResources, subscribeAudioResources } from "./audio-resources";
import type { AudioResourceUpdate } from "./audio-resources";
import { defaultAudioThreads, normalizeAudioThreads } from "./audio-threads";
import { clampBar, clampSeekBeat } from "./audio-transport";
import type { AudioCommand, AudioReply, AudioState } from "./audio-transport";
import type { Channel, Song } from "./model";
import { PlaybackClock } from "./playback-clock";

// Playback repeats the loop indefinitely after any intro; seek beyond it to hear the outro.
// Pause releases held notes, clears effect tails and snaps to a bar boundary.
export class AudioEngine {
  public onPosition: ((bar: number, beat: number) => void) | undefined;
  public onError: ((error: Error) => void) | undefined;
  private unsubscribeResources: (() => void) | null = null;
  private context: AudioContext | null = null;
  private node: AudioWorkletNode | null = null;
  private worker: Worker | null = null;
  private ready: Promise<void> | null = null;
  private cancelSetup: (() => void) | null = null;
  private song: Song;
  private state: AudioState = { bar: 0, beat: 0, playing: false };
  private muted: string[] = [];
  private volume = 0.75;
  private threadCount = defaultAudioThreads();
  private frame = 0;
  private generation = 0;
  private readonly pendingAuditions = new Map<number, object>();
  private readonly playbackClock = new PlaybackClock();
  private readonly sentResources = new Set<string>();
  public constructor(song: Song) {
    this.song = song;
  }
  public get playing(): boolean {
    return this.state.playing;
  }
  public get bar(): number {
    return this.state.bar;
  }
  public get beat(): number {
    return this.state.beat;
  }
  public get position(): number {
    return this.bar + this.beat / this.song.beatsPerBar;
  }
  public get playhead(): number {
    return this.playing && this.context
      ? this.playbackClock.position(this.context.currentTime)
      : this.position;
  }
  public get absoluteBeat(): number {
    return this.playhead * this.song.beatsPerBar;
  }
  public setSong(song: Song): void {
    this.song = song;
    const ids = audioResourceIds(this.song);
    this.syncResources(ids);
    this.send({ type: "song", song });
    for (const id of this.sentResources) {
      if (!ids.has(id)) {
        this.send({ type: "resource", update: { type: "remove", id } });
        this.sentResources.delete(id);
      }
    }
    if (this.bar >= song.barCount) {
      this.seek(song.barCount - 1);
    }
  }
  public async play(startBar: number, recording = false): Promise<void> {
    const generation = ++this.generation;
    this.state.bar = clampBar(startBar, this.song.barCount);
    this.state.beat = 0;
    await this.ensure();
    if (generation !== this.generation) {
      return;
    }
    this.state.playing = true;
    this.playbackClock.reset(this.position);
    this.send({
      type: "play",
      bar: this.bar,
      recording,
      generation: ++this.generation,
    });
  }
  public pause(): void {
    // Use the audible cursor, rather than skipping over the worker's queued audio.
    this.state.bar = clampBar(this.playhead, this.song.barCount);
    this.state.beat = 0;
    this.state.playing = false;
    this.playbackClock.reset(this.position);
    this.send({ type: "pause", bar: this.bar, generation: ++this.generation });
  }
  public seek(bar: number, beat = 0): void {
    this.state.bar = clampBar(bar, this.song.barCount);
    this.state.beat = clampSeekBeat(beat, this.song.beatsPerBar);
    this.playbackClock.reset(this.position);
    this.send({ type: "seek", bar: this.bar, beat: this.beat, generation: ++this.generation });
    this.onPosition?.(this.bar, this.beat);
  }
  public setVolume(volume: number): void {
    this.volume = clamp(volume, 0, 1);
    this.send({ type: "volume", volume: this.volume });
  }
  public setThreadCount(count: number): void {
    const threadCount = normalizeAudioThreads(count);
    if (this.threadCount !== threadCount) {
      this.threadCount = threadCount;
      this.send({ type: "threads", threadCount });
    }
  }
  public setMuted(muted: ReadonlySet<string>): void {
    this.muted = [...muted];
    this.send({ type: "muted", muted: this.muted });
  }
  public async audition(channel: Channel, pitch: number): Promise<void> {
    const request = {};
    this.pendingAuditions.set(pitch, request);
    await this.ensure();
    if (this.pendingAuditions.get(pitch) === request) {
      this.pendingAuditions.delete(pitch);
      this.send({ type: "audition", channelId: channel.id, pitch });
    }
  }
  public release(pitch: number): void {
    this.pendingAuditions.delete(pitch);
    this.send({ type: "release", pitch });
  }
  public releaseAll(): void {
    this.pendingAuditions.clear();
    this.send({ type: "releaseAll" });
  }
  public async close(): Promise<void> {
    this.pendingAuditions.clear();
    this.generation++;
    this.cancelSetup?.();
    this.cancelSetup = null;
    this.unsubscribeResources?.();
    this.unsubscribeResources = null;
    this.worker?.terminate();
    this.worker = null;
    this.sentResources.clear();
    this.node?.disconnect();
    this.node = null;
    const { context } = this;
    this.context = null;
    this.ready = null;
    this.state.playing = false;
    if (context) {
      await context.close();
    }
  }
  private readonly sendResource = (update: AudioResourceUpdate): void => {
    if (!this.worker || !audioResourceIds(this.song).has(update.id)) {
      return;
    }
    if (update.type === "remove") {
      if (!this.sentResources.delete(update.id)) {
        return;
      }
    } else {
      this.sentResources.add(update.id);
    }
    this.send({ type: "resource", update });
  };
  private syncResources(ids: ReadonlySet<string>): void {
    if (!this.worker) {
      return;
    }
    const missing = new Set([...ids].filter((id) => !this.sentResources.has(id)));
    for (const update of snapshotAudioResources(missing)) {
      this.sendResource(update);
    }
  }
  private send(command: AudioCommand): void {
    this.worker?.postMessage(command);
  }
  private receive(reply: AudioReply): void {
    if (reply.type !== "block" && reply.type !== "consumed") {
      return;
    }
    if (reply.generation !== this.generation) {
      return;
    }
    if (reply.type === "consumed") {
      this.playbackClock.consumed(reply.id, reply.time);
      return;
    }
    this.state = reply.state;
    const block =
      reply.block.end < reply.block.start && reply.block.start >= this.song.loopEnd
        ? { ...reply.block, loopEnd: this.song.barCount }
        : reply.block;
    this.playbackClock.enqueue(block);
    if (++this.frame % 4 === 0) {
      const position = this.playhead;
      const bar = Math.floor(position);
      if (this.playing) {
        this.onPosition?.(bar, (position - bar) * this.song.beatsPerBar);
      }
    }
  }
  private async setup(): Promise<void> {
    if (typeof SharedArrayBuffer !== "function" || typeof Atomics.waitAsync !== "function") {
      throw new TypeError(
        "Audio playback requires a cross-origin isolated page and a current browser.",
      );
    }
    const context = new AudioContext({ latencyHint: "interactive" });
    this.context = context;
    const cancellation = Promise.withResolvers<undefined>();
    const cancel = (): void => {
      cancellation.resolve(undefined);
    };
    this.cancelSetup = cancel;
    try {
      const { buffer: output } = AudioOutputBuffer.create(context.sampleRate, context.baseLatency);
      const moduleLoad = context.audioWorklet.addModule(
        new URL("./audio-worklet.js", document.baseURI).href,
      );
      await Promise.race([moduleLoad, cancellation.promise]);
      if (this.context !== context) {
        return;
      }
      const node = new AudioWorkletNode(context, "slope-output", {
        numberOfInputs: 0,
        numberOfOutputs: 1,
        outputChannelCount: [2],
        processorOptions: { output },
      });
      this.node = node;
      const worker = new Worker(new URL("./audio-worker.js", document.baseURI), { type: "module" });
      this.worker = worker;
      node.connect(context.destination);
      await Promise.race([
        cancellation.promise,
        new Promise<void>((resolve, reject) => {
          let initialized = false;
          const fail = (error: Error): void => {
            if (initialized) {
              if (this.worker !== worker) {
                return;
              }
              void this.close().catch(() => undefined);
              this.onError?.(error);
            } else {
              reject(error);
            }
          };
          worker.addEventListener("error", (event) => {
            fail(new Error(event.message || "Audio synthesis worker failed."));
          });
          worker.addEventListener("messageerror", () => {
            fail(new Error("Audio synthesis worker reply could not be deserialized."));
          });
          node.addEventListener("processorerror", () => {
            fail(new Error("Audio output processor failed."));
          });
          worker.addEventListener("message", (event: MessageEvent<AudioReply>) => {
            if (event.data.type === "ready") {
              initialized = true;
              resolve();
            } else if (event.data.type === "error") {
              fail(new Error(event.data.message));
            } else {
              this.receive(event.data);
            }
          });
          this.unsubscribeResources = subscribeAudioResources(this.sendResource);
          this.syncResources(audioResourceIds(this.song));
          const command: AudioCommand = {
            type: "init",
            song: this.song,
            sampleRate: context.sampleRate,
            threadCount: this.threadCount,
            bar: this.bar,
            beat: this.beat,
            playing: this.playing,
            recording: false,
            muted: this.muted,
            volume: this.volume,
            generation: this.generation,
            output,
          };
          this.send(command);
        }),
      ]);
    } catch (error) {
      if (this.context === context) {
        await this.close();
      }
      throw error;
    } finally {
      if (this.cancelSetup === cancel) {
        this.cancelSetup = null;
      }
    }
  }
  private async ensure(): Promise<void> {
    this.ready ??= this.setup();
    await this.ready;
    if (this.context?.state === "suspended") {
      await this.context.resume();
    }
  }
}
