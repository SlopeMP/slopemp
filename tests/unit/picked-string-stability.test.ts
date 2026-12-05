import { expect, test } from "bun:test";

import { envelopeValue } from "../../src/audio";
import { createInstrument } from "../../src/instruments";
import { createNote, createSong, required } from "../../src/model";
import { createNativeSynth } from "../../src/synth/adapter";
import { InstrumentType } from "../../src/synth/config";
import { Instrument, Song, Synth } from "../../src/synth/engine";
import { FilterCoefficients } from "../../src/synth/filtering";

const expectFiniteFilter = (filter: FilterCoefficients): void => {
  expect(filter.a.every(Number.isFinite)).toBe(true);
  expect(filter.b.every(Number.isFinite)).toBe(true);
  let previous = 0;
  let previous2 = 0;
  for (let frame = 0; frame < 4096; frame++) {
    const output =
      (filter.b[frame] ?? 0) - required(filter.a[1]) * previous - (filter.a[2] ?? 0) * previous2;
    expect(Number.isFinite(output)).toBe(true);
    expect(Math.abs(output)).toBeLessThan(10);
    previous2 = previous;
    previous = output;
  }
};

test("picked-string filter coefficients stay stable at degenerate parameters", (): void => {
  for (const radians of [0, 1e-300, Math.PI / 2, Math.PI, 20, Infinity, Number.NaN]) {
    for (const gain of [0, -1, Number.MIN_VALUE, 1, Infinity, Number.NaN]) {
      const filter = new FilterCoefficients();
      for (const slope of [0, -1, 0.5, 1, 2, Infinity, Number.NaN]) {
        filter.highShelf2ndOrder(radians, gain, slope);
        expectFiniteFilter(filter);
      }
      filter.lowPass2ndOrderButterworth(radians, gain);
      expectFiniteFilter(filter);
    }
    const filter = new FilterCoefficients();
    filter.allPass1stOrderInvertPhaseAbove(radians);
    expectFiniteFilter(filter);
  }
});

for (const sampleRate of [1000, 8000, 44_100, 192_000]) {
  for (const sustain of [0, 1]) {
    test(`picked string recovers from extreme pitches and bends at ${sampleRate} Hz, sustain ${sustain}`, (): void => {
      const song = createSong();
      const channel = required(song.channels[0]);
      const instrument = createInstrument("picked string");
      instrument.sustain = sustain;
      channel.instruments = [instrument];
      channel.cells.fill(1);
      const bent = createNote(0, 0.25, 0);
      required(bent.pins.at(-1)).interval = -96;
      const high = createNote(0.25, 0.5, 180);
      required(high.pins.at(-1)).interval = 96;
      required(channel.patterns[1]).notes = [bent, high, createNote(0.5, 1, 48)];
      const { runtime } = createNativeSynth(song, channel, instrument, sampleRate, envelopeValue);
      const left = new Float64Array(Math.ceil(sampleRate * 0.5));
      const right = new Float64Array(left.length);
      runtime.process(left, right, true, [], 120);
      expect(left.every(Number.isFinite)).toBe(true);
      expect(right.every(Number.isFinite)).toBe(true);
      expect(
        left
          .slice(Math.ceil(sampleRate * 0.26))
          .some((sample: number): boolean => Math.abs(sample) > 1e-6),
      ).toBe(true);
      // Exercise live voice reuse as well as sequenced bends.
      for (const pitch of [0, -96, 180, 276, 48]) {
        runtime.process(left, right, false, [pitch], 120);
        expect(left.every(Number.isFinite)).toBe(true);
        expect(right.every(Number.isFinite)).toBe(true);
      }
      expect(left.some((sample: number): boolean => Math.abs(sample) > 1e-6)).toBe(true);
    });
  }
}

test("picked string clears poisoned delay storage before output and recovers on a new note", (): void => {
  const instrument = new Instrument();
  instrument.type = InstrumentType.pickedString;
  const song = new Song(instrument, [0]);
  song.tempo = 120;
  song.beatsPerBar = 4;
  song.barCount = 1;
  song.loopLength = 1;
  const synth = new Synth(song);
  synth.samplesPerSecond = 8000;
  synth.liveInputPitches = [48];
  const left = new Float64Array(512);
  const right = new Float64Array(512);
  synth.synthesize(left, right, left.length, false);
  const tone = required(synth["instrumentState"].liveInputTones[0]);
  const delayLine = required(tone.pickedString.delayLine);
  for (const poison of [Number.NaN, Infinity, -Infinity]) {
    delayLine.fill(poison);
    synth.synthesize(left, right, left.length, false);
    expect(left.every(Number.isFinite)).toBe(true);
    expect(right.every(Number.isFinite)).toBe(true);
    expect(delayLine.every(Number.isFinite)).toBe(true);
  }
  synth.liveInputPitches = [60];
  synth.liveInputChanged = true;
  synth.synthesize(left, right, left.length, false);
  expect(left.every(Number.isFinite)).toBe(true);
  expect(left.some((sample: number): boolean => Math.abs(sample) > 1e-6)).toBe(true);
});
