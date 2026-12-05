import { expect, spyOn, test } from "bun:test";

import {
  installSoundFont,
  registerAudioResource,
  removeAudioResource,
  snapshotAudioResources,
} from "../../src/audio";
import {
  createMp3Encoder,
  createWavEncoder,
  renderAudioExport,
} from "../../src/audio-export-worker";
import { createInstrument } from "../../src/instruments";
import { createChannel, createNote, createSong, required } from "../../src/model";
import { createSampleBuffer } from "../../src/shared-samples";
import { SF2_DEFAULT_GENERATORS } from "../../src/synth/soundfont";
import type { SoundFont } from "../../src/synth/soundfont-file";
import { renderMp3, renderWav } from "./export-worker-fixture";

const fixture = (): ReturnType<typeof createSong> => {
  const song = createSong();
  song.resources = [];
  song.barCount = 1;
  song.loopEnd = 1;
  song.beatsPerBar = 1;
  song.tempo = 300;
  song.channels = song.channels.slice(0, 1);
  const channel = required(song.channels[0]);
  channel.cells = [1];
  channel.instruments = [createInstrument("Custom chip wave")];
  required(channel.patterns[1]).notes = [createNote(0, 1, 48)];
  return song;
};

test("streaming WAV preserves signed PCM quantization and partial final blocks", () => {
  const encoder = createWavEncoder(8000);
  encoder.append(new Float32Array([-2, -0.5, 0]), new Float32Array([2, 0.5, 0]));
  encoder.append(new Float32Array([0.25]), new Float32Array([-0.25]));
  const buffer = encoder.finish();
  const view = new DataView(buffer);
  expect(buffer.byteLength).toBe(44 + 4 * 4);
  expect(view.getUint32(40, true)).toBe(16);
  expect(
    Array.from({ length: 8 }, (_unused, index) => view.getInt16(44 + index * 2, true)),
  ).toEqual([-32_768, 32_767, -16_384, 16_384, 0, 0, 8192, -8192]);
});

test("streaming MP3 is independent of accelerated synthesis block size", async () => {
  const left = Float32Array.from(
    { length: 18_547 },
    (_unused, index) => Math.sin(index * 0.05) * 0.2,
  );
  const right = Float32Array.from(left, (value) => -value * 0.5);
  const encode = async (frames: number): Promise<Uint8Array> => {
    const encoder = await createMp3Encoder(44_100);
    for (let start = 0; start < left.length; start += frames) {
      encoder.append(left.subarray(start, start + frames), right.subarray(start, start + frames));
    }
    return new Uint8Array(encoder.finish());
  };
  expect(await encode(8192)).toEqual(await encode(1152));
});

test("public export cancellation rejects with AbortError", async () => {
  const controller = new AbortController();
  const failure: unknown = await renderWav(fixture(), {
    sampleRate: 8000,
    signal: controller.signal,
    onProgress: () => {
      controller.abort();
    },
  }).catch((error: unknown) => error);
  expect(failure).toBeInstanceOf(DOMException);
  expect(failure).toMatchObject({ name: "AbortError" });
});

test("invalid export sample rates fail before starting synthesis", async () => {
  for (const sampleRate of [0, -1, Number.NaN, Infinity, 1.5]) {
    expect(await renderWav(fixture(), { sampleRate }).catch(String)).toContain("valid sample rate");
  }
});

test("plain native export avoids worker overhead while respecting the configured maximum", async () => {
  const song = fixture();
  song.channels = Array.from({ length: 4 }, () => {
    const channel = createChannel("track", song.barCount, song.patternCount);
    channel.instruments = [createInstrument("chip wave")];
    required(channel.patterns[1]).notes = [createNote(0, 1, [48, 52, 55])];
    return channel;
  });
  using worker = spyOn(globalThis, "Worker");
  const result = await renderAudioExport(
    {
      song,
      sampleRate: 8000,
      threadCount: 3,
      sequence: [0],
      format: "wav",
      resources: [],
    },
    () => {
      // Progress is checked by the public export tests above.
    },
  );
  expect(worker).not.toHaveBeenCalled();
  expect(result.buffer.byteLength).toBe(44 + 1600 * 4);
});

test("1 BPM audio export completes the full minute-long beat", async () => {
  const song = fixture();
  song.tempo = 1;
  const blob = await renderWav(song, { sampleRate: 8000, loopCount: 1 });
  const data = new DataView(await blob.arrayBuffer());
  expect(data.getUint32(40, true)).toBe(60 * 8000 * 4);
});

