import { expect, mock, spyOn, test } from "bun:test";

import { AudioEngine, SongRenderer } from "../../src/audio";
import type { AudioCommand, AudioReply } from "../../src/audio";
import { audioBlockFrames, AudioOutputBuffer } from "../../src/audio-output-buffer";
import { AudioThreadPool } from "../../src/audio-thread-pool";
import { AudioTrackSession } from "../../src/audio-track-session";
import { AudioWorkerSession } from "../../src/audio-worker";
import { createInstrument } from "../../src/instruments";
import { createNote, createSong, required } from "../../src/model";

const fixture = async (
  sampleRate = 8000,
  baseLatency = 0,
): Promise<{
  song: ReturnType<typeof createSong>;
  output: AudioOutputBuffer;
  replies: AudioReply[];
  session: AudioWorkerSession;
  whenWritten: (id: number) => Promise<void>;
}> => {
  const song = createSong();
  song.channels = song.channels.slice(0, 1);
  const channel = required(song.channels[0]);
  channel.instruments = [createInstrument("Custom chip wave")];
  channel.cells.fill(1);
  required(channel.patterns[1]).notes = [createNote(0, song.beatsPerBar, 48)];
  const output = AudioOutputBuffer.create(sampleRate, baseLatency);
  const replies: AudioReply[] = [];
  const waiting = new Map<number, () => void>();
  const session = new AudioWorkerSession((reply) => {
    replies.push(reply);
    if (reply.type === "block") {
      waiting.get(reply.block.id)?.();
      waiting.delete(reply.block.id);
    }
  });
  await session.handle({
    type: "init",
    song,
    sampleRate,
    threadCount: 1,
    bar: 0,
    beat: 0,
    playing: true,
    recording: false,
    muted: [],
    volume: 1,
    output: output.buffer,
    generation: 0,
  });
  return {
    song,
    output,
    replies,
    session,
    whenWritten: async (id): Promise<void> => {
      await new Promise<void>((resolve) => {
        waiting.set(id, resolve);
      });
    },
  };
};

test("the synthesis worker replenishes shared audio independently and retains audio through edits", async () => {
  const { song, output, replies, session, whenWritten } = await fixture();
  const queuedAudioBlocks = output.queuedBlocks;
  expect(output.writeIndex).toBe(queuedAudioBlocks);
  expect(replies.at(-1)).toEqual({ type: "ready" });
  const reference = new SongRenderer(song, 8000);
  const verifyBlock = (index: number): void => {
    const left = new Float32Array(audioBlockFrames);
    const right = new Float32Array(audioBlockFrames);
    reference.process(left, right);
    expect(output.block(index)).toEqual({ left, right });
  };
  for (let index = 0; index < queuedAudioBlocks; index++) {
    verifyBlock(index);
  }
  const edited = structuredClone(song);
  edited.loopStart = 1;
  await session.handle({ type: "song", song: edited });
  expect(output.writeIndex).toBe(queuedAudioBlocks);
  for (let index = 0; index < 12; index++) {
    const id = index + queuedAudioBlocks;
    const written = whenWritten(id);
    const time = 10 + (index + 1) * (audioBlockFrames / 8000);
    output.release(index, time);
    await written;
    expect(output.writeIndex).toBe(id + 1);
    verifyBlock(id);
    expect(replies.at(-2)).toEqual({ type: "consumed", generation: 0, id: index, time });
    expect(replies.at(-1)).toMatchObject({
      type: "block",
      generation: 0,
      block: { id, duration: audioBlockFrames / 8000 },
    });
  }
});

