import { expect, test } from "bun:test";
import { createHash } from "node:crypto";

import { prepareEffectProcessor, processEffect, resetEffects } from "../../src/audio";
import { createEffect } from "../../src/instruments";
import { required } from "../../src/model";

// Hash every stereo sample, including
// in-place edits, overrides/restoration, type-switch resets, sample-rate changes, tails
// and explicit resets, so cached controls stay synchronized with effect state.
for (const { type, hash } of [
  {
    type: "Gain",
    hash: "90b8e47dfa549e756e3c0a213389552eea4606e2b3b900e99f7e9b97b3ca612b",
  },
  {
    type: "Overdrive",
    hash: "c0da537247c3a4bb5d80283266573859b41a22ef0d4c7561f1493f2e76704cd6",
  },
  {
    type: "Soft Clipping",
    hash: "c0da537247c3a4bb5d80283266573859b41a22ef0d4c7561f1493f2e76704cd6",
  },
  {
    type: "Hard Clipping",
    hash: "cc1131acc6e6921b2a98898c8e8c6b3a98b844f31d64ea29c85e7a06b6c05f2b",
  },
  {
    type: "Fuzz",
    hash: "2a8e331533086f0d808a73ae8115fcc0732745f80fd17761f2f34832dbc88d93",
  },
  {
    type: "Wavefolding",
    hash: "8003fae8480c62fee26f1a859d3d0124d23ed0af537a4dab06671212c450db40",
  },
  {
    type: "Rectification",
    hash: "bb0fa8588e35e13703d63bb4edb2ae28663b7bb4ac143d3de437c675714abd86",
  },
  {
    type: "Bitcrusher",
    hash: "f73c69f99f0ae922d95a89086e76fc4868524f2ed8c89165e8fb038adfe8f18a",
  },
  {
    type: "Sample Rate Reduction",
    hash: "f325b1f36946627dddb7adac437299480b10cdca2f3a832f4888e16c82360dc9",
  },
  {
    type: "Aliasing",
    hash: "a7244400b62259cb2f24a286d7429cda053831059bbef583b77cda643921e311",
  },
  {
    type: "Stereo Width",
    hash: "09b2f92737fdf947ed6cc710b02c570036e8232657bea0d39ec925619c317c6c",
  },
  {
    type: "Mid/Side Processing",
    hash: "7bff9781776def787697fd5c4c3fa5189045c2bc88a69166932284c6980e84e2",
  },
  {
    type: "Phaser",
    hash: "f7026c9bdaded8fe217559f49cb6a2408dfa30b0cea20ea723d259e3ee066fb8",
  },
  {
    type: "Flanger",
    hash: "92f2d3fea3683a277cf2c9ee06bb777e3d3e43e371d9fb0ca1462c1f885c4ea0",
  },
  {
    type: "Vibrato",
    hash: "e05f774f5057f4f126ac86058a983eac934ab0549f67ca6318db793eda2fbb7e",
  },
  {
    type: "Rotary Speaker",
    hash: "d8a5d0a16b265731c978f02261e4550942c2c5249eb3d8474eeb958f6ca5a9a5",
  },
  {
    type: "Detune",
    hash: "4efb6993ea88bc86707a754300d83e4bdc9ac99b9f80274d6b82ea411e617031",
  },
  {
    type: "Frequency Shifter",
    hash: "60471aca3c4e95028207c2744b381a9163cc20b25e1c982be931dce75cc68723",
  },
  {
    type: "Pitch Shift",
    hash: "b9b295d6888aea686b81745c911e8aff37844b6bc03060eaad5b95415fcb06fe",
  },
  {
    type: "Unison",
    hash: "ef95d05e2199f1ef5374816b26b92f7490a70102a32670a255c2e4cb251fc336",
  },
  {
    type: "Vocal Doubling",
    hash: "b61cce56dbf2707508ee97779d78d23dfa508b90545a668f972b7be14ac68d58",
  },
  {
    type: "Echo",
    hash: "6c63ab38b7b25b446cef8177916e08520314c46bfbc55af0ad11bcc9310d27d4",
  },
  {
    type: "Ping Pong Delay",
    hash: "e04094f71c549a80a05d9a6fe276addb8115f3051d66f2af4c5ef10de6d1c0eb",
  },
  {
    type: "Multitap Delay",
    hash: "5b6439a9f9443fed288c2f431ddc76b26289e0566a432c6ff58e5520fce7e425",
  },
  {
    type: "Comb Filter",
    hash: "34ab947e6107dfb213202a733d4e937a74a96f13aca5155fb90a1c691439aa5d",
  },
  {
    type: "Reverb",
    hash: "12645a78f6b3f64be6ed47ff7f82b5dbed09042d5510c87c934bb7ea6811bb6f",
  },
  {
    type: "Spring Reverb",
    hash: "a38d2963c58b6f14ab838c0d1ddcde029bda2f91a017e89ec0cebce4fe532506",
  },
  {
    type: "Gated Reverb",
    hash: "fba0529a0bbdf5a4b47d066d6a173a7d08e4d285eda7a8801919c75cddc3e9d0",
  },
  {
    type: "EQ",
    hash: "00de8e367d49792ce61db4165b8e653593e7cd0c71b99ee42fc4c370b822e0a1",
  },
  {
    type: "Low Pass",
    hash: "5cf6404a8da56705abdc887f84527b9563af34dce81c0c1a310170488c680c7f",
  },
  {
    type: "High Pass",
    hash: "26a1b5b96149254f62b5f2267b1519d4b09fbbdf9066d545a2002d779bb05a5c",
  },
  {
    type: "Band Pass",
    hash: "e044e3aaccfedefba128248ad69399c8c7a27c7428fda58a579527bb91d1cab2",
  },
]) {
  for (const mode of ["public", "bound"]) {
    test(`${type} ${mode} preserves every sample across control and processor changes`, () => {
      const effect = createEffect(type);
      // Math.tanh can differ in its final double-precision bits across engines.
      // Check these shapers at the Float32 precision delivered to the worklet;
      // the independent curve fixtures below also check double precision.
      const output =
        type === "Overdrive" || type === "Soft Clipping"
          ? new Float32Array(1024 * 2)
          : new Float64Array(1024 * 2);
      let render = prepareEffectProcessor(effect, 1000);
      for (let frame = 0; frame < 1024; frame++) {
        if (frame === 128) {
          for (const [key, value] of Object.entries(effect.parameters)) {
            if (typeof value === "number") {
              effect.parameters[key] = value * 1.2;
            }
          }
          effect.parameters["mode"] = "Half";
          effect.parameters["bandCount"] = 3;
          effect.parameters["band1Type"] = "peaking";
          effect.parameters["band1Frequency"] = 200;
          effect.parameters["band1Gain"] = 8;
          effect.parameters["band2Type"] = "highpass";
          effect.parameters["band2Frequency"] = 90;
          effect.parameters["band2Gain"] = -4;
        }
        if (frame === 384) {
          effect.type = "Gain";
        }
        if (frame === 448) {
          effect.type = type;
        }
        if (frame === 768) {
          resetEffects([effect]);
        }
        const overrides =
          frame >= 256 && frame < 384
            ? {
                frequency: 300,
                drive: 3,
                stages: 10,
                gain: -9,
                depth: 75,
                rate: 2,
                feedback: 80,
                decay: 7,
                time: 0.1,
                damping: 150,
                voices: 4,
                spread: 45,
                cents: -20,
                phaseRadians: 1.234,
                shift: -73.5,
                width: 140,
                sampleRate: 450,
                bits: 3.2,
                bandCount: 1,
                resonance: 2,
                slope: 36,
              }
            : undefined;
        const sampleRate = frame < 512 ? 1000 : 2000;
        if (frame === 384 || frame === 448 || frame === 512 || frame === 768) {
          render = prepareEffectProcessor(effect, sampleRate);
        }
        const input: [number, number] =
          frame < 640 ? [Math.sin(frame * 0.17) * 0.7, Math.cos(frame * 0.11) * 0.4] : [0, 0];
        const pair =
          mode === "bound"
            ? render(input, frame / 1000, overrides)
            : processEffect(input, effect, sampleRate, frame / 1000, overrides);
        [output[frame * 2], output[frame * 2 + 1]] = pair;
      }
      expect(createHash("sha256").update(output).digest("hex")).toBe(hash);
    });
  }
}