test("audio exports clone only the unmuted tracks' SoundFont presets and preserve full-font PCM", async () => {
  const ids = new Set(["export-font", "export-unused-font", "export-sample"]);
  const samples = createSampleBuffer(128);
  for (let frame = 0; frame < samples.length; frame++) {
    samples[frame] = Math.sin((frame * Math.PI) / (frame < 64 ? 8 : 16)) * 0.25;
  }
  const font: SoundFont = {
    samples,
    headers: [0, 64].map((start) => ({
      start,
      end: start + 64,
      loopStart: start,
      loopEnd: start + 64,
      sampleRate: 8000,
      root: 48,
      correction: 0,
      link: 0,
      type: 1,
    })),
    presets: [
      { bank: 0, program: 4, sampleIndex: 0 },
      { bank: 1, program: 4, sampleIndex: 1 },
      { bank: 0, program: 7, sampleIndex: 0 },
      { bank: 2, program: 4, sampleIndex: 0 },
    ].map(({ bank, program, sampleIndex }) => ({
      name: `${bank}:${program}`,
      bank,
      program,
      zones: [
        {
          generators: new Map([...SF2_DEFAULT_GENERATORS, [54, 1]]),
          sampleIndex,
          modulators: [],
        },
      ],
    })),
  };
  installSoundFont("export-font", font);
  installSoundFont("export-unused-font", font);
  registerAudioResource("export-sample", samples, samples, 8000);
  try {
    const song = fixture();
    const track = required(song.channels[0]);
    const instrument = createInstrument("SoundFont");
    instrument.resourceId = "export-font";
    instrument.program = 4;
    instrument.presetEffects = false;
    track.instruments = [
      instrument,
      { ...instrument, id: "export-bank-one", bank: 1 },
      { ...instrument, id: "export-duplicate" },
    ];
    const muted = createChannel("track", song.barCount, song.patternCount);
    muted.instruments = [{ ...instrument, id: "export-muted", program: 7 }];
    const sample = createChannel("track", song.barCount, song.patternCount);
    const chip = createInstrument("chip wave");
    chip.resourceId = "export-sample";
    sample.instruments = [chip];
    required(sample.patterns[1]).notes = [createNote(0, 1, 48)];
    song.channels.push(muted, sample);
    const original = snapshotAudioResources(ids);
    const reference = await renderAudioExport(
      {
        song: { ...song, channels: song.channels.filter((channel) => channel.id !== muted.id) },
        sampleRate: 8000,
        threadCount: 1,
        sequence: [0],
        format: "wav",
        resources: original,
      },
      () => {
        // The reference uses every preset from the installed fonts.
      },
    );
    expect(new Int16Array(reference.buffer, 44).some((value) => value !== 0)).toBe(true);
    for (const exporter of [renderWav, renderMp3]) {
      let commands = 0;
      const result = await exporter(
        song,
        { sampleRate: 8000, muted: new Set([muted.id]) },
        (command) => {
          commands++;
          expect(command.song.channels.map((channel) => channel.id)).toEqual([track.id, sample.id]);
          expect(command.resources.map((resource) => resource.id).sort()).toEqual([
            "export-font",
            "export-sample",
          ]);
          const update = required(
            command.resources.find((resource) => resource.type === "soundfont"),
          );
          expect(update.font.presets).toEqual(font.presets.slice(0, 2));
          expect(update.font.presets[0]).toBe(font.presets[0]);
          expect(update.font.headers).toBe(font.headers);
          expect(update.font.samples).toBe(samples);
          const pcm = required(command.resources.find((resource) => resource.type === "sample"));
          expect(pcm.resource).toBe(
            required(original.find((resource) => resource.type === "sample")).resource,
          );
        },
      );
      expect(commands).toBe(1);
      expect(snapshotAudioResources(ids)).toEqual(original);
      expect(font.presets).toHaveLength(4);
      if (exporter === renderWav) {
        expect(await result.arrayBuffer()).toEqual(reference.buffer);
      } else {
        expect(result.type).toBe("audio/mpeg");
        expect(result.size).toBeGreaterThan(0);
      }
    }
  } finally {
    for (const id of ids) {
      removeAudioResource(id);
    }
  }
});
