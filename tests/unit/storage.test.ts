import { expect, test } from "bun:test";

import { createIndexedStore } from "../../src/indexed-storage";
import { createEffect, createEnvelope, createInstrument } from "../../src/instruments";
import { createSong, required } from "../../src/model";
import {
  loadClipboard,
  readStoredSession,
  saveClipboard,
  saveStoredSession,
} from "../../src/storage";

test("unavailable storage reports failure and keeps the latest snapshots in memory", async () => {
  const song = createSong();
  const instrument = createInstrument();
  const savingSong = saveStoredSession(song);
  const copying = saveClipboard(instrument, "instrument");
  song.tempo = 200;
  instrument.volume = 0.5;
  expect(required(await readStoredSession()).tempo).toBe(150);
  expect(required(await loadClipboard("instrument")).volume).toBe(0.8);
  expect(await savingSong).toBe(false);
  expect(await copying).toBe(false);
});

test("oversized snapshots preserve the last readable song and clipboard", async () => {
  const song = createSong();
  const instrument = createInstrument();
  await saveStoredSession(song);
  await saveClipboard(instrument, "instrument");
  const track = required(song.channels[0]);
  const trackName = track.name;
  const { name } = instrument;

  track.name = "x".repeat(16 * 1024 * 1024);
  instrument.name = track.name;
  expect(await saveStoredSession(song)).toBe(false);
  expect(await saveClipboard(instrument, "instrument")).toBe(false);
  expect(required(await readStoredSession()).channels[0]?.name).toBe(trackName);
  expect(required(await loadClipboard("instrument")).name).toBe(name);
});

test("invalid snapshot fields preserve the last readable song and clipboard", async () => {
  const song = createSong();
  const instrument = required(required(song.channels[0]).instruments[0]);
  await saveStoredSession(song);
  await saveClipboard(instrument, "instrument");
  const saved = await readStoredSession();
  const clipboard = await loadClipboard("instrument");

  instrument.attack = Infinity;
  expect(await saveStoredSession(song)).toBe(false);
  expect(await saveClipboard(instrument, "instrument")).toBe(false);
  expect(await readStoredSession()).toEqual(saved);
  expect(await loadClipboard("instrument")).toEqual(clipboard);
});

test("invalid optional protobuf values preserve the last readable clipboard", async () => {
  const instrument = createInstrument();
  await saveClipboard(instrument, "instrument");
  const saved = await loadClipboard("instrument");

  instrument.envelopes = [{ ...createEnvelope(), curve: Number.NaN }];
  expect(await saveClipboard(instrument, "instrument")).toBe(false);
  instrument.envelopes = [];
  const effect = createEffect("Chorus");
  effect.parameters = { constructor: true };
  instrument.effects = [effect];
  expect(await saveClipboard(instrument, "instrument")).toBe(false);
  expect(await loadClipboard("instrument")).toEqual(saved);
});

type StorageHarness = {
  values: Map<string, unknown>;
  completions: Array<(abort?: boolean) => void>;
  connections: EventTarget[];
  opens: () => number;
  invalidate: () => void;
  restore: () => void;
};
type MockRequest = { result: unknown };
type MockTransaction = EventTarget & {
  objectStore: () => {
    get: (key: string) => MockRequest;
    put: (value: unknown, key: string) => MockRequest;
  };
  commit: () => void;
};
const installStorage = (): StorageHarness => {
  const original = Object.getOwnPropertyDescriptor(globalThis, "indexedDB");
  const values = new Map<string, unknown>();
  const completions: Array<(abort?: boolean) => void> = [];
  const connections: EventTarget[] = [];
  let opens = 0;
  let invalid = false;
  Object.defineProperty(globalThis, "indexedDB", {
    configurable: true,
    value: {
      open: (): EventTarget => {
        opens += 1;
        let closed = false;
        const database = Object.assign(new EventTarget(), {
          objectStoreNames: { contains: (): boolean => true },
          createObjectStore: (): never => {
            throw new Error("Store already exists");
          },
          close: (): void => {
            closed = true;
          },
          transaction: (): MockTransaction => {
            if (closed || invalid) {
              invalid = false;
              throw new DOMException("Connection closed", "InvalidStateError");
            }
            const transaction = new EventTarget();
            let apply: (() => void) | null = null;
            const complete = (): void => {
              completions.push((abort = false): void => {
                if (!abort) {
                  apply?.();
                }
                transaction.dispatchEvent(new Event(abort ? "abort" : "complete"));
              });
            };
            return Object.assign(transaction, {
              objectStore: () => ({
                get: (key: string): MockRequest => {
                  const request: MockRequest = { result: undefined };
                  apply = (): undefined => {
                    request.result = values.get(key);
                    return undefined;
                  };
                  complete();
                  return request;
                },
                put: (value: unknown, key: string): MockRequest => {
                  apply = (): undefined => {
                    values.set(key, value);
                    return undefined;
                  };
                  return { result: undefined };
                },
              }),
              commit: complete,
            });
          },
        });
        connections.push(database);
        const request = Object.assign(new EventTarget(), { result: database });
        queueMicrotask((): void => {
          request.dispatchEvent(new Event("upgradeneeded"));
          request.dispatchEvent(new Event("success"));
        });
        return request;
      },
    },
  });
  return {
    values,
    completions,
    connections,
    opens: (): number => opens,
    invalidate: (): void => {
      invalid = true;
    },
    restore: (): void => {
      for (const connection of connections) {
        connection.dispatchEvent(new Event("versionchange"));
      }
      if (original) {
        Object.defineProperty(globalThis, "indexedDB", original);
      } else {
        Reflect.deleteProperty(globalThis, "indexedDB");
      }
    },
  };
};
const openStorage = async (): Promise<void> => {
  await Bun.sleep(0);
};