test("transport resets skip stale blocks and wait for space without blocking commands", async () => {
  const { song, output, replies, session, whenWritten } = await fixture(48_000, 0.02);
  const queuedAudioBlocks = output.queuedBlocks;
  await session.handle({ type: "seek", bar: 2, beat: 0.5, generation: 1 });
  expect(output.generation).toBe(1);
  expect(output.writeIndex).toBe(2 * queuedAudioBlocks);
  expect(replies.at(-queuedAudioBlocks)).toMatchObject({
    type: "block",
    generation: 1,
    block: { id: queuedAudioBlocks, start: 2 + 0.5 / song.beatsPerBar },
  });
  await session.handle({ type: "pause", bar: 2, generation: 2 });
  expect(output.generation).toBe(2);
  expect(output.writeIndex).toBe(2 * queuedAudioBlocks);
  const written = whenWritten(3 * queuedAudioBlocks - 1);
  for (let index = 0; index < 2 * queuedAudioBlocks; index++) {
    expect(output.blockGeneration(index)).toBe(index < queuedAudioBlocks ? 0 : 1);
    output.release(index);
  }
  await written;
  expect(output.writeIndex).toBe(3 * queuedAudioBlocks);
  expect(replies.some((reply) => reply.type === "consumed")).toBe(false);
  for (let index = 2 * queuedAudioBlocks; index < 3 * queuedAudioBlocks; index++) {
    expect(output.blockGeneration(index)).toBe(2);
    const { left, right } = output.block(index);
    expect(left.every((value) => value === 0)).toBe(true);
    expect(right.every((value) => value === 0)).toBe(true);
  }
});

test("the synthesis worker refills a device-sized queue after batched audio consumption", async () => {
  const sampleRate = 96_000;
  const { song, output, session, whenWritten } = await fixture(sampleRate, 0.02);
  const reference = new SongRenderer(song, sampleRate);
  const queued = output.queuedBlocks;
  expect((queued * audioBlockFrames) / sampleRate).toBeGreaterThanOrEqual(0.04);
  for (let pass = 0; pass < 3; pass++) {
    const start = output.readIndex;
    const written = whenWritten(output.writeIndex + queued - 1);
    for (let offset = 0; offset < queued; offset++) {
      const id = start + offset;
      const left = new Float32Array(audioBlockFrames);
      const right = new Float32Array(audioBlockFrames);
      reference.process(left, right);
      expect(output.block(id)).toEqual({ left, right });
      output.release(id, 10 + ((id + 1) * audioBlockFrames) / sampleRate);
    }
    await written;
    expect(output.writeIndex - output.readIndex).toBe(queued);
  }
  await session.handle({ type: "pause", bar: 0, generation: 1 });
});

