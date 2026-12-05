import { expect, spyOn, test } from "bun:test";

import { createEnvelope, createInstrument } from "../../src/instruments";
import { createNote, createSong, required } from "../../src/model";
import { createNativeSynth } from "../../src/synth/adapter";

const renderShape = (shape: number, envelopeScale?: number): Float64Array => {
  const song = createSong();
  const channel = required(song.channels[0]);
  const instrument = createInstrument("supersaw");
  instrument.shape = shape;
  instrument.envelopes =
    envelopeScale === undefined ? [] : [{ ...createEnvelope(), target: "shape" }];
  channel.instruments = [instrument];
  channel.cells.fill(1);
  required(channel.patterns[1]).notes = [createNote(0, song.beatsPerBar, 48)];
  // Restart the random sequence so both renders use identical supersaw phases.
  let seed = 1;
  const random = spyOn(Math, "random").mockImplementation((): number => {
    seed = (Math.imul(seed, 1_664_525) + 1_013_904_223) >>> 0;
    return (seed + 0.5) / 4_294_967_296;
  });
  try {
    const { runtime } = createNativeSynth(
      song,
      channel,
      instrument,
      8000,
      (): number => envelopeScale ?? 1,
    );
    const left = new Float64Array(4096);
    runtime.process(left, new Float64Array(left.length), true, [], song.tempo);
    expect(left.every(Number.isFinite)).toBe(true);
    expect(left.some((sample): boolean => Math.abs(sample) > 0.001)).toBe(true);
    return left;
  } finally {
    random.mockRestore();
  }
};

for (const scale of [1 / 3, 0.5]) {
  test(`supersaw shape envelope at ${scale} matches proportionally scaled static shape`, () => {
    const modulated = renderShape(1, scale);
    expect(modulated).toEqual(renderShape(scale));
    expect(modulated).not.toEqual(renderShape(scale * scale));
  });
}

test("negative supersaw shape envelopes retain their sign", () => {
  expect(renderShape(1, -0.5)).not.toEqual(renderShape(1, 0.5));
});
