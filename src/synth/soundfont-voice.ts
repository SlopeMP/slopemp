import { clamp } from "../model";
import {
  absoluteCentsToHz,
  applySFModulators,
  createSFEnvelopeState,
  defaultSFControllers,
  prepareSFEnvelope,
  timecentsToSeconds,
} from "./soundfont";
import type { PreparedSFEnvelope, SFEnvelopeState } from "./soundfont";
import type { SFPreset, SFSample, SoundFont } from "./soundfont-file";

const TAU = Math.PI * 2;

// These values depend on the font, preset and original key, never on voice age.
type SFZoneConfig = Readonly<{
  header: SFSample;
  start: number;
  end: number;
  loopStart: number;
  loopEnd: number;
  mode: number;
  linkedOffset: number;
  fixedKey: number;
  root: number;
  scale: number;
  tuning: number;
  gain: number;
  modEnvelope: PreparedSFEnvelope;
  volEnvelope: PreparedSFEnvelope;
  modPitch: number;
  vibPitch: number;
  envPitch: number;
  modDelay: number;
  vibDelay: number;
  modRate: number;
  vibRate: number;
  cutoff: number;
  modFilter: number;
  envFilter: number;
  q: number;
  mono: boolean;
  modVolume: number;
  panL: number;
  panR: number;
  reverb: number;
  chorus: number;
}>;
type SFVoiceZone = SFZoneConfig & {
  position: number;
  rateCents: number;
  playbackRate: number;
  filterCents: number;
  b0: number;
  a1: number;
  a2: number;
  history: {
    leftInput1: number;
    leftInput2: number;
    leftOutput1: number;
    leftOutput2: number;
    rightInput1: number;
    rightInput2: number;
    rightOutput1: number;
    rightOutput2: number;
  };
  modEnvelopeState: SFEnvelopeState;
  volEnvelopeState: SFEnvelopeState;
};
export type SFVoiceState = {
  block: number;
  font: SoundFont;
  bank: number;
  program: number;
  originalKey: number;
  frequency: number;
  midi: number;
  zones: SFVoiceZone[];
  finished: boolean;
};
const prepareZones = (
  font: SoundFont,
  preset: SFPreset,
  originalKey: number,
): readonly SFZoneConfig[] => {
  const state = defaultSFControllers(originalKey);
  const zones: SFZoneConfig[] = [];
  const matchingZones = preset.zones.filter((zone): boolean => {
    const keyRange = zone.generators.get(43) ?? 32_512;
    const velocityRange = zone.generators.get(44) ?? 32_512;
    const fixedKey = zone.generators.get(46) ?? -1;
    const fixedVelocity = zone.generators.get(47) ?? -1;
    const key = fixedKey >= 0 ? fixedKey : originalKey;
    const velocity = fixedVelocity >= 0 ? fixedVelocity : state.velocity;
    if (
      key < (keyRange & 255) ||
      key > keyRange >>> 8 ||
      velocity < (velocityRange & 255) ||
      velocity > velocityRange >>> 8
    ) {
      return false;
    }
    return true;
  });
  for (const zone of matchingZones) {
    const fixedKey = zone.generators.get(46) ?? -1;
    const fixedVelocity = zone.generators.get(47) ?? -1;
    const key = fixedKey >= 0 ? fixedKey : originalKey;
    const velocity = fixedVelocity >= 0 ? fixedVelocity : state.velocity;
    const g = applySFModulators(zone.generators, zone.modulators, {
      ...state,
      key,
      velocity,
    });
    // EMU hardware scales the written attenuation, while modulators add full centibels.
    const initialAttenuation = zone.generators.get(48) ?? 0;
    const modulatedAttenuation = (g.get(48) ?? 0) - initialAttenuation;
    const attenuation = clamp(initialAttenuation * 0.4 + modulatedAttenuation, 0, 1440);
    const header = font.headers[zone.sampleIndex];
    if (!header || !Number.isFinite(header.sampleRate) || header.sampleRate <= 0) {
      continue;
    }
    const lower = Math.max(0, header.start);
    const upper = Math.min(font.samples.length, header.end);
    if (!Number.isFinite(lower) || !Number.isFinite(upper) || upper <= lower) {
      continue;
    }
    const start = clamp(header.start + (g.get(0) ?? 0) + (g.get(4) ?? 0) * 32_768, lower, upper);
    const end = clamp(header.end + (g.get(1) ?? 0) + (g.get(12) ?? 0) * 32_768, lower, upper);
    if (end <= start) {
      continue;
    }
    const rootOverride = g.get(58) ?? -1;
    const pan = clamp((g.get(17) ?? 0) / 500, -1, 1, 0);
    const linked = font.headers[header.link];
    // Some banks use a placeholder link on separately panned left and right zones.
    const stereoPair =
      linked !== undefined &&
      !matchingZones.some(
        (candidate) => candidate !== zone && candidate.sampleIndex === header.link,
      ) &&
      linked.link === zone.sampleIndex &&
      Number.isFinite(linked.start) &&
      Number.isFinite(linked.end) &&
      linked.start >= 0 &&
      linked.end <= font.samples.length &&
      start + linked.start - header.start >= linked.start &&
      end + linked.start - header.start <= linked.end &&
      ((header.type === 2 && linked.type === 4) || (header.type === 4 && linked.type === 2));
    const linkedOffset = stereoPair ? linked.start - header.start : 0;
    zones.push({
      header,
      start,
      end,
      loopStart: clamp(header.loopStart + (g.get(2) ?? 0) + (g.get(45) ?? 0) * 32_768, start, end),
      loopEnd: clamp(header.loopEnd + (g.get(3) ?? 0) + (g.get(50) ?? 0) * 32_768, start, end),
      mode: (g.get(54) ?? 0) & 3,
      linkedOffset,
      fixedKey,
      root: rootOverride >= 0 ? rootOverride : header.root,
      scale: g.get(56) ?? 100,
      tuning: (g.get(51) ?? 0) * 100 + (g.get(52) ?? 0) + header.correction,
      gain: 0.5 * 10 ** (-attenuation / 200),
      modEnvelope: prepareSFEnvelope(g, key, false),
      volEnvelope: prepareSFEnvelope(g, key, true),
      modPitch: g.get(5) ?? 0,
      vibPitch: g.get(6) ?? 0,
      envPitch: g.get(7) ?? 0,
      modDelay: timecentsToSeconds(g.get(21) ?? -12_000),
      vibDelay: timecentsToSeconds(g.get(23) ?? -12_000),
      modRate: absoluteCentsToHz(clamp(g.get(22) ?? 0, -16_000, 4500, 0)) * TAU,
      vibRate: absoluteCentsToHz(clamp(g.get(24) ?? 0, -16_000, 4500, 0)) * TAU,
      cutoff: g.get(8) ?? 13_500,
      modFilter: g.get(10) ?? 0,
      envFilter: g.get(11) ?? 0,
      q: 10 ** (clamp(g.get(9) ?? 0, 0, 960) / 200),
      mono: linkedOffset === 0,
      modVolume: (g.get(13) ?? 0) / 10,
      panL: Math.cos((Math.max(0, pan) * Math.PI) / 2),
      panR: Math.cos((Math.max(0, -pan) * Math.PI) / 2),
      reverb: clamp((g.get(16) ?? 0) / 1000, 0, 1),
      chorus: clamp((g.get(15) ?? 0) / 1000, 0, 1),
    });
  }
  return zones;
};

