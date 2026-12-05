import { envelopeValue } from "./audio-envelopes";
import { clamp, db, finite, TAU } from "./audio-math";
import type { Stereo } from "./audio-math";
import { getAudioSample, getSoundFont } from "./audio-resources";
import type { Envelope, Instrument } from "./instruments";
import { required } from "./model";
import type { Note } from "./model";
import { createFMVoice, sampleFM } from "./synth/fm";
import type { FMVoiceState } from "./synth/fm";
import { absoluteCentsToHz, sampleSFEnvelope } from "./synth/soundfont";
import { prepareSoundFontVoice } from "./synth/soundfont-voice";
import type { SFVoiceState } from "./synth/soundfont-voice";
import { waveSample } from "./synth/waves";

export const defaultNoteContour = { interval: 0, volume: 1 };
export type Voice = {
  id: string;
  instrumentId: string;
  live: boolean;
  activeFrame: number;
  midiKey: number;
  pitch: number;
  tuning: number;
  frequency: number;
  beatAge: number;
  evaluateParameter: ((target: string, base: number) => number) | null;
  sharedTime: number;
  sharedElapsedBeat: number;
  tempo: number;
  expression: number;
  contour: NoteContour;
  sharedBeat: number;
  phase: number;
  sfReverbL: number;
  sfReverbR: number;
  sfChorusL: number;
  sfChorusR: number;
  fmState: FMVoiceState;
  sourceOutput: Stereo;
  parameterInstrument: Instrument | null;
  parameterEnvelopes: Map<string, Envelope[]>;
  age: number;
  samplePosition: number;
  released: number | undefined;
  soundFont: SFVoiceState | undefined;
};
export type EnvelopeVoice = Pick<
  Voice,
  | "age"
  | "beatAge"
  | "expression"
  | "midiKey"
  | "released"
  | "sharedBeat"
  | "sharedElapsedBeat"
  | "sharedTime"
  | "tempo"
