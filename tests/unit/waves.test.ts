import { describe, expect, test } from "bun:test";
import { createHash } from "node:crypto";

import { waveSample } from "../../src/audio";
import type { Waveform } from "../../src/synth/waves";
import { classifyWave, prepareWaveform, sampleWaveform } from "../../src/synth/waves";

const cycle = (value: (phase: number) => number): number[] =>
  Array.from({ length: 64 }, (_, index): number => value(index / 64) * 24);
const rms = (values: number[]): number =>
  Math.sqrt(values.reduce((sum, value): number => sum + value * value, 0) / values.length);
const readCycle = (drawing: number[], frequency: number): number[] =>
  Array.from({ length: 2048 }, (_, index): number =>
    waveSample("Custom", index / 2048, frequency, 48_000, 0.5, drawing),
  );

test("prepared waveforms retain exact samples across pitch, phase and duty limits", () => {
  // Recorded before classifying oscillator shapes. Include mixed-case aliases,
  // ambiguous names, noise draw order, Nyquist limits and invalid control values.
  const expected = {
    Sine: "ffad60c8a88414d33ee129baedf7021b1d2dc54723e5817e15ec4f324d2af618",
    unknown: "ffad60c8a88414d33ee129baedf7021b1d2dc54723e5817e15ec4f324d2af618",
    sawtooth: "75e4a519c48b1ac806fb2c7ea246c5a3f49a5ece0506da13dbea79588d3734e5",
    ramp: "cefcae4580820c3c7ea452da864edf65d902dd229f2afc69bd0108336d379de9",
    "Saw pulse": "75e4a519c48b1ac806fb2c7ea246c5a3f49a5ece0506da13dbea79588d3734e5",
    Pulse: "3a70361d063c18a7802da3717b4a1a3cf0357275711c4aeb9456528fbc71513f",
    Square: "4b5efa53ba919ad2a90fc28d6bff9400489e0d86ab5e38560b242a3d05d18717",
    "1/4 pulse": "636290939d3c1ccea29f5ecf9b037663bdadbedb7f829c13628a817f8ae350d1",
    "1/8 pulse": "5adaaa924d54843fc98d3084e7cde2a35ec899de3e4d5694b8cd88844060e48a",
    triangle: "1c18961f758e449d63144d736e04d740fbe9e89d017b7d949406ae34e79f6655",
    trapezoid: "17700af5579b6a0b6cbb5421a2a6bd9438f5dddee521a7501492675958d1f75e",
    "quasi-sine": "d6a4f25ee249f9747a361520fd3b53c59994d0716ee7d41583e4b50c76ef6535",
    spiky: "afbd157000d1e823313a9f0716fa4c29ef0ef4bf4332494a3fe82c5da46f2798",
    Custom: "f25612193715ceac04d51490a8bdc44dd21c761fc28ee148fb9c528825e1e297",
    NOISE: "8cfffca023f2f0daf0d6b756a7092f94bc7367dd7af72828a9ac44ce2eeb6495",
    "White Noise": "8cfffca023f2f0daf0d6b756a7092f94bc7367dd7af72828a9ac44ce2eeb6495",
  };
  const drawing = Array.from({ length: 64 }, (_, i) => 12 * Math.sin(i / 10) + 4 * Math.cos(i / 3));
  const { random } = Math;
  try {
    for (const [wave, hash] of Object.entries(expected)) {
      const waveform = classifyWave(wave);
      let seed = 12_345;
      Math.random = (): number => {
        seed = (Math.imul(seed, 1_664_525) + 1_013_904_223) >>> 0;
        return seed / 4_294_967_296;
      };
      const samples: number[] = [];
      for (const sampleRate of [44_100, 48_000]) {
        for (const frequency of [0, 440, 10_000, 22_000, 24_000, -1]) {
          for (const phase of [-2.125, -0.01, 0, 0.1, 0.25, 0.999, 1.375]) {
            for (const width of [0.01, 0.37, 0.99, Number.NaN]) {
              samples.push(sampleWaveform(waveform, phase, frequency, sampleRate, width, drawing));
            }
          }
        }
      }
      expect(createHash("sha256").update(new Float64Array(samples)).digest("hex"), wave).toBe(hash);
    }
  } finally {
    Math.random = random;
  }
});

