import { expect, test } from "bun:test";

import { processEffect } from "../../src/audio";
import { createEffect } from "../../src/instruments";

const sampleRate = 48_000;

test("limiter applies drive, catches stereo peaks and releases gradually", (): void => {
  const effect = createEffect("Limiter");
  effect.parameters["ceiling"] = -6;
  effect.parameters["drive"] = 12;
  const ceiling = 10 ** (-6 / 20);
  const driven = processEffect([0.1, -0.05], effect, sampleRate, 0);
  expect(driven[0]).toBeCloseTo(0.1 * 10 ** (12 / 20));
  const peak = processEffect([1, -0.5], effect, sampleRate, 0);
  expect(peak[0]).toBeCloseTo(ceiling);
  expect(peak[1]).toBeCloseTo(-ceiling / 2);
  let [previous] = processEffect([0.1, -0.05], effect, sampleRate, 0);
  expect(previous).toBeLessThan(0.06);
  for (let frame = 0; frame < sampleRate / 2; frame++) {
    const [current] = processEffect([0.1, -0.05], effect, sampleRate, 0);
    expect(current).toBeGreaterThanOrEqual(previous);
    expect(current - previous).toBeLessThan(0.001);
    previous = current;
  }
  expect(previous).toBeCloseTo(driven[0]);
});

test("compressor makeup stays continuous across threshold in both directions", (): void => {
  const effect = createEffect("Compressor");
  effect.parameters["threshold"] = -6;
  effect.parameters["makeup"] = 12;
  effect.parameters["attack"] = 0.001;
  effect.parameters["release"] = 0.001;
  const makeup = 10 ** (12 / 20);
  expect(processEffect([0.1, -0.1], effect, sampleRate, 0)[0]).toBeCloseTo(0.1 * makeup);
  let previousGain = makeup;
  for (let frame = 0; frame < 4000; frame++) {
    const amplitude = 0.4 + 0.2 * Math.sin((Math.PI * frame) / 4000);
    const gain = processEffect([amplitude, -amplitude], effect, sampleRate, 0)[0] / amplitude;
    expect(Math.abs(gain - previousGain)).toBeLessThan(0.002);
    previousGain = gain;
  }
  expect(previousGain).toBeCloseTo(makeup, 2);
});

test("noise gate opens and closes smoothly and rejects threshold chatter", (): void => {
  const effect = createEffect("Noise Gate");
  effect.parameters["threshold"] = -6;
  effect.parameters["attack"] = 0.005;
  effect.parameters["release"] = 0.02;
  let previousGain = 0;
  let openGain = 0;
  for (let frame = 0; frame < sampleRate; frame++) {
    let amplitude = 0.1;
    if (frame < 8000) {
      amplitude = 0.8;
    } else if (frame < 16_000) {
      amplitude = 10 ** (-6 / 20) + (frame % 2 === 0 ? 0.001 : -0.001);
    }
    const gain = processEffect([amplitude, -amplitude], effect, sampleRate, 0)[0] / amplitude;
    expect(Math.abs(gain - previousGain)).toBeLessThan(0.005);
    previousGain = gain;
    if (frame === 7999) {
      openGain = gain;
    }
  }
  expect(openGain).toBeGreaterThan(0.99);
  expect(previousGain).toBeLessThan(0.001);
});

test("de-esser reduction follows the envelope without sample threshold chatter", (): void => {
  const effect = createEffect("De-Esser");
  const detector = createEffect("High Pass");
  effect.parameters["frequency"] = 4000;
  detector.parameters["frequency"] = 4000;
  detector.parameters["resonance"] = Math.SQRT1_2;
  effect.parameters["threshold"] = -12;
  effect.parameters["depth"] = 100;
  let previousReduction = 0;
  let maximumReduction = 0;
  let finalReduction = 0;
  for (let frame = 0; frame < sampleRate; frame++) {
    const amplitude = frame < 12_000 ? 0.8 : 0.05;
    const input = amplitude * Math.sin((2 * Math.PI * 8000 * frame) / sampleRate);
    const [high] = processEffect([input, -input], detector, sampleRate, 0);
    const output = processEffect([input, -input], effect, sampleRate, 0);
    expect(output[1]).toBeCloseTo(-output[0]);
    if (Math.abs(high) > 0.001) {
      const reduction = (input - output[0]) / high;
      expect(Math.abs(reduction - previousReduction)).toBeLessThan(0.025);
      previousReduction = reduction;
      maximumReduction = Math.max(maximumReduction, reduction);
      finalReduction = reduction;
    }
  }
  expect(maximumReduction).toBeGreaterThan(0.5);
  expect(finalReduction).toBeLessThan(0.001);
});