>;
export type VoiceSlot = { id: string; voice: Voice | undefined };
export const makeVoice = (id: string, instrumentId: string, live: boolean): Voice => {
  return {
    id,
    instrumentId,
    live,
    activeFrame: -1,
    midiKey: 60,
    pitch: 0,
    tuning: Number.NaN,
    frequency: 0,
    beatAge: 0,
    evaluateParameter: null,
    sharedTime: 0,
    sharedElapsedBeat: 0,
    tempo: 150,
    expression: 1,
    contour: { interval: 0, volume: 1 },
    sharedBeat: 0,
    phase: 0,
    sfReverbL: 0,
    sfReverbR: 0,
    sfChorusL: 0,
    sfChorusR: 0,
    fmState: createFMVoice(),
    sourceOutput: [0, 0],
    parameterInstrument: null,
    parameterEnvelopes: new Map(),
    age: 0,
    samplePosition: 0,
    released: undefined,
    soundFont: undefined,
  };
};
export const voiceEnvelopeValue = (
  envelope: Envelope,
  voice: EnvelopeVoice,
  beatAge: number,
  expression: number,
): number => {
  let seconds = voice.age;
  let beats = beatAge;
  if (envelope.type === "Sine" || envelope.type === "Triangle" || envelope.type === "Square") {
    if (envelope.clock === "song synchronized") {
      beats = voice.sharedBeat;
      seconds = (beats * 60) / voice.tempo;
    } else {
      seconds = voice.sharedTime;
      beats = voice.sharedElapsedBeat;
    }
  }
  return envelopeValue(envelope, seconds, beats, expression, voice.released, voice.midiKey);
};
export const prepareVoiceParameters = (instrument: Instrument, voice: Voice): void => {
  if (voice.parameterInstrument === instrument) {
    return;
  }
  voice.parameterInstrument = instrument;
  voice.evaluateParameter = null;
  // Replacing this map invalidates the FM control cache when the patch changes.
  voice.parameterEnvelopes = Map.groupBy(instrument.envelopes, (envelope) => envelope.target);
};
export const voiceParameter = (
  target: string,
  base: number,
  voice: Voice,
  beatAge: number,
  expression: number,
): number => {
  const envelopes = voice.parameterEnvelopes.get(target);
  if (!envelopes) {
    return finite(base, base);
  }
  let value = base;
  for (const envelope of envelopes) {
    if (envelope.enabled) {
      value *= voiceEnvelopeValue(envelope, voice, beatAge, expression);
    }
  }
  return finite(value, base);
};
const sampleVoice = (
  instrument: Instrument,
  voice: Voice,
  frequency: number,
  sampleRate: number,
): Stereo => {
  const sample = getAudioSample(instrument.resourceId);
  if (!sample) {
    return [0, 0];
  }
  const root = typeof instrument.rootKey === "number" ? instrument.rootKey : 60;
  const rate = ((sample.sampleRate / sampleRate) * frequency) / (440 * 2 ** ((root - 69) / 12));
  const start = typeof instrument.sampleStart === "number" ? instrument.sampleStart : 0;
  const loopStart = typeof instrument.loopStart === "number" ? instrument.loopStart : 0;
  const loopEnd = typeof instrument.loopEnd === "number" ? instrument.loopEnd : sample.left.length;
  const mode = instrument.loopMode ?? "Loop";
  const reverse = instrument.backwards === true;
  let position = voice.samplePosition + start;
  if (mode === "Loop" && position >= loopEnd) {
    position = loopStart + ((position - loopStart) % Math.max(1, loopEnd - loopStart));
  }
  if (mode === "Ping-Pong") {
    const span = Math.max(1, loopEnd - loopStart);
    const offset = Math.max(0, position - loopStart) % (span * 2);
    if (position >= loopStart) {
      position = loopStart + (offset < span ? offset : span * 2 - offset);
    }
  }
  if (mode === "Play Loop Once" && position >= loopEnd) {
    return [0, 0];
  }
  if (reverse) {
    position = sample.left.length - 1 - position;
  }
  voice.samplePosition += rate;
  if (position < 0 || position >= sample.left.length) {
    return [0, 0];
  }
  const index = Math.floor(position);
  const fraction = position - index;
  return [
    (sample.left[index] ?? 0) * (1 - fraction) + (sample.left[index + 1] ?? 0) * fraction,
    (sample.right[index] ?? 0) * (1 - fraction) + (sample.right[index + 1] ?? 0) * fraction,
  ];
};
const resolveSoundFontVoice = (
  instrument: Instrument,
  voice: Voice,
  frequency: number,
  block: number,
): SFVoiceState | undefined => {
  const font = getSoundFont(instrument.resourceId);
  if (!font || !Number.isFinite(frequency) || frequency <= 0) {
    return undefined;
  }
  let prepared = voice.soundFont;
  if (
    prepared?.font !== font ||
    prepared.bank !== instrument.bank ||
    prepared.program !== instrument.program
  ) {
    const preset = font.presets.find(
      (item) => item.bank === instrument.bank && item.program === instrument.program,
    );
    if (!preset) {
      return undefined;
    }
    prepared = prepareSoundFontVoice(
      font,
      preset,
      prepared?.originalKey ?? Math.round(69 + 12 * Math.log2(frequency / 440)),
    );
    voice.soundFont = prepared;
  }
  prepared.block = block;
  return prepared;
};
const soundFontSample = (
  instrument: Instrument,
  voice: Voice,
  frequency: number,
  sampleRate: number,
  block: number,
): Stereo => {
  // Resource and preset edits take effect between synchronous blocks.
  const output = voice.sourceOutput;
  output[0] = 0;
  output[1] = 0;
  if (
    !Number.isFinite(frequency) ||
    frequency <= 0 ||
    !Number.isFinite(sampleRate) ||
    sampleRate <= 0
  ) {
    if (voice.soundFont) {
      voice.soundFont.finished = true;
    }
    return output;
  }
  const cached = voice.soundFont;
  const prepared =
    block !== 0 && cached?.block === block
      ? cached
      : resolveSoundFontVoice(instrument, voice, frequency, block);
  if (!prepared || prepared.finished) {
    return output;
  }
  if (prepared.frequency !== frequency) {
    prepared.frequency = frequency;
    prepared.midi = 69 + 12 * Math.log2(frequency / 440);
  }
  const { midi, font } = prepared;
  let left = 0;
  let right = 0;
  let remaining = false;
  for (const zone of prepared.zones) {
    const loop = zone.mode === 1 || (zone.mode === 3 && voice.released === undefined);
    let p = zone.position;
    if (loop && p >= zone.loopEnd && zone.loopEnd > zone.loopStart) {
      p = zone.loopStart + ((p - zone.loopStart) % (zone.loopEnd - zone.loopStart));
    }
    // Native volume release has reached exact silence. Do not carry dead zones through long editor fades.
    if (
      p >= zone.end ||
      (voice.released !== undefined && voice.age - voice.released >= zone.volEnvelope.release)
    ) {
      continue;
    }
    const modEnv =
      zone.envPitch !== 0 || zone.envFilter !== 0
        ? sampleSFEnvelope(
            zone.modEnvelope,
            zone.modEnvelopeState,
            voice.age,
            voice.released,
            1 / sampleRate,
          )
        : 0;
    const volEnv = sampleSFEnvelope(
      zone.volEnvelope,
      zone.volEnvelopeState,
      voice.age,
      voice.released,
      1 / sampleRate,
    );
    const modLFO =
      (zone.modPitch !== 0 || zone.modFilter !== 0 || zone.modVolume !== 0) &&
      voice.age >= zone.modDelay
        ? Math.sin((voice.age - zone.modDelay) * zone.modRate)
        : 0;
    const vibLFO =
      zone.vibPitch !== 0 && voice.age >= zone.vibDelay
        ? Math.sin((voice.age - zone.vibDelay) * zone.vibRate)
        : 0;
    const cents =
      (zone.fixedKey >= 0 ? zone.fixedKey - zone.root : midi - zone.root) * zone.scale +
      zone.tuning +
      modLFO * zone.modPitch +
      vibLFO * zone.vibPitch +
      modEnv * zone.envPitch;
    if (zone.rateCents !== cents) {
      zone.rateCents = cents;
      zone.playbackRate = (zone.header.sampleRate / sampleRate) * 2 ** (cents / 1200);
    }
    const rate = zone.playbackRate;
    if (rate <= 0 || !Number.isFinite(rate)) {
      continue;
    }
    remaining = true;
    zone.position = p + rate;
    if (p < 0) {
      continue;
    }
    const sampleIndex = Math.floor(p);
    const fraction = p - sampleIndex;
    let neighborIndex = sampleIndex + 1;
    if (neighborIndex >= zone.end) {
      neighborIndex = loop && zone.loopEnd > zone.loopStart ? zone.loopStart : zone.end - 1;
    }
    const { samples } = font;
    let l = (samples[sampleIndex] ?? 0) * (1 - fraction) + (samples[neighborIndex] ?? 0) * fraction;
    let r = l;
    if (zone.linkedOffset !== 0) {
      const linkedIndex = sampleIndex + zone.linkedOffset;
      const linked =
        (samples[linkedIndex] ?? 0) * (1 - fraction) +
        (samples[neighborIndex + zone.linkedOffset] ?? 0) * fraction;
      if (zone.header.type === 4) {
        r = linked;
      } else {
        l = linked;
      }
    }
    const filterCents = zone.cutoff + modEnv * zone.envFilter + modLFO * zone.modFilter;
    if (filterCents !== zone.filterCents) {
      zone.filterCents = filterCents;
      const filterHz = clamp(absoluteCentsToHz(filterCents), 20, sampleRate * 0.45);
      const omega = (TAU * filterHz) / sampleRate;
      const cos = Math.cos(omega);
      const alpha = Math.sin(omega) / (2 * zone.q);
      const a0 = 1 + alpha;
      zone.b0 = (1 - cos) / 2 / a0;
      zone.a1 = (-2 * cos) / a0;
      zone.a2 = (1 - alpha) / a0;
    }
    const { history } = zone;
    const { leftInput1, leftInput2, leftOutput1, leftOutput2 } = history;
    const filteredL = finite(
      zone.b0 * (l + 2 * leftInput1 + leftInput2) - zone.a1 * leftOutput1 - zone.a2 * leftOutput2,
    );
    history.leftInput2 = leftInput1;
    history.leftInput1 = l;
    history.leftOutput2 = leftOutput1;
    history.leftOutput1 = filteredL;
    let filteredR = filteredL;
    if (!zone.mono) {
      const { rightInput1, rightInput2, rightOutput1, rightOutput2 } = history;
      filteredR = finite(
        zone.b0 * (r + 2 * rightInput1 + rightInput2) -
          zone.a1 * rightOutput1 -
          zone.a2 * rightOutput2,
      );
      history.rightInput2 = rightInput1;
      history.rightInput1 = r;
      history.rightOutput2 = rightOutput1;
      history.rightOutput1 = filteredR;
    }
    l = filteredL;
    r = filteredR;
    const lfoGain = modLFO === 0 || zone.modVolume === 0 ? 1 : db(modLFO * zone.modVolume);
    const gain = zone.gain * volEnv * lfoGain;
    left += l * gain * zone.panL;
    right += r * gain * zone.panR;
    if (instrument.presetEffects) {
      voice.sfReverbL += l * gain * zone.reverb;
      voice.sfReverbR += r * gain * zone.reverb;
      voice.sfChorusL += l * gain * zone.chorus;
      voice.sfChorusR += r * gain * zone.chorus;
    }
  }
  prepared.finished = !remaining;
  output[0] = finite(left);
  output[1] = finite(right);
  return output;
};
export const sourceSample = (
  instrument: Instrument,
  voice: Voice,
  frequency: number,
  sampleRate: number,
  renderBlock = 0,
): Stereo => {
  if (instrument.type === "SoundFont") {
    return soundFontSample(instrument, voice, frequency, sampleRate, renderBlock);
  }
  if (instrument.type === "chip wave" && instrument.resourceId) {
    return sampleVoice(instrument, voice, frequency, sampleRate);
  }
  if (instrument.type === "FM (n-op)") {
    voice.evaluateParameter ??= (target, base): number =>
      voiceParameter(target, base, voice, voice.beatAge, voice.expression);
    return sampleFM(
      instrument,
      voice.fmState,
      frequency,
      sampleRate,
      required(voice.evaluateParameter),
      voice.parameterEnvelopes,
      renderBlock,
      voice.sourceOutput,
    );
  }
  const { phase } = voice;
  const value = finite(
    waveSample("custom", phase, frequency, sampleRate, 0.5, instrument.customWave),
  );
  voice.phase = (phase + frequency / sampleRate) % 1;
  return [value, value];
};
export type NoteContour = { interval: number; volume: number };
export const readNoteContour = (note: Note, beat: number, contour: NoteContour): void => {
  const time = beat - note.start;
  let previous = note.pins[0] ?? { time: 0, interval: 0, volume: 3 };
  for (let index = 1; index < note.pins.length; index++) {
    const next = required(note.pins[index]);
    if (time < next.time) {
      const progress = (time - previous.time) / Math.max(1e-9, next.time - previous.time);
      contour.interval = previous.interval + (next.interval - previous.interval) * progress;
      contour.volume = (previous.volume + (next.volume - previous.volume) * progress) / 3;
      return;
    }
    previous = next;
  }
  contour.interval = previous.interval;
  contour.volume = previous.volume / 3;
};
