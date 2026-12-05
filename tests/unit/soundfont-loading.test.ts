import { expect, test } from "bun:test";

import { hasAudioResource, removeAudioResource } from "../../src/audio";
import { required } from "../../src/model";
import { decodeSoundFont, loadSoundFont } from "../../src/soundfont-loader";
import {
  decodePCMSoundFont,
  parseSoundFont,
  readPCM,
  validatePCM,
} from "../../src/synth/soundfont-file";
import type { SoundFontFile } from "../../src/synth/soundfont-file";

test("SoundFont loads serialize reading and skip cancelled queued assets", async () => {
  const data = await Bun.file(
    new URL("../assets/florestan-subset.sf2", import.meta.url),
  ).arrayBuffer();
  const reads: string[] = [];
  const completions: Array<(data: ArrayBuffer) => void> = [];
  const ids = ["queued-first", "queued-cancelled", "queued-last"] as const;
  const controller = new AbortController();
  const read = (id: string) => async (): Promise<ArrayBuffer> => {
    reads.push(id);
    return await new Promise((resolve) => {
      completions.push(resolve);
    });
  };
  const [firstId, cancelledId, lastId] = ids;
  try {
    const first = loadSoundFont(firstId, read(firstId));
    const cancelled = loadSoundFont(cancelledId, read(cancelledId), controller.signal);
    const last = loadSoundFont(lastId, read(lastId));
    await Promise.resolve();
    expect(reads).toEqual([firstId]);
    const reason = new Error("Cancelled queued font");
    const rejected = Promise.allSettled([cancelled]);
    controller.abort(reason);
    expect(await rejected).toEqual([{ status: "rejected", reason }]);
    required(completions.shift())(data);
    expect((await first).length).toBeGreaterThan(0);
    await Promise.resolve();
    expect(reads).toEqual([firstId, lastId]);
    required(completions.shift())(data);
    expect((await last).length).toBeGreaterThan(0);
    expect(hasAudioResource(cancelledId)).toBe(false);
  } finally {
    for (const id of ids) {
      removeAudioResource(id);
    }
  }
});

test("a failed SoundFont load releases the next queued asset", async () => {
  const data = await Bun.file(
    new URL("../assets/florestan-subset.sf2", import.meta.url),
  ).arrayBuffer();
  const first = loadSoundFont("queued-invalid", new ArrayBuffer(0));
  const next = loadSoundFont("queued-recovered", data);
  try {
    expect(await first.catch((error: unknown) => error)).toEqual(
      new Error("The file is not a valid SF2 or SF3 SoundFont."),
    );
    expect((await next).length).toBeGreaterThan(0);
  } finally {
    removeAudioResource("queued-invalid");
    removeAudioResource("queued-recovered");
  }
});

const pcmFile = (bytes: number): SoundFontFile => ({
  sampleData: new DataView(new ArrayBuffer(bytes)),
  sampleLowBytes: undefined,
  headers: [
    {
      start: 0,
      end: Math.floor(bytes / 2),
      loopStart: 0,
      loopEnd: 0,
      sampleRate: 44_100,
      root: 60,
      correction: 0,
      link: 0,
      type: 1,
    },
  ],
  presets: [],
});

test("odd PCM byte counts decode safely with shared sample buffers", (): void => {
  expect(typeof SharedArrayBuffer).toBe("function");
  const file = pcmFile(101);
  file.sampleData.setInt16(98, 16_384, true);
  const { samples } = decodePCMSoundFont(file);
  expect(samples.buffer).toBeInstanceOf(SharedArrayBuffer);
  expect(samples.length).toBe(50);
  expect(samples[49]).toBe(0.5);
});

test("PCM bounds and low bytes fail cleanly before reading or allocating", async (): Promise<void> => {
  for (const file of [
    { ...pcmFile(5), headers: [{ ...required(pcmFile(5).headers[0]), end: 3 }] },
    { ...pcmFile(4), sampleLowBytes: new Uint8Array(1) },
    { ...pcmFile(4), headers: [{ ...required(pcmFile(4).headers[0]), start: -1 }] },
  ]) {
    expect((): unknown => decodePCMSoundFont(file)).toThrow("Invalid SoundFont PCM sample data.");
    // eslint-disable-next-line @typescript-eslint/no-confusing-void-expression -- Bun types async matchers as void.
    await expect(decodeSoundFont(file)).rejects.toThrow("Invalid SoundFont PCM sample data.");
  }
  expect((): void => {
    readPCM(pcmFile(4), new Float32Array(1), 2);
  }).toThrow("output buffer");
});

const vorbisFile = async (): Promise<SoundFontFile> =>
  parseSoundFont(
    await Bun.file(new URL("../fixtures/soundfont-vorbis.sf3", import.meta.url)).arrayBuffer(),
  );

test("SF3 PCM samples can follow compressed samples in the sample chunk", async (): Promise<void> => {
  const file = await vorbisFile();
  const start = Math.ceil(file.sampleData.byteLength / 2);
  const bytes = new Uint8Array((start + 2) * 2);
  bytes.set(
    new Uint8Array(file.sampleData.buffer, file.sampleData.byteOffset, file.sampleData.byteLength),
  );
  file.sampleData = new DataView(bytes.buffer);
  file.sampleData.setInt16(start * 2, 16_384, true);
  file.sampleData.setInt16((start + 1) * 2, -16_384, true);
  file.headers.push({ ...required(pcmFile(4).headers[0]), start, end: start + 2 });
  const font = await decodeSoundFont(file);
  expect(Array.from(font.samples.subarray(start, start + 2))).toEqual([0.5, -0.5]);
  expect(required(font.headers[0]).end - required(font.headers[0]).start).toBe(800);
});

test("PCM validation accepts sample data above 64 million frames", () => {
  const frames = 64 * 1024 * 1024 + 1;
  validatePCM(pcmFile(frames * 2), frames);
});
