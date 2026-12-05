import { expect, test } from "bun:test";

import { AudioEngine, registerAudioResource, removeAudioResource } from "../../src/audio";
import type { AudioCommand, AudioReply } from "../../src/audio";
import { createSong, required } from "../../src/model";

const fixture = (): {
  contexts: Array<{ resolveModule: () => void; state: string }>;
  workers: Array<{
    commands: AudioCommand[];
    terminated: boolean;
    reply: (reply: AudioReply) => void;
  }>;
  nodes: Array<{ connected: boolean }>;
  restore: () => void;
} => {
  const contexts: FakeContext[] = [];
  const workers: FakeWorker[] = [];
  const nodes: FakeNode[] = [];
  class FakeContext {
    public readonly sampleRate = 8000;
    public readonly baseLatency = 0.04;
    public readonly currentTime = 0;
    public readonly destination = {};
    public state = "running";
    public readonly audioWorklet = {
      addModule: async (): Promise<void> => {
        await this.moduleLoad.promise;
      },
    };
    private readonly moduleLoad = Promise.withResolvers<undefined>();
    public constructor() {
      contexts.push(this);
    }
    public resolveModule(): void {
      this.moduleLoad.resolve(undefined);
    }
    public async close(): Promise<void> {
      this.state = "closed";
      await Promise.resolve();
    }
    public async resume(): Promise<void> {
      this.state = "running";
      await Promise.resolve();
    }
  }
  class FakeNode extends EventTarget {
    public connected = false;
    public constructor() {
      super();
      nodes.push(this);
    }
    public connect(): void {
      this.connected = true;
    }
    public disconnect(): void {
      this.connected = false;
    }
  }
  class FakeWorker extends EventTarget {
    public readonly commands: AudioCommand[] = [];
    public terminated = false;
    public constructor() {
      super();
      workers.push(this);
    }
    public postMessage(command: AudioCommand): void {
      this.commands.push(command);
    }
    public terminate(): void {
      this.terminated = true;
    }
    public reply(reply: AudioReply): void {
      this.dispatchEvent(new MessageEvent("message", { data: reply }));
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
  Object.assign(globalThis, globals);
  return {
    contexts,
    workers,
    nodes,
    restore: (): void => {
      for (const [key, descriptor] of previous) {
        if (descriptor) {
          Object.defineProperty(globalThis, key, descriptor);
        } else {
          Reflect.deleteProperty(globalThis, key);
        }
      }
    },
  };
};

const tick = async (): Promise<void> => {
  await Promise.resolve();
  await Promise.resolve();
};

test("closing during module loading cancels setup before creating audio objects", async () => {
  const fake = fixture();
  const engine = new AudioEngine(createSong());
  try {
    const play = engine.play(0);
    const context = required(fake.contexts[0]);
    await engine.close();
    await play;
    context.resolveModule();
    await tick();
    expect(fake.nodes).toHaveLength(0);
    expect(fake.workers).toHaveLength(0);
    expect(context.state).toBe("closed");
    expect(engine.playing).toBe(false);
  } finally {
    await engine.close();
    fake.restore();
  }
});

test("closing while waiting for the worker settles all callers and removes resources", async () => {
  const fake = fixture();
  const song = createSong();
  const engine = new AudioEngine(song);
  try {
    const play = engine.play(0);
    required(fake.contexts[0]).resolveModule();
    await tick();
    const worker = required(fake.workers[0]);
    const audition = engine.audition(required(song.channels[0]), 48);
    await engine.close();
    await Promise.all([play, audition]);
    expect(worker.terminated).toBe(true);
    expect(required(fake.nodes[0]).connected).toBe(false);
    const count = worker.commands.length;
    registerAudioResource("lifecycle-test", new Float32Array(1), new Float32Array(1), 8000);
    expect(worker.commands).toHaveLength(count);
    expect(engine.playing).toBe(false);
  } finally {
    await engine.close();
    removeAudioResource("lifecycle-test");
    fake.restore();
  }
});

test("runtime errors clean up before a handler restarts playback", async () => {
  const fake = fixture();
  const engine = new AudioEngine(createSong());
  try {
    const play = engine.play(0);
    required(fake.contexts[0]).resolveModule();
    await tick();
    const worker = required(fake.workers[0]);
    worker.reply({ type: "ready" });
    await play;
    const restarts: Array<Promise<void>> = [];
    engine.onError = (): void => {
      expect(engine.playing).toBe(false);
      expect(worker.terminated).toBe(true);
      expect(required(fake.nodes[0]).connected).toBe(false);
      restarts.push(engine.play(0));
    };
    worker.reply({ type: "error", message: "failed" });
    required(fake.contexts[1]).resolveModule();
    await tick();
    const next = required(fake.workers[1]);
    next.reply({ type: "ready" });
    await required(restarts[0]);
    expect(engine.playing).toBe(true);
    expect(next.terminated).toBe(false);
  } finally {
    await engine.close();
    fake.restore();
  }
});
