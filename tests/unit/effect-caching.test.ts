import { expect, test } from "bun:test";

import { prepareEffectProcessor, processEffect, SongRenderer } from "../../src/audio";
import { createEffect } from "../../src/instruments";
import { createNote, createSong, required } from "../../src/model";
import { StereoReverb } from "../../src/reverb";

// Recorded stereo output protects the delay history and crossfades while controls
// are edited, overridden by automation, and restored to their saved values.
for (const { type, expected } of [
  {
    type: "Vocal Doubling",
    expected: [
      [0.36757791372652915, -0.018309687149345055],
      [0.4374391263245727, -0.0809746266263367],
      [0.618573183575271, 0.3856883031524736],
      [-0.5624097838047047, -0.2252717117844515],
      [0.5572938124292851, -0.1404045070381958],
      [-0.34070760056926197, 0.3650735722769294],
    ],
  },
  {
    type: "Unison",
    expected: [
      [0.3719894758933502, -0.019081976565507808],
      [0.4374391263245727, -0.0809746266263367],
      [0.6131064294044044, 0.37291081137541493],
      [-0.5301867091161325, -0.21139931872260692],
      [0.6076552713841197, -0.09017952641076904],
      [-0.3968335861896495, 0.43270487448075234],
    ],
  },
  {
    type: "Pitch Shift",
    expected: [
      [-0.5689446926116943, 0.489344984292984],
      [-0.6998746991157532, 0.4751162827014923],
      [-0.9613974690437317, 0.0022128489799797535],
      [-0.12604424243069456, 0.1765467791670651],
      [-0.9750934890800409, -0.4737624460961309],
      [-0.13630651450612646, 0.08469786872705015],
    ],
  },
]) {
  test(`${type} retains its sound through live pitch and stereo control changes`, () => {
    const effect = createEffect(type);
    const frames = [79, 80, 120, 140, 160, 180];
    for (let frame = 0; frame <= 180; frame++) {
      if (frame === 80) {
        effect.parameters["cents"] = 35;
      }
      if (frame === 100) {
        effect.parameters["voices"] = 4;
      }
      if (frame === 120) {
        effect.parameters["spread"] = 20;
      }
      if (frame === 140) {
        effect.parameters["interval"] = 7;
      }
      const actual = processEffect(
        [Math.sin(frame * 0.17), Math.cos(frame * 0.11) * 0.5],
        effect,
        1000,
        frame / 1000,
        frame >= 160 && frame < 180
          ? { cents: 60, interval: -5, voices: 3, spread: 95 }
          : undefined,
      );
      const index = frames.indexOf(frame);
      if (index !== -1) {
        const reference = required(expected[index]);
        expect(actual[0]).toBeCloseTo(required(reference[0]), 14);
        expect(actual[1]).toBeCloseTo(required(reference[1]), 14);
      }
    }
  });
}

const effectInput = (frame: number): [number, number] => {
  if (frame === 0) {
    return [0.8, -0.4];
  }
  return [0, 0];
};

for (const mode of ["public", "prepared"]) {
  test(`${mode} effects rebuild cleanly after live type changes`, (): void => {
    const effect = createEffect("Low Pass");
    const render = prepareEffectProcessor(effect, 1000);
    for (const type of [
      "Low Pass",
      "Delay",
      "Multitap Delay",
      "Reverb",
      "Spring Reverb",
      "Low Pass",
      "Monoize",
      "Low Pass",
      "Compressor",
      "Sample Rate Reduction",
      "Delay",
    ]) {
      const fresh = createEffect(type);
      effect.type = type;
      effect.parameters = { ...fresh.parameters };
      effect.parameters["time"] = 4;
      fresh.parameters["time"] = 4;
      for (let frame = 0; frame < 9000; frame++) {
        const seconds = frame / 1000;
        const actual =
          mode === "prepared"
            ? render(effectInput(frame), seconds)
            : processEffect(effectInput(frame), effect, 1000, seconds);
        expect([...actual]).toEqual(processEffect(effectInput(frame), fresh, 1000, seconds));
      }
    }
  });
}

for (const type of [
  "Delay",
  "Multitap Delay",
  "Reverb",
  "Spring Reverb",
  "Chorus",
  "Pitch Shift",
]) {
  for (const mode of ["public", "prepared"]) {
    test(`${type} ${mode} resets history when the sample rate changes`, (): void => {
      const effect = createEffect(type);
      for (const sampleRate of [1000, 2000, 1000, 48_000, 96_000]) {
        const fresh = createEffect(type);
        const render = prepareEffectProcessor(effect, sampleRate);
        for (let frame = 0; frame < 256; frame++) {
          const input: [number, number] = [Math.sin(frame * 0.17), Math.cos(frame * 0.11)];
          const expected = processEffect(input, fresh, sampleRate, frame / sampleRate);
          const actual =
            mode === "prepared"
              ? render(input, frame / sampleRate)
              : processEffect(input, effect, sampleRate, frame / sampleRate);
          expect([...actual]).toEqual(expected);
        }
      }
    });
  }
}

