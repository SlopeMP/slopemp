import { expect, test } from "bun:test";

import { required } from "../../src/model";
import { SF2_DEFAULT_GENERATORS, SF2_DEFAULT_MODULATORS } from "../../src/synth/soundfont";
import type { SFPreset, SoundFont } from "../../src/synth/soundfont-file";
import { prepareSoundFontVoice } from "../../src/synth/soundfont-voice";

const makeFont = (overrides: ReadonlyMap<number, number> = new Map()): SoundFont => {
  const generators = new Map(SF2_DEFAULT_GENERATORS);
  generators.set(43, (72 << 8) | 48);
  generators.set(31, 120);
  generators.set(27, -1200);
  for (const [generator, value] of overrides) {
    generators.set(generator, value);
  }
  const preset: SFPreset = {
    name: "Prepared zone",
    bank: 0,
    program: 0,
    zones: [{ generators, sampleIndex: 0, modulators: [] }],
  };
  return {
    samples: new Float32Array(32),
    headers: [
      {
        start: 0,
        end: 32,
        loopStart: 0,
        loopEnd: 32,
        sampleRate: 8000,
        root: 60,
        correction: 0,
        link: 0,
        type: 1,
      },
    ],
    presets: [preset],
  };
};

test("repeated SoundFont notes reuse metadata and keep playback state independent", () => {
  const font = makeFont();
  const preset = required(font.presets[0]);
  const first = prepareSoundFontVoice(font, preset, 60);
  const a = required(first.zones[0]);
  a.position = 17;
  a.rateCents = 500;
  a.history.leftInput1 = 0.75;
  first.finished = true;
  const second = prepareSoundFontVoice(font, preset, 60);
  const b = required(second.zones[0]);
  expect(b.modEnvelope).toBe(a.modEnvelope);
  expect(b.volEnvelope).toBe(a.volEnvelope);
  expect(b.position).toBe(0);
  expect(b.rateCents).toBeNaN();
  expect(Object.values(b.history).every((value) => value === 0)).toBe(true);
  expect(b.history).not.toBe(a.history);
  expect(b.modEnvelopeState).not.toBe(a.modEnvelopeState);
  expect(b.volEnvelopeState).not.toBe(a.volEnvelopeState);
  expect(second.finished).toBe(false);
});

test("prepared SoundFont metadata keeps key ranges and key-scaled envelopes distinct", () => {
  const font = makeFont();
  const preset = required(font.presets[0]);
  const middle = required(prepareSoundFontVoice(font, preset, 60).zones[0]);
  const high = required(prepareSoundFontVoice(font, preset, 72).zones[0]);
  expect(middle.modEnvelope).not.toBe(high.modEnvelope);
  expect(middle.modEnvelope.hold).toBeGreaterThan(high.modEnvelope.hold);
  expect(prepareSoundFontVoice(font, preset, 47).zones).toHaveLength(0);
  expect(prepareSoundFontVoice(font, preset, 73).zones).toHaveLength(0);
  expect(prepareSoundFontVoice(font, preset, 60).zones[0]?.modEnvelope).toBe(middle.modEnvelope);
});

test("fixed SoundFont velocity scales gain with the default velocity modulator", () => {
  const font = makeFont(new Map([[47, 100]]));
  const preset = required(font.presets[0]);
  const zone = required(preset.zones[0]);
  const voice = prepareSoundFontVoice(
    font,
    { ...preset, zones: [{ ...zone, modulators: SF2_DEFAULT_MODULATORS }] },
    60,
  );
  expect(required(voice.zones[0]).gain).toBeCloseTo(0.5 * (100 / 127) ** 2, 12);
});

test("font and preset replacements get fresh prepared metadata", () => {
  const font = makeFont();
  const preset = required(font.presets[0]);
  const original = required(prepareSoundFontVoice(font, preset, 60).zones[0]);
  const replacement = {
    ...font,
    headers: [{ ...required(font.headers[0]), start: 4, correction: 25 }],
  };
  const replaced = required(prepareSoundFontVoice(replacement, preset, 60).zones[0]);
  expect(replaced.position).toBe(4);
  expect(replaced.tuning).toBe(25);
  expect(replaced.modEnvelope).not.toBe(original.modEnvelope);
  const newPreset = { ...preset, program: 1 };
  const switched = prepareSoundFontVoice(font, newPreset, 60);
  expect(switched.program).toBe(1);
  expect(switched.zones[0]?.modEnvelope).not.toBe(original.modEnvelope);
});

test("zone bounds and invalid sample rates are contained", () => {
  for (const sampleRate of [0, -1, Number.NaN, Infinity, 8000]) {
    const font = makeFont(
      new Map([
        [0, -100],
        [1, 100],
        [2, -100],
        [3, 100],
      ]),
    );
    required(font.headers[0]).sampleRate = sampleRate;
    const preset = required(font.presets[0]);
    const voice = prepareSoundFontVoice(font, preset, 60);
    expect(voice.zones).toHaveLength(sampleRate === 8000 ? 1 : 0);
    if (sampleRate === 8000) {
      expect(voice.zones[0]).toMatchObject({ start: 0, end: 32, loopStart: 0, loopEnd: 32 });
    }
  }
  const font = makeFont(new Map([[0, 100]]));
  const preset = required(font.presets[0]);
  expect(prepareSoundFontVoice(font, preset, 60).zones).toHaveLength(0);
  const missing = { ...preset, zones: [{ ...required(preset.zones[0]), sampleIndex: 99 }] };
  expect(prepareSoundFontVoice(font, missing, 60).zones).toHaveLength(0);
});

test("stereo partners are linked only when valid and absent from matching zones", () => {
  for (const partnerEnd of [48, 64, 100]) {
    const font = makeFont();
    font.samples = new Float32Array(64);
    const header = required(font.headers[0]);
    header.type = 4;
    header.link = 1;
    font.headers.push({ ...header, type: 2, link: 0, start: 32, end: partnerEnd });
    const preset = required(font.presets[0]);
    expect(prepareSoundFontVoice(font, preset, 60).zones[0]?.linkedOffset).toBe(
      partnerEnd === 64 ? 32 : 0,
    );
    const paired = {
      ...preset,
      zones: [...preset.zones, { ...required(preset.zones[0]), sampleIndex: 1 }],
    };
    expect(prepareSoundFontVoice(font, paired, 60).zones.every((zone) => zone.mono)).toBe(true);
  }
});

test("extreme LFO frequencies stay within SF2 limits", () => {
  for (const value of [Number.MAX_VALUE, -Number.MAX_VALUE, Infinity, -Infinity, Number.NaN]) {
    const font = makeFont(
      new Map([
        [22, value],
        [24, value],
      ]),
    );
    const preset = required(font.presets[0]);
    const zone = required(prepareSoundFontVoice(font, preset, 60).zones[0]);
    expect(Number.isFinite(zone.modRate)).toBe(true);
    expect(Number.isFinite(zone.vibRate)).toBe(true);
    expect(zone.modRate).toBeGreaterThan(0);
    expect(zone.modRate).toBeLessThan(700);
  }
});