// Calculated with 70-digit decimal arithmetic, independently of Math.tanh.
// Cover the linear region, knee and saturation at zero, default and maximum drive.
for (const type of ["Overdrive", "Soft Clipping"]) {
  for (const mode of ["public", "bound"]) {
    test(`${type} ${mode} matches the high-precision transfer curve`, () => {
      const effect = createEffect(type);
      const render = prepareEffectProcessor(effect, 44_100);
      const inputs = [0.001, 0.25, 1, 4];
      for (const { drive, expected } of [
        {
          drive: 0,
          expected: [
            0.0009999996666668, 0.24491866240370913, 0.7615941559557649, 0.999329299739067,
          ],
        },
        {
          drive: 6,
          expected: [
            0.0014125356701546552, 0.3264940913740111, 0.6822412113171794, 0.7079456188915154,
          ],
        },
        {
          drive: 40,
          expected: [0.009966799462495582, 0.1, 0.1, 0.1],
        },
      ]) {
        effect.parameters["drive"] = drive;
        for (const [index, input] of inputs.entries()) {
          const output =
            mode === "bound"
              ? render([input, -input], 0)
              : processEffect([input, -input], effect, 44_100, 0);
          const value = required(expected[index]);
          expect(output[0]).toBeCloseTo(value, 14);
          expect(output[1]).toBeCloseTo(-value, 14);
        }
      }
    });
  }
}

