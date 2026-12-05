import { afterAll, afterEach, beforeEach, expect, spyOn, test } from "bun:test";

import { loadAsset } from "../../src/asset-cache";
import * as audio from "../../src/audio";

const url = "https://example.com/cache-test.wav";
const values = new Map<string, unknown>();
const writes: unknown[] = [];
let readError = false;
let writeError = false;
const originalIndexedDB = Object.getOwnPropertyDescriptor(globalThis, "indexedDB");
const fetchSpy = spyOn(globalThis, "fetch");
const decodeSpy = spyOn(audio, "loadAudioResource");

// Model transaction completion separately from request results, as IndexedDB does.
const database = Object.assign(new EventTarget(), {
  transaction: (): EventTarget & {
    objectStore: () => {
      get: (key: string) => { result: unknown };
      put: (value: unknown, key: string) => { result: undefined };
    };
    commit: () => void;
  } => {
    const transaction = new EventTarget();
    const complete = (): void => {
      queueMicrotask((): void => {
        transaction.dispatchEvent(new Event(readError ? "abort" : "complete"));
      });
    };
    return Object.assign(transaction, {
      objectStore: () => ({
        get: (key: string): { result: unknown } => {
          complete();
          return { result: values.get(key) };
        },
        put: (value: unknown, key: string): { result: undefined } => {
          writes.push(value);
          if (writeError) {
            throw new DOMException("Storage full", "QuotaExceededError");
          }
          values.set(key, value);
          return { result: undefined };
        },
      }),
      commit: complete,
    });
  },
});

beforeEach((): void => {
  values.clear();
  writes.length = 0;
  readError = false;
  writeError = false;
  Object.defineProperty(globalThis, "indexedDB", {
    configurable: true,
    value: {
      open: (): EventTarget & { result: typeof database } => {
        const request = Object.assign(new EventTarget(), { result: database });
        queueMicrotask((): void => {
          request.dispatchEvent(new Event("success"));
        });
        return request;
      },
    },
  });
  fetchSpy.mockReset();
  fetchSpy.mockResolvedValue(new Response(null));
  decodeSpy.mockReset();
  decodeSpy.mockResolvedValue(42);
});

afterEach((): void => {
  if (originalIndexedDB === undefined) {
    Reflect.deleteProperty(globalThis, "indexedDB");
  } else {
    Object.defineProperty(globalThis, "indexedDB", originalIndexedDB);
  }
});

const load = async (retry = false, signal = new AbortController().signal): Promise<unknown> =>
  await loadAsset("cache-test", url, signal, retry);

test("invalid HTTP 200 bytes fail validation before a Blob is cached", async (): Promise<void> => {
  fetchSpy.mockResolvedValue(new Response("<html>not audio</html>"));
  decodeSpy.mockRejectedValue(new Error("Invalid audio"));
  // eslint-disable-next-line @typescript-eslint/no-confusing-void-expression -- Bun types async matchers as void.
  await expect(load()).rejects.toThrow("Invalid audio");
  expect(writes.some((value) => value instanceof Blob)).toBe(false);
  expect(typeof values.get(url)).toBe("string");
});

test("an already aborted load leaves the cache untouched", async (): Promise<void> => {
  const controller = new AbortController();
  controller.abort();
  // eslint-disable-next-line @typescript-eslint/no-confusing-void-expression -- Bun types async matchers as void.
  await expect(load(false, controller.signal)).rejects.toHaveProperty("name", "AbortError");
  expect(values.has(url)).toBe(false);
  expect(fetchSpy).not.toHaveBeenCalled();
});

test("aborting during decode allows a fresh load", async (): Promise<void> => {
  const controller = new AbortController();
  decodeSpy.mockImplementationOnce(async (): Promise<number> => {
    controller.abort();
    return await Promise.resolve(42);
  });
  // eslint-disable-next-line @typescript-eslint/no-confusing-void-expression -- Bun types async matchers as void.
  await expect(load(false, controller.signal)).rejects.toHaveProperty("name", "AbortError");
  expect(values.has(url)).toBe(false);
  expect(await load()).toBe(42);
});

test("an interrupted retry keeps the previous cached asset", async (): Promise<void> => {
  const controller = new AbortController();
  const cached = new Blob(["previous asset"]);
  values.set(url, cached);
  decodeSpy.mockImplementationOnce(async (): Promise<number> => {
    controller.abort();
    return await Promise.reject(new Error("Decoder interrupted"));
  });
  const failure = await load(true, controller.signal).catch((error: unknown) => error);
  expect(failure).toHaveProperty("name", "AbortError");
  expect(values.get(url)).toBe(cached);
  expect(writes).toEqual([]);
});

test("a quota failure preserves decoded playback", async (): Promise<void> => {
  writeError = true;
  expect(await load()).toBe(42);
  expect(values.has(url)).toBe(false);
  expect(decodeSpy).toHaveBeenCalledTimes(1);
});

test("cache read errors fail without downloading", async (): Promise<void> => {
  readError = true;
  // eslint-disable-next-line @typescript-eslint/no-confusing-void-expression -- Bun types async matchers as void.
  await expect(load()).rejects.toThrow("Asset cache error");
  expect(fetchSpy).not.toHaveBeenCalled();
});

test("failed downloads block subsequent loads until Retry", async (): Promise<void> => {
  fetchSpy.mockResolvedValueOnce(new Response(null, { status: 503 }));
  // eslint-disable-next-line @typescript-eslint/no-confusing-void-expression -- Bun types async matchers as void.
  await expect(load()).rejects.toThrow("503");
  // eslint-disable-next-line @typescript-eslint/no-confusing-void-expression -- Bun types async matchers as void.
  await expect(load()).rejects.toThrow("Use Retry");
  expect(fetchSpy).toHaveBeenCalledTimes(1);
  expect(await load(true)).toBe(42);
  expect(values.get(url)).toBeInstanceOf(Blob);
  expect(fetchSpy).toHaveBeenCalledTimes(2);
});

test("broken cached Blobs require Retry", async (): Promise<void> => {
  values.set(url, new Blob(["broken"]));
  decodeSpy.mockRejectedValueOnce(new Error("Broken cached audio"));
  // eslint-disable-next-line @typescript-eslint/no-confusing-void-expression -- Bun types async matchers as void.
  await expect(load()).rejects.toThrow("Broken cached audio");
  expect(fetchSpy).not.toHaveBeenCalled();
  expect(await load(true)).toBe(42);
});

test("an in-flight download leaves no marker that can survive a page exit", async (): Promise<void> => {
  const decoding = Promise.withResolvers<undefined>();
  const decoded = Promise.withResolvers<number>();
  decodeSpy.mockImplementationOnce(async (): Promise<number> => {
    decoding.resolve(undefined);
    return await decoded.promise;
  });
  const pending = load();
  try {
    await decoding.promise;
    expect(values.has(url)).toBe(false);
  } finally {
    decoded.resolve(42);
    await pending;
  }
  expect(values.get(url)).toBeInstanceOf(Blob);
});

afterAll((): void => {
  fetchSpy.mockRestore();
  decodeSpy.mockRestore();
});
