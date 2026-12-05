import { expect, test } from "bun:test";

import { envelopeValue } from "../../src/audio";
import { createInstrument } from "../../src/instruments";
import { createNote, createSong, required } from "../../src/model";
import { createNativeSynth } from "../../src/synth/adapter";

const render = (speed: number): Float64Array => {
  const song = createSong();
  const channel = required(song.channels[0]);
  const instrument = createInstrument("chip wave");
  instrument.chords = "arpeggio";
  instrument.arpeggioSpeed = speed;
  channel.instruments = [instrument];
  channel.cells.fill(1);
  required(channel.patterns[1]).notes = [createNote(0, song.beatsPerBar, [48, 55, 60])];
  const { runtime } = createNativeSynth(song, channel, instrument, 8000, envelopeValue);
  const left = new Float64Array(16_384);
  runtime.process(left, new Float64Array(left.length), true, [], song.tempo);
  expect(left.every(Number.isFinite)).toBe(true);
  expect(left.some((sample) => sample !== 0)).toBe(true);
  return left;
};

test("arpeggio speed supports fractional steps and the full multiplier range", () => {
  for (const speed of [0, 0.05, 1, 1.05, 2, 5, 8]) {
    render(speed);
  }
  expect(render(1.05)).not.toEqual(render(1));
  expect(render(2)).not.toEqual(render(5));
  expect(render(5)).not.toEqual(render(8));
});

test("invalid arpeggio speeds are bounded before synthesis", () => {
  expect(render(Number.NaN)).toEqual(render(1));
  expect(render(-1)).toEqual(render(0));
  expect(render(9)).toEqual(render(8));
  expect(render(-Infinity)).toEqual(render(0));
  expect(render(Infinity)).toEqual(render(8));
});