test("unknown effect types use the fallback, including inherited object names", () => {
  for (const type of ["unknown", "constructor", "__proto__", "toString"]) {
    const effect = createEffect("Echo");
    effect.type = type;
    expect(processEffect([0.25, -0.5], effect, 1000, 0)).toEqual([0.25, -0.5]);
    effect.enabled = false;
    expect(processEffect([0.4, -0.1], effect, 1000, 0.001)).toEqual([0.4, -0.1]);
  }
});

test("public effect outputs remain independent after processing subsequent samples", () => {
  for (const type of ["Gain", "EQ", "Phaser", "Flanger", "Vocal Doubling", "Reverb"]) {
    const effect = createEffect(type);
    const input: [number, number] = [0.3, -0.5];
    const first = processEffect(input, effect, 1000, 0);
    const reference: [number, number] = [...first];
    processEffect([0.7, 0.4], effect, 1000, 0.001);
    expect(first).toEqual(reference);
    expect(input).toEqual([0.3, -0.5]);
  }
});

test("bound processors support feeding their previous output back into the same effect", () => {
  for (const type of ["Gain", "EQ", "Phaser", "Flanger", "Vocal Doubling", "Reverb"]) {
    const effect = createEffect(type);
    const reference = structuredClone(effect);
    const render = prepareEffectProcessor(effect, 1000);
    let input: [number, number] = [0.3, -0.5];
    let expected: [number, number] = [...input];
    for (let frame = 0; frame < 10; frame++) {
      input = render(input, frame / 1000);
      expected = processEffect(expected, reference, 1000, frame / 1000);
      expect(input).toEqual(expected);
    }
  }
});

for (const mode of ["public", "bound"]) {
  test(`${mode} delay allocates a full buffer after editing a filter into Echo`, () => {
    const effect = createEffect("Low Pass");
    processEffect([0.2, -0.3], effect, 1000, 0);
    effect.type = "Echo";
    effect.parameters = { time: 0.25, feedback: 30, damping: 5000 };
    const reference = createEffect("Echo");
    reference.parameters = { time: 0.25, feedback: 30, damping: 5000 };
    const render = prepareEffectProcessor(effect, 1000);
    for (let frame = 1; frame < 300; frame++) {
      const input: [number, number] = [Math.sin(frame * 0.17), Math.cos(frame * 0.11)];
      const actual =
        mode === "bound"
          ? render(input, frame / 1000)
          : processEffect(input, effect, 1000, frame / 1000);
      expect(actual).toEqual(processEffect(input, reference, 1000, frame / 1000));
    }
  });
  test(`${mode} echo and reverb start clean on type edits`, () => {
    const effect = createEffect("Echo");
    effect.parameters = { time: 0.037, feedback: 2, damping: 5000 };
    const echo = structuredClone(effect);
    const reverb = createEffect("Reverb");
    let render = prepareEffectProcessor(effect, 1000);
    for (let frame = 0; frame < 1200; frame++) {
      if (frame === 384) {
        effect.type = "Reverb";
        effect.parameters = { decay: 2 };
        render = prepareEffectProcessor(effect, 1000);
      } else if (frame === 768) {
        effect.type = "Echo";
        effect.parameters = { time: 0.037, feedback: 2, damping: 5000 };
        resetEffects([echo]);
        render = prepareEffectProcessor(effect, 1000);
      }
      const input: [number, number] = [Math.sin(frame * 0.17), Math.cos(frame * 0.11)];
      const actual =
        mode === "bound"
          ? render(input, frame / 1000)
          : processEffect(input, effect, 1000, frame / 1000);
      const reference = effect.type === "Reverb" ? reverb : echo;
      expect(actual).toEqual(processEffect(input, reference, 1000, frame / 1000));
    }
  });
}

