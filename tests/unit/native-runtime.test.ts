import { expect, test } from "bun:test";

import { envelopeValue } from "../../src/audio";
import { createInstrument } from "../../src/instruments";
import { createNote, createSong, required } from "../../src/model";
import { createNativeSynth } from "../../src/synth/adapter";
import { Instrument, Note, Pattern, Song, Synth } from "../../src/synth/engine";

test("native live input detects array mutations and sustains equal replacement pitches", () => {
  const song = createSong();
  const channel = required(song.channels[0]);
  const instrument = createInstrument("chip wave");
  channel.cells.fill(0);
  channel.instruments = [instrument];
  const actual = createNativeSynth(song, channel, instrument, 8000, envelopeValue).runtime;
  const reference = createNativeSynth(song, channel, instrument, 8000, envelopeValue).runtime;
  let pitches = [60];

  for (let frame = 0; frame < 4096; frame++) {
    if (frame === 512) {
      pitches[0] = 72;
    } else if (frame === 1024) {
      pitches = pitches.slice();
    } else if (frame === 1536) {
      pitches.push(67);
    } else if (frame === 2048) {
      pitches.length = 0;
    }
    expect(actual.sample(false, pitches, 150)).toEqual(reference.sample(false, [...pitches], 150));
  }
});

test("native automated bar jumps retain releases and live tones", () => {
  const song = createSong();
  const channel = required(song.channels[0]);
  const instrument = createInstrument("chip wave");
  instrument.release = 0.5;
  channel.cells = [1, 0];
  required(channel.patterns[1]).notes = [createNote(0, 4, 48)];
  channel.instruments = [instrument];
  for (const pitches of [[], [72]]) {
    const { runtime } = createNativeSynth(song, channel, instrument, 8000, envelopeValue);
    runtime.process(new Float64Array(1000), new Float64Array(1000), true, pitches, 120);
    runtime.jumpToBar(1);
    const left = new Float64Array(200);
    runtime.process(left, new Float64Array(left.length), true, pitches, 120);
    expect(left.every(Number.isFinite)).toBe(true);
    expect(left.some((sample) => Math.abs(sample) > 0.001)).toBe(true);
  }
});

for (const chords of ["simultaneous", "strum", "arpeggio", "custom interval"]) {
  for (const count of [5, 12, 32]) {
    test(`native ${chords} playback retains all ${count} chord pitches`, () => {
      const render = (lastPitchOffset: number): Float64Array => {
        const song = createSong();
        const channel = required(song.channels[0]);
        const instrument = createInstrument("chip wave");
        instrument.chords = chords;
        channel.instruments = [instrument];
        channel.cells.fill(1);
        const pitches = Array.from({ length: count }, (_, i) => 24 + i);
        pitches[count - 1] = required(pitches[count - 1]) + lastPitchOffset;
        required(channel.patterns[1]).notes = [createNote(0, song.beatsPerBar, pitches)];
        const { runtime } = createNativeSynth(song, channel, instrument, 8000, envelopeValue);
        const left = new Float64Array(32_768);
        const right = new Float64Array(left.length);
        runtime.process(left, right, true, [], song.tempo);
        expect(left.every(Number.isFinite)).toBe(true);
        expect(left.some((sample) => sample !== 0)).toBe(true);
        return left;
      };
      // A pitch beyond either former limit must still affect the rendered audio.
      expect(render(12)).not.toEqual(render(0));
    });
  }
}