test("phase normalization retains exact rounding near boundaries and across large phases", () => {
  const phases = [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, -0];
  for (const boundary of [-2, -1, -0.5, 0, 0.5, 1, 2, Number.MAX_SAFE_INTEGER, 1e100]) {
    const step = Math.max(Number.MIN_VALUE, (Math.abs(boundary) * Number.EPSILON) / 2);
    phases.push(boundary - step, boundary, boundary + step);
  }
  let seed = 12_345;
  for (let index = 0; index < 4096; index++) {
    seed = (Math.imul(seed, 1_664_525) + 1_013_904_223) >>> 0;
    phases.push((seed / 2_147_483_648 - 1) * 2 ** ((index % 100) - 50));
  }
  for (const frequency of [0, 440, 24_000]) {
    for (const phase of phases) {
      const expected =
        frequency >= 48_000 * 0.48 || !Number.isFinite(phase)
          ? 0
          : Math.sin((((phase % 1) + 1) % 1) * Math.PI * 2);
      expect(sampleWaveform("sine", phase, frequency, 48_000)).toBe(expected);
    }
  }
});

describe("bandlimited custom periodic sources", (): void => {
  test("a high partial sounds below the cutoff and is removed before it can fold down", (): void => {
    const drawing = cycle((phase): number => Math.sin(phase * Math.PI * 2 * 31));
    expect(rms(readCycle(drawing, 200))).toBeCloseTo(Math.SQRT1_2, 5);
    expect(rms(readCycle(drawing, 2000))).toBeLessThan(1e-10);
  });
  test("pitch modulation removes high partials without normalizing remaining partial gains", (): void => {
    const drawing = cycle(
      (phase): number =>
        0.5 * Math.sin(phase * Math.PI * 2) + 0.25 * Math.sin(phase * Math.PI * 14),
    );
    const high = readCycle(drawing, 5000);
    for (let index = 0; index < high.length; index++) {
      expect(high[index] ?? 0).toBeCloseTo(0.5 * Math.sin((index / 2048) * Math.PI * 2), 6);
    }
    expect(rms(readCycle(drawing, 100))).toBeCloseTo(Math.sqrt((0.5 ** 2 + 0.25 ** 2) / 2), 5);
  });
  test("the full source cycle retains signed amplitudes and seam while removing only DC", (): void => {
    const drawing = cycle(
      (phase): number =>
        0.2 + 0.4 * Math.sin(phase * Math.PI * 2) + 0.1 * Math.cos(phase * Math.PI * 64),
    );
    const snapshot = [...drawing];
    for (let index = 0; index < 64; index++) {
      const expected = (drawing[index] ?? 0) / 24 - 0.2;
      expect(waveSample("Custom", index / 64, 100, 48_000, 0.5, drawing)).toBeCloseTo(expected, 6);
    }
    expect(waveSample("Custom", 1, 100, 48_000, 0.5, drawing)).toBe(
      waveSample("Custom", 0, 100, 48_000, 0.5, drawing),
    );
    expect(drawing).toEqual(snapshot);
    expect(rms(readCycle(Array<number>(64).fill(12), 100))).toBeLessThan(1e-10);
  });
  test("a replacement drawing immediately changes playback while another drawing remains independent", (): void => {
    const first = cycle((phase): number => Math.sin(phase * Math.PI * 2));
    const second = first.map((value): number => value / 2);
    const original = readCycle(first, 440);
    const replacement = readCycle(second, 440);
    expect(rms(replacement)).toBeCloseTo(rms(original) / 2, 6);
    expect(readCycle(first, 440)).toEqual(original);
  });
  test("square retains its fixed half-cycle duty independently of saved pulse width", (): void => {
    for (let index = 0; index < 128; index++) {
      const phase = index / 128;
      expect(waveSample("Square", phase, 440, 48_000, 0.1)).toBe(
        waveSample("Square", phase, 440, 48_000, 0.9),
      );
    }
    expect(waveSample("Pulse", 0.3, 440, 48_000, 0.1)).not.toBe(
      waveSample("Pulse", 0.3, 440, 48_000, 0.9),
    );
  });
  test("noise ignores retained pitch offsets that would silence a periodic oscillator", (): void => {
    expect(waveSample("Sine", 0.25, 120_000, 48_000)).toBe(0);
    const values = Array.from({ length: 256 }, (): number =>
      waveSample("White Noise", 0.25, 120_000, 48_000),
    );
    expect(
      values.every((value): boolean => Number.isFinite(value) && value >= -1 && value <= 1),
    ).toBe(true);
    expect(rms(values)).toBeGreaterThan(0.1);
  });
  test("builtin shaped cycles suppress upper partials without boosting the fundamental", (): void => {
    for (let index = 0; index < 2048; index++) {
      const phase = index / 2048;
      expect(waveSample("spiky", phase, 100, 48_000)).toBeCloseTo(
        Math.sin(phase * Math.PI * 2) ** 7,
        12,
      );
      expect(waveSample("spiky", phase, 10_000, 48_000)).toBeCloseTo(
        (Math.sin(phase * Math.PI * 2) * 35) / 64,
        12,
      );
      expect(waveSample("quasi-sine", phase, 14_000, 48_000)).toBeCloseTo(
        Math.sin(phase * Math.PI * 2) * 0.8,
        12,
      );
    }
    const third = (frequency: number): number =>
      Math.abs(
        (Array.from(
          { length: 2048 },
          (_, index): number =>
            waveSample("trapezoid", index / 2048, frequency, 48_000) *
            Math.sin((index / 2048) * Math.PI * 6),
        ).reduce((sum, value): number => sum + value, 0) *
          2) /
          2048,
      );
    expect(third(100)).toBeGreaterThan(0.05);
    expect(third(14_000)).toBeLessThan(1e-6);
    expect(waveSample("trapezoid", 0.25, 14_000, 48_000)).toBeGreaterThan(0.5);
  });
});