test("fresh engine playback replaces initialization silence without doubling the queue", async () => {
  const commands: AudioCommand[] = [];
  const replies: AudioReply[] = [];
  const sessions: AudioWorkerSession[] = [];
  class FakeWorker extends EventTarget {
    private readonly session: AudioWorkerSession;
    public constructor() {
      super();
      this.session = new AudioWorkerSession((reply) => {
        replies.push(reply);
        this.dispatchEvent(new MessageEvent("message", { data: reply }));
      });
      sessions.push(this.session);
    }
    public postMessage(command: AudioCommand): void {
      commands.push(command);
      void this.session.handle(command);
    }
    public terminate(): void {
      // The worker runs in process in this fixture.
    }
  }
  class FakeContext {
    public readonly sampleRate = 8000;
    public readonly baseLatency = 0;
    public readonly currentTime = 10;
    public readonly state = "running";
    public readonly destination = {};
    public readonly audioWorklet = {
      addModule: mock<() => Promise<void>>().mockResolvedValue(undefined),
    };
    public readonly close = mock<() => Promise<void>>().mockResolvedValue(undefined);
  }
  class FakeNode extends EventTarget {
    public connect(): void {
      // No audio graph is needed for the worker assertions.
    }
    public disconnect(): void {
      // The fixture has no audio connection to release.
    }
  }
  const globals = {
    AudioContext: FakeContext,
    AudioWorkletNode: FakeNode,
    Worker: FakeWorker,
    document: { baseURI: "https://example.com/" },
  };
  const previous = new Map(
    Object.keys(globals).map((key) => [key, Object.getOwnPropertyDescriptor(globalThis, key)]),
  );
  const song = createSong();
  song.channels = song.channels.slice(0, 1);
  const channel = required(song.channels[0]);
  channel.instruments = [createInstrument("Custom chip wave")];
  channel.cells.fill(1);
  required(channel.patterns[1]).notes = [createNote(0, song.beatsPerBar, 48)];
  const engine = new AudioEngine(song);
  engine.setThreadCount(1);
  try {
    Object.assign(globalThis, globals);
    await engine.play(0);
    const init = required(commands.find((command) => command.type === "init"));
    const play = required(commands.find((command) => command.type === "play"));
    expect(play.generation).toBeGreaterThan(init.generation);
    const output = new AudioOutputBuffer(init.output);
    const worker = required(sessions[0]);
    // Wait for the posted play command to finish rendering its scheduling margin.
    await worker.handle({ type: "volume", volume: 1 });
    const queued = output.queuedBlocks;
    expect(output.writeIndex).toBe(2 * queued);
    for (let id = 0; id < queued; id++) {
      expect(output.blockGeneration(id)).toBe(init.generation);
      expect(output.block(id).left.every((sample) => sample === 0)).toBe(true);
      output.release(id);
    }
    // The worklet releases stale blocks without consumed timestamps.
    await worker.handle({ type: "volume", volume: 1 });
    expect(replies.some((reply) => reply.type === "consumed")).toBe(false);
    expect(output.writeIndex - output.readIndex).toBe(queued);
    for (let id = queued; id < 2 * queued; id++) {
      expect(output.blockGeneration(id)).toBe(play.generation);
      output.release(id, 10 + id);
    }
    await worker.handle({ type: "volume", volume: 1 });
    // A read wakeup can enqueue behind the command; wait for its refill.
    await new Promise<void>((resolve) => {
      setTimeout(resolve, 0);
    });
    await worker.handle({ type: "volume", volume: 1 });
    expect(output.writeIndex - output.readIndex).toBe(queued);
    expect(replies.filter((reply) => reply.type === "consumed")).toHaveLength(queued);
  } finally {
    await engine.close();
    for (const [key, descriptor] of previous) {
      if (descriptor) {
        Object.defineProperty(globalThis, key, descriptor);
      } else {
        Reflect.deleteProperty(globalThis, key);
      }
    }
  }
});

test("transport and song edits pass the resulting clock to the pool and every track", async () => {
  const { song, session } = await fixture();
  const update = spyOn(AudioThreadPool.prototype, "update");
  const synchronize = spyOn(SongRenderer.prototype, "synchronizeClock");
  try {
    for (const command of [
      { type: "seek", bar: 5, beat: 0.5, generation: 1 },
      { type: "play", bar: 4, recording: true, generation: 2 },
      { type: "pause", bar: 3, generation: 3 },
    ] satisfies AudioCommand[]) {
      await session.handle(command);
      const position = required(update.mock.calls.at(-1)?.[1]);
      expect(position.bar).toBe(command.bar);
      expect(position.beat).toBe(command.type === "seek" ? command.beat : 0);
      expect(position.clock).toMatchObject({ bar: position.bar, beat: position.beat });
      expect(synchronize.mock.calls.some(([clock]) => clock === position.clock)).toBe(true);
    }
    const edited = structuredClone(song);
    edited.barCount = 2;
    edited.channels.push(required(createSong().channels[1]));
    await session.handle({ type: "song", song: edited });
    const position = required(update.mock.calls.at(-1)?.[1]);
    expect(position.bar).toBe(1);
    expect(position.beat).toBe(0);
    const config = {
      song: edited,
      sampleRate: 8000,
      ...position,
      playing: false,
      recording: false,
      muted: [],
      threadCount: 1,
    };
    const tracks = new AudioTrackSession(config, [required(edited.channels[0]).id]);
    synchronize.mockClear();
    tracks.update(
      { type: "song", song: edited },
      edited.channels.map((channel) => channel.id),
      position,
    );
    expect(synchronize.mock.calls).toHaveLength(2);
    for (const [clock] of synchronize.mock.calls) {
      expect(clock).toEqual(required(position.clock));
    }
    tracks.close();
  } finally {
    update.mockRestore();
    synchronize.mockRestore();
  }
});

