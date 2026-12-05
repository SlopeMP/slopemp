import { clamp, finite, TAU } from "./audio-math";
import type { Envelope, EnvelopeNumericKey, SF2EnvelopeFieldKey } from "./instruments";
import { required } from "./model";
import {
  applySFModulators,
  defaultSFControllers,
  preparedSFEnvelopeValue,
  prepareSFEnvelope,
  SF2_DEFAULT_GENERATORS,
} from "./synth/soundfont";

const envelopeNumber = (envelope: Envelope, key: EnvelopeNumericKey, fallback: number): number =>
  typeof envelope[key] === "number" ? finite(envelope[key], fallback) : fallback;
// Compare the mutable source fields directly: cache hits create no signature objects.
const sfEnvelopeFields: readonly SF2EnvelopeFieldKey[] = [
  "delay",
  "attack",
  "hold",
  "decay",
  "sustain",
  "release",
  "keyToHold",
  "keyToDecay",
];
const sfModulatorFields = ["source", "destination", "amount", "amountSource", "transform"];
type PreparedStagedEnvelope = {
  key: number;
  nativeVolume: boolean;
  fields: Array<number | undefined>;
  modulators: number[];
  prepared: ReturnType<typeof prepareSFEnvelope>;
};
const stagedEnvelopes = new WeakMap<Envelope, PreparedStagedEnvelope>();
const stagedEnvelopeMatches = (envelope: Envelope, cached: PreparedStagedEnvelope): boolean => {
  for (let index = 0; index < sfEnvelopeFields.length; index++) {
    if (!Object.is(envelope[required(sfEnvelopeFields[index])], cached.fields[index])) {
      return false;
    }
  }
  const modulators = envelope.sf2Modulators;
  if ((modulators?.length ?? 0) * sfModulatorFields.length !== cached.modulators.length) {
    return false;
  }
  for (let index = 0; index < (modulators?.length ?? 0); index++) {
    const modulator = required(modulators?.[index]);
    const values = cached.modulators;
    const offset = index * 5;
    if (
      !Object.is(modulator.source, values[offset]) ||
      !Object.is(modulator.destination, values[offset + 1]) ||
      !Object.is(modulator.amount, values[offset + 2]) ||
      !Object.is(modulator.amountSource, values[offset + 3]) ||
      !Object.is(modulator.transform, values[offset + 4])
    ) {
      return false;
    }
  }
  return true;
};
const stagedProgress = (
  envelope: Envelope,
  time: number,
  releasedAt: number | undefined,
  key: number,
): number => {
  const nativeVolume = envelope.law === "SF2 volume";
  const nativeModulation = envelope.law === "SF2 modulation";
  if (nativeVolume || nativeModulation) {
    let cached = stagedEnvelopes.get(envelope);
    if (
      cached?.key !== key ||
      cached.nativeVolume !== nativeVolume ||
      !stagedEnvelopeMatches(envelope, cached)
    ) {
      const base = nativeVolume ? 33 : 25;
      const generators = new Map(SF2_DEFAULT_GENERATORS);
      generators.set(base, envelopeNumber(envelope, "delay", -32_768));
      generators.set(base + 1, envelope.attack);
      generators.set(base + 2, envelopeNumber(envelope, "hold", -32_768));
      generators.set(base + 3, envelope.decay);
      generators.set(base + 4, envelope.sustain);
      generators.set(base + 5, envelope.release);
      generators.set(base + 6, envelopeNumber(envelope, "keyToHold", 0));
      generators.set(base + 7, envelopeNumber(envelope, "keyToDecay", 0));
      const effective = applySFModulators(
        generators,
        envelope.sf2Modulators ?? [],
        defaultSFControllers(key),
      );
      cached = {
        key,
        nativeVolume,
        fields: sfEnvelopeFields.map((field): number | undefined => envelope[field]),
        modulators: (envelope.sf2Modulators ?? []).flatMap((modulator): number[] => [
          modulator.source,
          modulator.destination,
          modulator.amount,
          modulator.amountSource,
          modulator.transform,
        ]),
        prepared: prepareSFEnvelope(effective, key, nativeVolume),
      };
      stagedEnvelopes.set(envelope, cached);
    }
    const initial = clamp(envelopeNumber(envelope, "initialLevel", 0), 0, 1);
    const terminal = clamp(envelopeNumber(envelope, "terminalLevel", 0), 0, 1);
    const { prepared } = cached;
    const native = preparedSFEnvelopeValue(prepared, time, releasedAt);
    if (releasedAt === undefined || time < releasedAt) {
      return initial + (1 - initial) * native;
    }
    const progress = clamp((time - releasedAt) / Math.max(1e-9, prepared.release), 0, 1);
    let remaining = 1 - progress;
    if (nativeVolume) {
      remaining = progress >= 1 ? 0 : 10 ** (-5 * progress);
    }
    return native * (1 - initial) + initial * remaining + terminal * (1 - remaining);
  }
  const delay = Math.max(0, envelopeNumber(envelope, "delay", 0));
  const attack = Math.max(0, envelope.attack);
  const hold = Math.max(0, envelopeNumber(envelope, "hold", 0));
  const decay = Math.max(0, envelope.decay);
  const sustain = clamp(envelope.sustain, 0, 1);
  const initial = clamp(envelopeNumber(envelope, "initialLevel", 0), 0, 1);
  const terminal = clamp(envelopeNumber(envelope, "terminalLevel", 0), 0, 1);
  const levelAt = (at: number): number => {
    const elapsed = at - delay;
    if (elapsed < 0) {
      return initial;
    }
    if (elapsed < attack) {
      return initial + ((1 - initial) * elapsed) / Math.max(1e-9, attack);
    }
    if (elapsed < attack + hold) {
      return 1;
    }
    if (elapsed < attack + hold + decay) {
      return 1 - ((1 - sustain) * (elapsed - attack - hold)) / Math.max(1e-9, decay);
    }
    return sustain;
  };
  if (releasedAt === undefined || time < releasedAt) {
    return levelAt(time);
  }
  const progress = clamp((time - releasedAt) / Math.max(1e-9, envelope.release), 0, 1);
  return levelAt(releasedAt) * (1 - progress) + terminal * progress;
};
export const envelopeValue = (
  envelope: Envelope,
  seconds: number,
  beats = seconds,
  expression = 1,
  releasedAt?: number,
  midiKey = 60,
): number => {
  const a = finite(envelope.a, 1);
  const b = finite(envelope.b);
  const elapsed = Math.max(0, envelope.timeBasis === "beats" ? beats : seconds);
  if (envelope.type === "Note Size") {
    return finite(a + (b - a) * clamp(expression, 0, 1), a);
  }
  const speed = Math.max(0, envelope.speed);
  const periodic =
    envelope.type === "Sine" || envelope.type === "Triangle" || envelope.type === "Square";
  if (speed === Infinity) {
    if (elapsed === 0 || envelope.type === "None") {
      return a;
    }
    return periodic ? (a + b) / 2 : b;
  }
  const t = elapsed * speed;
  const phase = periodic ? (((t + (envelope.phase || 0) / 360) % 1) + 1) % 1 : 0;
  const curve = Math.max(0.01, envelopeNumber(envelope, "curve", 1));
  let position = 0;
  switch (envelope.type) {
    case "None": {
      break;
    }
    case "Punch": {
      position = 1 - Math.exp(-t * 15);
      break;
    }
    case "Twang": {
      position = 1 - 1 / (1 + t * 8 * curve);
      break;
    }
    case "Decay": {
      position = 1 - Math.exp(-t * 4 * curve);
      break;
    }
    case "Swell": {
      position = 1 - Math.exp(-(t ** (1 + curve)) * 3);
      break;
    }
    case "Flare": {
      const rise = clamp(curve / 5, 0.01, 0.99);
      position = t < rise ? t / rise : Math.exp((-(t - rise) * 4) / curve);
      break;
    }
    case "Sine": {
      position = (1 - Math.cos(phase * TAU)) / 2;
      break;
    }
    case "Triangle": {
      position = 1 - Math.abs(phase * 2 - 1);
      break;
    }
    case "Square": {
      position = phase < clamp(envelope.duty, 0.01, 0.99) ? 0 : 1;
      break;
    }
    case "Staged / SF2": {
      const releaseTime =
        releasedAt === undefined
          ? undefined
          : releasedAt * speed * (seconds > 0 ? elapsed / seconds : 1);
      position = stagedProgress(envelope, t, releaseTime, midiKey);
      break;
    }
    default: {
      break;
    }
  }
  return finite(a + (b - a) * clamp(position, 0, 1), a);
};