test("reverb diffuses transients and the long decay falls about 60 dB in 15 seconds", () => {
  const sampleRate = 48_000;
  const effect = createEffect("Reverb");
  const render = prepareEffectProcessor(effect, sampleRate);
  const silence: [number, number] = [0, 0];
  const overrides = { decay: 15 };
  expect(render([1, 0], 0, overrides)).toEqual([1, 0]);
  let earlyPeak = 0;
  let earlyReflections = 0;
  let stereoDifference = 0;
  let dcResponse = 0;
  let referenceEnergy = 0;
  let lateEnergy = 0;
  let lowLeft = 0;
  let lowRight = 0;
  const lowpass = 1 - Math.exp((-2 * Math.PI * 300) / sampleRate);
  for (let frame = 1; frame < 17 * sampleRate; frame++) {
    const seconds = frame / sampleRate;
    const [left, right] = render(silence, seconds, overrides);
    dcResponse += left;
    if (seconds < 0.1) {
      const peak = Math.max(Math.abs(left), Math.abs(right));
      earlyPeak = Math.max(earlyPeak, peak);
      earlyReflections += Number(peak > 0.00001);
      stereoDifference += (left - right) ** 2;
    }
    // Measure the low band where damping leaves the selected decay time intact.
    lowLeft += (left - lowLeft) * lowpass;
    lowRight += (right - lowRight) * lowpass;
    if (seconds >= 1 && seconds < 2) {
      referenceEnergy += lowLeft ** 2 + lowRight ** 2;
    }
    if (seconds >= 16) {
      lateEnergy += lowLeft ** 2 + lowRight ** 2;
    }
  }
  expect(earlyPeak).toBeLessThan(0.1);
  expect(earlyReflections).toBeGreaterThan(1000);
  expect(stereoDifference).toBeGreaterThan(0.0001);
  expect(Math.abs(dcResponse)).toBeLessThan(1.75);
  const decayDb = 10 * Math.log10(lateEnergy / referenceEnergy);
  expect(decayDb).toBeGreaterThan(-65);
  expect(decayDb).toBeLessThan(-55);
});

for (const type of ["Reverb", "Spring Reverb"]) {
  test(`${type} keeps a steady tone free of harmonics and excessive resonance`, () => {
    const sampleRate = 48_000;
    const render = prepareEffectProcessor(createEffect(type), sampleRate);
    const amplitude = 12;
    let wetEnergy = 0;
    let sine = 0;
    let cosine = 0;
    for (let frame = 0; frame < 5 * sampleRate; frame++) {
      const seconds = frame / sampleRate;
      const phase = 2 * Math.PI * 99 * seconds;
      const input = amplitude * Math.sin(phase);
      const [left] = render([input, 0], seconds);
      if (seconds >= 4) {
        const wet = left - input;
        wetEnergy += wet ** 2;
        sine += wet * Math.sin(phase);
        cosine += wet * Math.cos(phase);
      }
    }
    const wetMeanSquare = wetEnergy / sampleRate;
    const toneMeanSquare = 2 * ((sine / sampleRate) ** 2 + (cosine / sampleRate) ** 2);
    const dryMeanSquare = amplitude ** 2 / 2;
    expect(wetMeanSquare / dryMeanSquare).toBeLessThan(1.75 ** 2);
    expect(Math.abs(wetMeanSquare - toneMeanSquare) / dryMeanSquare).toBeLessThan(1e-8);
  });
}