test("incoming commands interrupt refilling and volume resumes the remaining blocks", async () => {
  const { session, output } = await fixture(96_000, 0.02);
  const queued = output.queuedBlocks;
  const render = spyOn(AudioThreadPool.prototype, "renderBlock");
  try {
    const seek = session.handle({ type: "seek", bar: 2, beat: 0, generation: 1 });
    await new Promise<void>((resolve) => {
      setTimeout(resolve, 0);
    });
    expect(render.mock.calls.length).toBe(1);
    const pause = session.handle({ type: "pause", bar: 1, generation: 2 });
    await seek;
    expect(render.mock.calls.length).toBeLessThan(queued);
    await pause;
    expect(output.generation).toBe(2);
    // Consume all occupied slots so a read wakeup has several blocks to refill.
    const end = output.writeIndex;
    for (let id = output.readIndex; id < end; id++) {
      output.release(id);
    }
    render.mockClear();
    await new Promise<void>((resolve) => {
      setTimeout(resolve, 0);
    });
    expect(render.mock.calls.length).toBe(1);
    await session.handle({ type: "volume", volume: 0.5 });
    expect(output.writeIndex - output.readIndex).toBe(queued);
  } finally {
    render.mockRestore();
  }
});

test("engine worker messageerror rejects setup or reports runtime failure and closes", async () => {
  for (const initialized of [false, true]) {
    const workers: FakeWorker[] = [];
    let terminated = false;
    let closed = false;
    let disconnected = false;
    class FakeWorker extends EventTarget {
      public constructor() {
        super();
        workers.push(this);
      }
      public postMessage(command: AudioCommand): void {
        if (command.type === "init") {
          this.dispatchEvent(
            initialized
              ? new MessageEvent("message", { data: { type: "ready" } })
              : new Event("messageerror"),
          );
        }
      }
      public terminate(): void {
        terminated = true;
      }
    }
    class FakeContext {
      public readonly sampleRate = 8000;
      public readonly baseLatency = 0;
      public readonly currentTime = 0;
      public readonly state = "running";
      public readonly destination = {};
      public readonly audioWorklet = {
        addModule: mock<() => Promise<void>>().mockResolvedValue(undefined),
      };
      public async close(): Promise<void> {
        closed = true;
        await Promise.resolve();
      }
    }
    class FakeNode extends EventTarget {
      public connect(): undefined {
        return undefined;
      }
      public disconnect(): void {
        disconnected = true;
      }
    }
    const globals = {
      Worker: FakeWorker,
      AudioContext: FakeContext,
      AudioWorkletNode: FakeNode,
      document: { baseURI: "https://example.com/" },
    };
    const previous = new Map(
      Object.keys(globals).map((key) => [key, Object.getOwnPropertyDescriptor(globalThis, key)]),
    );
    const engine = new AudioEngine(createSong());
    const errors: Error[] = [];
    engine.onError = (error): void => {
      errors.push(error);
    };
    try {
      Object.assign(globalThis, globals);
      if (initialized) {
        await engine.play(0);
        required(workers[0]).dispatchEvent(new Event("messageerror"));
        expect(errors.map((error) => error.message)).toEqual([
          "Audio synthesis worker reply could not be deserialized.",
        ]);
      } else {
        // eslint-disable-next-line @typescript-eslint/no-confusing-void-expression -- Bun types async matchers as void.
        await expect(engine.play(0)).rejects.toThrow(
          "Audio synthesis worker reply could not be deserialized.",
        );
      }
      expect(terminated).toBe(true);
      expect(closed).toBe(true);
      expect(disconnected).toBe(true);
    } finally {
      await engine.close();
      for (const [key, descriptor] of previous) {
        if (descriptor) {
          Object.defineProperty(globalThis, key, descriptor);
        } else {
          Reflect.deleteProperty(globalThis, key);
        }
      }
    }
  }
});
