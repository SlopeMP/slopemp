import { expect, test } from "bun:test";

import { installSoundFont, registerAudioResource, SongRenderer } from "../../src/audio";
import { createEnvelope, createInstrument } from "../../src/instruments";
import { createNote, createSong, required, validateSong } from "../../src/model";
import { SF2_DEFAULT_GENERATORS } from "../../src/synth/soundfont";

const sampleRate = 8000;
const noteFrames = 2000;
const frames = 3200;
const types = ["Custom chip wave", "FM (n-op)", "Sample", "SoundFont"];
const pcm = Float32Array.from({ length: 128 }, (_, index): number =>
  Math.sin((index * Math.PI) / 16),
);
registerAudioResource("release-sample", pcm, pcm, sampleRate);
installSoundFont("release-font", {
  samples: pcm,
  headers: [
    {
      start: 0,
      end: 128,
      loopStart: 0,
      loopEnd: 128,
      sampleRate,
      root: 60,
      correction: 0,
      link: 0,
      type: 1,
    },
  ],
  presets: [
    {
      name: "Release",
      bank: 0,
      program: 0,
      zones: [
        {
          sampleIndex: 0,
          generators: new Map([...SF2_DEFAULT_GENERATORS, [54, 1], [38, 0]]),
          modulators: [],
        },
      ],
    },
  ],
});

const setup = (type: string, bend: number, volume = 1): ReturnType<typeof createSong> => {
  const song = createSong();
  song.tempo = 120;
  song.channels = song.channels.slice(0, 1);
  const channel = required(song.channels[0]);
  channel.cells = [1];
  const instrument = createInstrument(type === "Sample" ? "chip wave" : type);
  instrument.attack = 0;
  instrument.release = 0.5;
  if (type === "Sample") {
    instrument.resourceId = "release-sample";
    instrument.rootKey = 60;
  }
  if (type === "SoundFont") {
    instrument.resourceId = "release-font";
    instrument.presetEffects = false;
  }
  if (type === "FM (n-op)") {
    instrument.operators = instrument.operators.slice(0, 1);
    instrument.connections = [];
  }
  instrument.envelopes = [
    { ...createEnvelope(), target: "volume", type: "Note Size", a: 0.25, b: 1 },
  ];
  channel.instruments = [instrument];
  const note = createNote(0, 0.5, 48);
  note.pins = [
    { time: 0, interval: 0, volume: 3 },
    { time: 0.25, interval: bend, volume: volume * 3 },
    { time: 0.5, interval: bend, volume: volume * 3 },
  ];
  required(channel.patterns[1]).notes = [note];
  return song;
};
const render = (song: ReturnType<typeof createSong>): Float32Array => {
  const samples = new Float32Array(frames);
  new SongRenderer(song, sampleRate).process(samples, new Float32Array(frames));
  expect(samples.every(Number.isFinite)).toBe(true);
  return samples;
};
const energy = (samples: Float32Array, start: number): number =>
  samples.subarray(start).reduce((sum, value): number => sum + value * value, 0);

test("imported note and instrument IDs cannot alias releasing voices", () => {
  const song = createSong();
  const channel = required(song.channels[0]);
  song.channels = [channel];
  channel.id = "test";
  channel.cells[0] = 1;
  channel.instruments = ["x", "x-0-0-q"].map((id) => ({
    ...createInstrument("Custom chip wave"),
    id,
    release: 0.3,
  }));
  required(channel.patterns[1]).notes = [
    { ...createNote(0, 1, 48), id: "q-0-0-r" },
    { ...createNote(1, 2, 48), id: "r" },
  ];
  validateSong(song);
  const reference = structuredClone(song);
  required(required(reference.channels[0]).instruments[1]).id = "independent";
  const renderOverlap = (project: ReturnType<typeof createSong>): Float32Array => {
    const left = new Float32Array(sampleRate);
    new SongRenderer(project, sampleRate).process(left, new Float32Array(left.length));
    return left;
  };
  expect(renderOverlap(song)).toEqual(renderOverlap(reference));
});

for (const type of types) {
  for (const bend of [-12, 7]) {
    test(`${type} preserves a ${bend} semitone contour bend throughout release`, (): void => {
      const song = setup(type, bend);
      const reference = structuredClone(song);
      const note = required(required(required(reference.channels[0]).patterns[1]).notes[0]);
      note.pitches = note.pitches.map((pitch): number => pitch + bend);
      for (const pin of note.pins) {
        pin.interval -= bend;
      }
      const actual = render(song);
      const expected = render(reference);
      expect(energy(actual, noteFrames)).toBeGreaterThan(1e-6);
      for (let frame = 0; frame < frames; frame++) {
        expect(required(actual[frame])).toBeCloseTo(required(expected[frame]), 6);
      }
    });
  }
  for (const volume of [0, 0.1]) {
    test(`${type} retains ${volume} pin volume and envelope expression at release`, (): void => {
      const actual = render(setup(type, 0, volume));
      const loud = render(setup(type, 0));
      expect(energy(loud, noteFrames)).toBeGreaterThan(1e-6);
      const ratio = volume * (0.25 + 0.75 * volume);
      for (let frame = noteFrames + 2; frame < frames; frame++) {
        expect(required(actual[frame])).toBeCloseTo(required(loud[frame]) * ratio, 6);
      }
    });
  }
  test(`${type} live input starts with neutral contour after sequenced playback`, (): void => {
    const song = setup(type, 12, 0);
    const renderer = new SongRenderer(song, sampleRate);
    renderer.process(new Float32Array(6400), new Float32Array(6400));
    const channel = required(song.channels[0]);
    required(channel.patterns[1]).notes = [];
    const fresh = new SongRenderer(structuredClone(song), sampleRate);
    renderer.audition(channel, 48);
    fresh.audition(required(fresh.song.channels[0]), 48);
    const actual = new Float32Array(512);
    const expected = new Float32Array(512);
    renderer.process(actual, new Float32Array(512));
    fresh.process(expected, new Float32Array(512));
    expect(energy(actual, 0)).toBeGreaterThan(1e-6);
    expect(actual).toEqual(expected);
  });
}