test("prepared processors recover after another binding changes the sample rate", (): void => {
  const effect = createEffect("Delay");
  const lowRate = prepareEffectProcessor(effect, 1000);
  const highRate = prepareEffectProcessor(effect, 2000);
  lowRate([1, -1], 0);
  const highFresh = createEffect("Delay");
  expect([...highRate([0.5, -0.5], 0)]).toEqual(processEffect([0.5, -0.5], highFresh, 2000, 0));
  const lowFresh = createEffect("Delay");
  expect([...lowRate([0.25, -0.25], 0)]).toEqual(processEffect([0.25, -0.25], lowFresh, 1000, 0));
});

test("SongRenderer resets effects edited in place while retaining their id", (): void => {
  const song = createSong();
  song.channels = song.channels.slice(0, 1);
  const channel = required(song.channels[0]);
  required(channel.patterns[1]).notes = [createNote(0, 16, 48)];
  channel.cells[0] = 1;
  const effect = createEffect("Low Pass");
  channel.effects = [effect];
  const referenceSong = structuredClone(song);
  const referenceChannel = required(referenceSong.channels[0]);
  const renderer = new SongRenderer(song, 1000);
  const reference = new SongRenderer(referenceSong, 1000);
  for (const type of ["Low Pass", "Delay", "Multitap Delay", "Reverb", "Low Pass"]) {
    const fresh = createEffect(type);
    effect.type = type;
    effect.parameters = { ...fresh.parameters };
    referenceChannel.effects = [fresh];
    for (let frame = 0; frame < 512; frame++) {
      expect(renderer.sample()).toEqual(reference.sample());
    }
  }
});

for (const otherType of ["Delay", "Reverb"]) {
  test(`owner-scoped effects keep independent histories with duplicate IDs (${otherType})`, (): void => {
    const song = createSong();
    const channel = required(song.channels[0]);
    const other = required(song.channels[1]);
    const instrument = required(channel.instruments[0]);
    const first = createEffect("Delay");
    const second = createEffect(otherType);
    second.id = first.id;
    const third = structuredClone(second);
    channel.effects = [first];
    other.effects = [second];
    instrument.effects = [third];
    const renderer = new SongRenderer(song, 1000);
    const references = [first, second, third].map((effect) => structuredClone(effect));
    for (let frame = 0; frame < 1000; frame++) {
      const input = effectInput(frame);
      expect([...renderer["chain"](input, channel.effects, channel)]).toEqual(
        processEffect(input, required(references[0]), 1000, 0),
      );
      expect([...renderer["chain"]([0, 0], other.effects, other)]).toEqual(
        processEffect([0, 0], required(references[1]), 1000, 0),
      );
      expect([...renderer["chain"]([0, 0], instrument.effects, channel, instrument)]).toEqual(
        processEffect([0, 0], required(references[2]), 1000, 0),
      );
    }
    expect(renderer["runtimeEffects"].size).toBe(3);
    const clone = structuredClone(song);
    renderer.song = clone;
    renderer["refreshSong"]();
    const clonedChannel = required(clone.channels[0]);
    expect([...renderer["chain"]([0, 0], clonedChannel.effects, clonedChannel)]).toEqual(
      processEffect([0, 0], required(references[0]), 1000, 0),
    );
  });
}

test("removed effects and reset release runtimes even when effect arrays are reused", (): void => {
  const song = createSong();
  const channel = required(song.channels[0]);
  const effect = createEffect("Delay");
  const effects = [effect];
  channel.effects = effects;
  const renderer = new SongRenderer(song, 1000);
  renderer["chain"]([1, -1], effects, channel);
  const runtime = required([...renderer["runtimeEffects"].values()][0]);
  channel.effects = [];
  renderer["refreshSong"]();
  expect(renderer["runtimeEffects"].size).toBe(0);
  expect(runtime.render).toBeUndefined();
  channel.effects = effects;
  expect([...renderer["chain"]([0, 0], effects, channel)]).toEqual([0, 0]);
  renderer.reset();
  expect(renderer["runtimeEffects"].size).toBe(0);
  for (let frame = 0; frame < 1000; frame++) {
    expect([...renderer["chain"]([0, 0], effects, channel)]).toEqual([0, 0]);
  }
});

test("refresh prunes removed instrument voices and disabled SoundFont sends", (): void => {
  const song = createSong();
  const channel = required(song.channels[0]);
  const instrument = required(channel.instruments[0]);
  const renderer = new SongRenderer(song, 1000);
  renderer["soundFontSends"].set(instrument.id, { reverb: new StereoReverb(1000) });
  renderer["refreshSong"]();
  expect(renderer["soundFontSends"].size).toBe(0);
  required(channel.patterns[1]).notes = [createNote(0, 16, 48)];
  channel.cells[0] = 1;
  renderer.sample();
  channel.instruments = [];
  renderer["refreshSong"]();
  expect(renderer["instrumentVoices"].has(instrument.id)).toBe(false);
  expect(renderer["scheduledNotes"].has(instrument.id)).toBe(false);
  expect(renderer["effectNotes"].has(instrument.id)).toBe(false);
  expect(renderer["voices"].size).toBe(0);
});