test("overlapping operations are submitted immediately and complete in transaction order", async (): Promise<void> => {
  const harness = installStorage();
  try {
    const store = createIndexedStore("ordered", "state");
    const first = store.write("song", "older");
    await openStorage();
    const second = store.write("song", "newer");
    const reading = store.read("song");
    // A pagehide save must submit its transaction before returning, even if the
    // previous transaction's completion has not reached JavaScript.
    expect(harness.completions).toHaveLength(3);
    required(harness.completions.shift())();
    await first;
    expect(harness.values.get("song")).toBe("older");
    required(harness.completions.shift())();
    await second;
    required(harness.completions.shift())();
    expect(await reading).toBe("newer");
    expect(harness.values.get("song")).toBe("newer");
  } finally {
    harness.restore();
  }
});

for (const closure of ["InvalidStateError", "versionchange"]) {
  test(`storage reopens after ${closure} and preserves data`, async (): Promise<void> => {
    const harness = installStorage();
    try {
      const store = createIndexedStore("reopening", "state");
      const first = store.write("song", "saved");
      await openStorage();
      required(harness.completions.pop())();
      await first;
      if (closure === "versionchange") {
        required(harness.connections[0]).dispatchEvent(new Event("versionchange"));
      } else {
        harness.invalidate();
      }
      const reading = store.read("song");
      await openStorage();
      expect(harness.opens()).toBe(2);
      required(harness.completions.pop())();
      expect(await reading).toBe("saved");
      const second = store.write("song", "updated");
      // The reopened, idle connection starts the transaction before write returns.
      expect(harness.completions).toHaveLength(1);
      required(harness.completions.pop())();
      await second;
      expect(harness.values.get("song")).toBe("updated");
    } finally {
      harness.restore();
    }
  });
}

test("failed older saves retain the latest session and clipboard until they commit", async (): Promise<void> => {
  const harness = installStorage();
  try {
    const song = createSong();
    const instrument = createInstrument();
    const olderSong = saveStoredSession(song);
    const olderClipboard = saveClipboard(instrument, "instrument");
    song.tempo = 210;
    instrument.volume = 0.3;
    const newerSong = saveStoredSession(song);
    const newerClipboard = saveClipboard(instrument, "instrument");
    await openStorage();
    expect(harness.completions).toHaveLength(4);
    expect(required(await readStoredSession()).tempo).toBe(210);
    expect(required(await loadClipboard("instrument")).volume).toBe(0.3);
    required(harness.completions.shift())(true);
    required(harness.completions.shift())(true);
    expect(await olderSong).toBe(false);
    expect(await olderClipboard).toBe(false);
    expect(required(await readStoredSession()).tempo).toBe(210);
    expect(required(await loadClipboard("instrument")).volume).toBe(0.3);
    expect(harness.completions).toHaveLength(2);
    required(harness.completions.shift())();
    required(harness.completions.shift())();
    expect(await newerSong).toBe(true);
    expect(await newerClipboard).toBe(true);
    const readingSong = readStoredSession();
    const readingClipboard = loadClipboard("instrument");
    expect(harness.completions).toHaveLength(2);
    required(harness.completions.shift())();
    required(harness.completions.shift())();
    expect(required(await readingSong).tempo).toBe(210);
    expect(required(await readingClipboard).volume).toBe(0.3);
  } finally {
    harness.restore();
  }
});
