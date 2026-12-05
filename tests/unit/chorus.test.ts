import { expect, test } from "bun:test";

import {
  installSoundFont,
  prepareEffectProcessor,
  processEffect,
  resetEffects,
  SongRenderer,
} from "../../src/audio";
import { Chorus } from "../../src/chorus";
import { createEffect, createInstrument } from "../../src/instruments";
import { createNote, createSong, required } from "../../src/model";
import { SF2_DEFAULT_GENERATORS } from "../../src/synth/soundfont";
import type { SoundFont } from "../../src/synth/soundfont-file";
import reference from "../fixtures/chorus-reference.json";

const inputSample = (frame: number, sampleRate: number): [number, number] => {
  if (frame === 0) {
    return [1, -0.6];
  }
  if (frame === 127) {
    return [0, 0.75];
  }
  if (frame < 1000 || frame >= Math.floor(sampleRate * 2.125)) {
    return [0, 0];
  }
  const seconds = frame / sampleRate;
  return [
    0.22 * Math.sin(2 * Math.PI * 220 * seconds) +
      0.11 * Math.sin(2 * Math.PI * 329.6275569 * seconds),
    0.19 * Math.sin(2 * Math.PI * 277.182631 * seconds) +
      0.09 * Math.cos(2 * Math.PI * 440 * seconds),
  ];
};

// The fixture comes from a separate implementation. See license/README.md for its source.
// Sparse samples cover stereo impulses, two-second phase wrap, and the full tail;
// energy windows also detect errors between the selected sample positions.
for (const scenario of reference.cases) {
  for (const mode of ["public", "bound"]) {
    test(`Chorus ${mode} matches the reference at amount ${scenario.amount} and ${scenario.sampleRate} Hz`, () => {
      const effect = createEffect("Chorus");
      effect.parameters["amount"] = (scenario.amount / 3) * 100;
      const bound = prepareEffectProcessor(effect, scenario.sampleRate);
      const checkpoints = new Map(
        scenario.checkpoints.map((sample) => [required(sample[0]), sample]),
      );
      const energy = Array.from({ length: scenario.energy.length }, (): [number, number] => [0, 0]);
      let finite = true;
      for (let frame = 0; frame < scenario.frames; frame++) {
        const input = inputSample(frame, scenario.sampleRate);
        // An effect starts its own phase when added during an existing song.
        const seconds = 123.5 + frame / scenario.sampleRate;
        const actual =
          mode === "bound"
            ? bound(input, seconds)
            : processEffect(input, effect, scenario.sampleRate, seconds);
        finite &&= actual.every(Number.isFinite);
        const expected = checkpoints.get(frame);
        if (expected) {
          expect(actual[0]).toBeCloseTo(required(expected[1]), 9);
          expect(actual[1]).toBeCloseTo(required(expected[2]), 9);
        }
        const window = required(energy[Math.floor(frame / 4096)]);
        window[0] += actual[0] * actual[0];
        window[1] += actual[1] * actual[1];
      }
      expect(finite).toBe(true);
      for (const [index, window] of energy.entries()) {
        const expected = required(scenario.energy[index]);
        expect(window[0]).toBeCloseTo(required(expected[0]), 8);
        expect(window[1]).toBeCloseTo(required(expected[1]), 8);
      }
    });
  }
}

for (const mode of ["public", "bound"]) {
  test(`Chorus ${mode} applies edits and temporary overrides without losing delay history`, () => {
    const effect = createEffect("Chorus");
    const comparison = createEffect("Chorus");
    const sampleRate = 8000;
    const bound = prepareEffectProcessor(effect, sampleRate);
    for (let frame = 0; frame < 5000; frame++) {
      if (frame === 300) {
        effect.parameters["amount"] = 25;
      }
      if (frame === 2000) {
        effect.parameters = { amount: 67 };
      }
      const overrides = frame >= 1000 && frame < 1500 ? { amount: 80 } : undefined;
      comparison.parameters["amount"] = overrides?.amount ?? required(effect.parameters["amount"]);
      const input = inputSample(frame, sampleRate);
      const seconds = frame / sampleRate;
      const actual =
        mode === "bound"
          ? bound(input, seconds, overrides)
          : processEffect(input, effect, sampleRate, seconds, overrides);
      expect(actual).toEqual(processEffect(input, comparison, sampleRate, seconds));
    }
    expect(effect.parameters["amount"]).toBe(67);
  });
}

test("Chorus duplicates have independent tails, and reset clears both history and phase", () => {
  const effect = createEffect("Chorus");
  const duplicate = structuredClone(effect);
  const fresh = createEffect("Chorus");
  const sampleRate = 8000;
  let heardTail = false;
  for (let frame = 0; frame < 150; frame++) {
    const output = processEffect(frame === 0 ? [1, -1] : [0, 0], effect, sampleRate, 0);
    heardTail ||= frame > 0 && output.some((sample) => sample !== 0);
    expect(processEffect([0, 0], duplicate, sampleRate, 0)).toEqual([0, 0]);
  }
  expect(heardTail).toBe(true);
  resetEffects([effect]);
  const rebound = prepareEffectProcessor(effect, sampleRate);
  for (let frame = 0; frame < 1500; frame++) {
    const input = inputSample(frame, sampleRate);
    expect(rebound(input, frame / sampleRate)).toEqual(
      processEffect(input, fresh, sampleRate, frame / sampleRate),
    );
  }
});