// Weak ownership releases prepared metadata when a font is removed or replaced.
const preparedZones = new WeakMap<
  SoundFont,
  WeakMap<SFPreset, Map<number, readonly SFZoneConfig[]>>
>();
const cachedZones = (
  font: SoundFont,
  preset: SFPreset,
  originalKey: number,
): readonly SFZoneConfig[] => {
  // Bound metadata to the MIDI key space while retaining out-of-range playback.
  if (!Number.isInteger(originalKey) || originalKey < 0 || originalKey > 127) {
    return prepareZones(font, preset, originalKey);
  }
  let presets = preparedZones.get(font);
  if (!presets) {
    presets = new WeakMap();
    preparedZones.set(font, presets);
  }
  let keys = presets.get(preset);
  if (!keys) {
    keys = new Map();
    presets.set(preset, keys);
  }
  let zones = keys.get(originalKey);
  if (!zones) {
    zones = prepareZones(font, preset, originalKey);
    keys.set(originalKey, zones);
  }
  return zones;
};

export const prepareSoundFontVoice = (
  font: SoundFont,
  preset: SFPreset,
  originalKey: number,
): SFVoiceState => ({
  block: 0,
  font,
  bank: preset.bank,
  program: preset.program,
  originalKey,
  frequency: Number.NaN,
  midi: 0,
  zones: cachedZones(font, preset, originalKey).map((zone): SFVoiceZone => ({
    ...zone,
    position: zone.start,
    rateCents: Number.NaN,
    playbackRate: 0,
    filterCents: Number.NaN,
    b0: 0,
    a1: 0,
    a2: 0,
    history: {
      leftInput1: 0,
      leftInput2: 0,
      leftOutput1: 0,
      leftOutput2: 0,
      rightInput1: 0,
      rightInput2: 0,
      rightOutput1: 0,
      rightOutput2: 0,
    },
    modEnvelopeState: createSFEnvelopeState(),
    volEnvelopeState: createSFEnvelopeState(),
  })),
  finished: false,
});
