import { expect, test } from "bun:test";

import { envelopeValue, processEffect } from "../../src/audio";
import { createEffect, createEnvelope } from "../../src/instruments";
import type { Envelope, EnvelopeNumericKey } from "../../src/instruments";
import { required } from "../../src/model";

const compareEnvelope = (envelope: Envelope): void => {
  for (const key of [24, 60, 96, 60]) {
    for (const time of [0, 0.01, 0.1, 0.4, 0.8, 1, 1.5, 3]) {
      for (const release of [undefined, 0.05, 0.7, 1.2]) {
        const fresh = structuredClone(envelope);
        expect(envelopeValue(envelope, time, time, 1, release, key)).toBe(
          envelopeValue(fresh, time, time, 1, release, key),
        );
        expect(envelopeValue(envelope, time, time, 1, release, key)).toBe(
          envelopeValue(fresh, time, time, 1, release, key),
        );
      }
    }
  }
};

for (const law of ["SF2 volume", "SF2 modulation"]) {
  test(`${law} cache matches fresh preparation after live edits`, (): void => {
    const envelope: Envelope = {
      ...createEnvelope(),
      type: "Staged / SF2",
      law,
      delay: -6000,
      attack: -2400,
      hold: -3600,
      decay: -1200,
      sustain: 300,
      release: -1200,
      keyToHold: 12,
      keyToDecay: -12,
      sf2Modulators: [
        {
          source: 3,
          destination: law === "SF2 volume" ? 34 : 26,
          amount: 1200,
          amountSource: 0,
          transform: 0,
        },
      ],
    };
    compareEnvelope(envelope);
    const fields: readonly EnvelopeNumericKey[] = [
      "delay",
      "attack",
      "hold",
      "decay",
      "sustain",
      "release",
      "keyToHold",
      "keyToDecay",
      "initialLevel",
      "terminalLevel",
    ];
    for (const field of fields) {
      envelope[field] = field === "sustain" ? 600 : 0;
      compareEnvelope(envelope);
    }
    const modulator = required(envelope.sf2Modulators?.[0]);
    modulator.amount = -2400;
    compareEnvelope(envelope);
    modulator.source = 0;
    modulator.destination += 1;
    modulator.amountSource = 3;
    modulator.transform = 2;
    compareEnvelope(envelope);
    envelope.sf2Modulators = [];
    compareEnvelope(envelope);
    envelope.law = law === "SF2 volume" ? "SF2 modulation" : "SF2 volume";
    compareEnvelope(envelope);
  });
}

for (const type of [
  "Formant Filter",
  "Resonator",
  "De-Esser",
  "Muffle",
  "Notch",
  "Wah",
  "Auto Wah",
  "Filter Sweep",
]) {
  test(`${type} keeps independent histories and responds to live controls`, (): void => {
    const first = createEffect(type);
    const second = createEffect(type);
    const unchanged = createEffect(type);
    let changed = false;
    let held: [number, number] | null = null;
    let snapshot: [number, number] = [0, 0];
    for (let frame = 0; frame < 300; frame++) {
      if (frame === 100) {
        for (const effect of [first, second]) {
          effect.parameters["frequency"] = 3700;
          effect.parameters["vowel"] = 3;
          effect.parameters["width"] = 9;
          effect.parameters["damping"] = 90;
          effect.parameters["threshold"] = -60;
          effect.parameters["depth"] = 100;
        }
      }
      const input: [number, number] = [Math.sin(frame * 0.37), Math.cos(frame * 0.23)];
      const actual = processEffect(input, first, 48_000, frame / 48_000);
      const baseline = processEffect(input, unchanged, 48_000, frame / 48_000);
      expect(actual).toEqual(processEffect(input, second, 48_000, frame / 48_000));
      expect(actual.every(Number.isFinite)).toBe(true);
      if (frame >= 100 && (actual[0] !== baseline[0] || actual[1] !== baseline[1])) {
        changed = true;
      }
      if (held) {
        expect(held).toEqual(snapshot);
      } else {
        held = actual;
        snapshot = [actual[0], actual[1]];
      }
    }
    expect(changed).toBe(true);
  });
}