test("zero chorus amount flushes history and advances modulation while bypassed", (): void => {
  const bypassed = new Chorus(8000);
  const running = new Chorus(8000);
  for (let frame = 0; frame < 100; frame++) {
    bypassed.process(1, -1, 100);
    running.process(1, -1, 100);
  }
  for (let frame = 0; frame < 1000; frame++) {
    const input = frame < 100 ? 1 : 0;
    expect(bypassed.process(input, -input, 0)).toEqual([input, -input]);
    running.process(input, -input, 100);
  }
  for (let frame = 0; frame < 300; frame++) {
    const input = frame === 0 ? 1 : 0;
    expect(bypassed.process(input, input, 100)).toEqual(running.process(input, input, 100));
  }
});

test("chorus sanitizes samples and clamps amounts without poisoning its delay", (): void => {
  for (const amount of [Number.NaN, Infinity, -Infinity, -10, 200]) {
    const actual = new Chorus(8000);
    const expected = new Chorus(8000);
    const safeAmount = Number.isFinite(amount) ? Math.max(0, Math.min(100, amount)) : 0;
    expect(actual.process(Number.NaN, Infinity, amount)).toEqual(
      expected.process(0, 0, safeAmount),
    );
    actual.process(-Infinity, Number.MAX_VALUE, amount);
    expected.process(0, 0, safeAmount);
    for (let frame = 0; frame < 500; frame++) {
      const input = frame === 0 ? 0.5 : 0;
      expect(actual.process(input, -input, 100)).toEqual(expected.process(input, -input, 100));
    }
  }
  for (const sampleRate of [Number.NaN, Infinity, -Infinity, 0, -1, 0.1, 1, 1e30]) {
    const chorus = new Chorus(sampleRate);
    expect(Number.isFinite(chorus.sampleRate)).toBe(true);
    expect(chorus.sampleRate).toBeGreaterThan(0);
    for (let frame = 0; frame < 100; frame++) {
      expect(chorus.process(1, -1, 100).every(Number.isFinite)).toBe(true);
    }
  }
});

test("chorus wet-only output excludes normalized dry and stays silent at zero amount", (): void => {
  const insert = new Chorus(8000);
  const send = new Chorus(8000);
  expect(send.process(1, -1, 100, true)).toEqual([0, 0]);
  insert.process(1, -1, 100);
  for (let frame = 0; frame < 300; frame++) {
    const input = Math.sin(frame);
    const mixed = insert.process(input, -input, 100);
    const wet = send.process(input, -input, 100, true);
    expect(wet[0]).toBeCloseTo(mixed[0] - input * 0.5, 12);
    expect(wet[1]).toBeCloseTo(mixed[1] + input * 0.5, 12);
  }
  expect(send.process(1, 1, 0, true)).toEqual([0, 0]);
});

test("SoundFont chorus preset send preserves dry onset and steady-state direct gain", (): void => {
  const generators = new Map(SF2_DEFAULT_GENERATORS);
  generators.set(15, 1000);
  generators.set(16, 0);
  generators.set(54, 1);
  generators.set(34, -12_000);
  const samples = new Float32Array(8192);
  let seed = 12_345;
  for (let frame = 0; frame < samples.length; frame++) {
    seed = (Math.imul(seed, 1_664_525) + 1_013_904_223) >>> 0;
    samples[frame] = (seed / 2 ** 32 - 0.5) * 0.25;
  }
  const font: SoundFont = {
    samples,
    headers: [
      {
        start: 0,
        end: samples.length,
        loopStart: 0,
        loopEnd: samples.length,
        sampleRate: 8000,
        root: 60,
        correction: 0,
        link: 0,
        type: 1,
      },
    ],
    presets: [
      {
        name: "Chorus send",
        bank: 0,
        program: 0,
        zones: [{ generators, sampleIndex: 0, modulators: [] }],
      },
    ],
  };
  installSoundFont("chorus-send-regression", font);
  const song = createSong();
  song.channels = song.channels.slice(0, 1);
  const channel = required(song.channels[0]);
  channel.cells[0] = 1;
  required(channel.patterns[1]).notes = [createNote(0, 4, 48)];
  const instrument = createInstrument("SoundFont");
  instrument.resourceId = "chorus-send-regression";
  instrument.attack = 0;
  instrument.presetEffects = true;
  channel.instruments = [instrument];
  const wetRenderer = new SongRenderer(song, 8000);
  const drySong = structuredClone(song);
  required(required(drySong.channels[0]).instruments[0]).presetEffects = false;
  const dryRenderer = new SongRenderer(drySong, 8000);
  let directEnergy = 0;
  let correlation = 0;
  let onsetEnergy = 0;
  for (let frame = 0; frame < 6000; frame++) {
    const [wet] = wetRenderer.sample();
    const [dry] = dryRenderer.sample();
    if (frame < 10) {
      expect(wet).toBe(dry);
      onsetEnergy += dry * dry;
    }
    if (frame >= 500) {
      directEnergy += dry * dry;
      correlation += wet * dry;
    }
  }
  expect(onsetEnergy).toBeGreaterThan(0);
  expect(directEnergy).toBeGreaterThan(0);
  expect(correlation / directEnergy).toBeGreaterThan(0.95);
});