test("waveform entry points reject invalid pitch and rate and normalize invalid phases", (): void => {
  const waveforms: Waveform[] = ["sine", "sawtooth", "pulse", "custom", "trapezoid", "noise"];
  for (const waveform of waveforms) {
    const drawing = cycle((phase): number => Math.sin(phase * Math.PI * 2));
    for (const invalid of [Number.NaN, Infinity, -Infinity]) {
      for (const [frequency, rate] of [
        [invalid, 48_000],
        [440, invalid],
        [440, 0],
        [440, -1],
      ]) {
        expect(sampleWaveform(waveform, 0.25, frequency ?? 0, rate ?? 0, 0.5, drawing)).toBe(0);
        expect(prepareWaveform(waveform, frequency ?? 0, rate ?? 0, 0.5, drawing)(invalid)).toBe(0);
        expect(waveSample(waveform, invalid, frequency ?? 0, rate ?? 0, 0.5, drawing)).toBe(0);
      }
      expect(Number.isFinite(sampleWaveform(waveform, invalid, 440, 48_000, 0.5, drawing))).toBe(
        true,
      );
      expect(Number.isFinite(prepareWaveform(waveform, 440, 48_000, 0.5, drawing)(invalid))).toBe(
        true,
      );
    }
  }
  for (const invalid of [Number.NaN, Infinity, -Infinity, Number.MAX_VALUE]) {
    const drawing = Array<number>(64).fill(invalid);
    expect(sampleWaveform("custom", 0.25, 440, 48_000, 0.5, drawing)).toBe(0);
    expect(prepareWaveform("custom", 440, 48_000, 0.5, drawing)(0.25)).toBe(0);
  }
});