test("native playback collapses quantized pins and skips collapsed notes", () => {
  const song = createSong();
  const channel = required(song.channels[0]);
  const instrument = createInstrument("chip wave");
  channel.instruments = [instrument];
  channel.cells.fill(1);
  const note = createNote(0, 1, 60);
  note.pins = [
    { time: 0, interval: 0, volume: 3 },
    { time: 0.001, interval: 2, volume: 2 },
    { time: 0.999, interval: 4, volume: 1 },
    { time: 1, interval: 5, volume: 0 },
  ];
  const collapsed = createNote(1, 1.001, 72);
  required(channel.patterns[1]).notes = [note, collapsed];
  const { runtime } = createNativeSynth(song, channel, instrument, 8000, envelopeValue);
  const left = new Float64Array(16_000);
  runtime.process(left, new Float64Array(left.length), true, [], 120);
  expect(left.every(Number.isFinite)).toBe(true);
  expect(left.some((sample) => sample !== 0)).toBe(true);
});

for (const tempo of [0, -120, Number.NaN, Infinity, -Infinity]) {
  test(`native playback bounds invalid tempo ${tempo} across update and seek`, () => {
    const song = createSong();
    song.tempo = tempo;
    const channel = required(song.channels[0]);
    const instrument = createInstrument("chip wave");
    const native = createNativeSynth(song, channel, instrument, 8000, envelopeValue);
    native.runtime.seek(0.25);
    const left = new Float64Array(256);
    native.runtime.process(left, new Float64Array(left.length), false, [60], tempo);
    expect(left.every(Number.isFinite)).toBe(true);
    createNativeSynth(song, channel, instrument, 16_000, envelopeValue, undefined, native);
    native.runtime.seek(0.125);
    native.runtime.process(left, new Float64Array(left.length), false, [60], tempo);
    expect(left.every(Number.isFinite)).toBe(true);
  });
}

for (const type of ["chip wave", "picked string"]) {
  test(`native ${type} update and fractional seek use the new sample rate`, () => {
    const song = createSong();
    const channel = required(song.channels[0]);
    const instrument = createInstrument(type);
    channel.cells.fill(1);
    channel.instruments = [instrument];
    required(channel.patterns[1]).notes = [createNote(0, song.beatsPerBar, 60)];
    const updated = createNativeSynth(song, channel, instrument, 8000, envelopeValue);
    updated.runtime.process(new Float64Array(100), new Float64Array(100), true, [], 120);
    createNativeSynth(song, channel, instrument, 16_000, envelopeValue, undefined, updated);
    const fresh = createNativeSynth(song, channel, instrument, 16_000, envelopeValue);
    for (const runtime of [updated.runtime, fresh.runtime]) {
      // Align effective tempo before comparing deterministic playback.
      runtime.process(new Float64Array(0), new Float64Array(0), true, [], 120);
      runtime.seek(0.123);
    }
    const actual = new Float64Array(2048);
    const expected = new Float64Array(actual.length);
    updated.runtime.process(actual, new Float64Array(actual.length), true, [], 120);
    fresh.runtime.process(expected, new Float64Array(expected.length), true, [], 120);
    expect(actual.every(Number.isFinite)).toBe(true);
    if (type === "chip wave") {
      expect(actual).toEqual(expected);
    }
  });
}

test("direct Synth playback tolerates duplicate terminal pins and invalid clocks", () => {
  for (const tempo of [0, -1, Number.NaN, Infinity]) {
    const instrument = new Instrument();
    const song = new Song(instrument, [1]);
    const pattern = new Pattern();
    const note = new Note(60, 0, 1, 6);
    note.pins.push({ time: 1, interval: 12, size: 0 });
    pattern.notes = [new Note(72, 0, 0, 6), note];
    song.patterns.push(pattern);
    song.tempo = tempo;
    const synth = new Synth(song);
    synth.samplesPerSecond = 1000;
    synth.tickSampleCountdown = Number.NaN;
    const left = new Float64Array(4000);
    const right = new Float64Array(left.length);
    synth.synthesize(left, right, left.length);
    expect(left.every(Number.isFinite)).toBe(true);
    expect(right.every(Number.isFinite)).toBe(true);
    expect(Number.isFinite(synth.tickSampleCountdown)).toBe(true);
    expect(song.tempo).toBeGreaterThan(0);
  }
});
