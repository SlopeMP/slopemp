// Built-in instrument presets. See ../license/README.md for attribution.
import { effectFilterPoints, setEffectFilterPoints } from "./filters";
import { createEffect, createEnvelope, createFMOperator, createInstrument } from "./instruments";
import type {
  Effect,
  Envelope,
  FMConnection,
  FMOperator,
  Instrument,
  ParameterValue,
} from "./instruments";

export type PresetEffect = {
  id?: string;
  type: string;
  enabled?: boolean;
  parameters?: Record<string, ParameterValue>;
};
export type PresetEnvelope = Partial<Omit<Envelope, "id">>;
export type PresetFMOperator = Partial<FMOperator>;
export type PresetDrum = { spectrum: number[]; envelope: PresetEnvelope };
export type PresetDefinition = Omit<
  Partial<Instrument>,
  "drums" | "effects" | "envelopes" | "operators"
> & {
  type: string;
  effects?: PresetEffect[];
  envelopes?: PresetEnvelope[];
  operators?: PresetFMOperator[];
  drums?: PresetDrum[];
};
// FM levels are voiced at middle C; tuning and envelopes use the editable FM controls.
export const PRESET_DEFINITIONS: Record<string, PresetDefinition> = {
  "square wave": {
    type: "chip wave",
    attack: 0,
    release: -0.020833333333333332,
    transition: "interrupt",
  },
  "triangle wave": {
    type: "chip wave",
    wave: "triangle",
    attack: 0,
    release: -0.020833333333333332,
    transition: "interrupt",
  },
  "square lead": {
    type: "chip wave",
    attack: 0,
    release: -0.0625,
    effects: [
      {
        type: "EQ",
        parameters: {
          bandCount: 1,
          filterType: "lowpass",
          frequency: 8000,
          gain: -9.02975487317929,
        },
      },
      {
        type: "Unison",
        parameters: {
          cents: 4.5,
          spread: 50,
        },
      },
    ],
  },
  "sawtooth lead 1": {
    type: "chip wave",
    wave: "sawtooth",
    attack: 0,
    release: -0.0625,
    effects: [
      {
        type: "EQ",
        parameters: {
          bandCount: 1,
          filterType: "lowpass",
          frequency: 4000,
          gain: -6.020599913279624,
        },
      },
      {
        type: "Unison",
        parameters: {
          cents: 1.7999999999999998,
          spread: 50,
        },
      },
    ],
  },
  "sawtooth lead 2": {
    type: "chip wave",
    wave: "sawtooth",
    attack: 0.0125,
    release: 1.5,
    effects: [
      {
        type: "EQ",
        parameters: {
          bandCount: 1,
          filterType: "lowpass",
          frequency: 6727.17,
          gain: 0,
        },
      },
      {
        type: "Vibrato",
        parameters: {
          rate: 6,
        },
      },
      {
        type: "Unison",
        parameters: {
          cents: 4.5,
          spread: 50,
        },
      },
    ],
  },
  "chip noise": {
    type: "basic noise",
    attack: 0,
    release: -0.0625,
    effects: [
      {
        type: "EQ",
        parameters: {
          bandCount: 1,
          filterType: "lowpass",
          frequency: 4000,
          gain: 0,
        },
      },
    ],
  },
  "FM twang": {
    type: "FM (n-op)",
    attack: 0,
    release: -0.0625,
    effects: [
      {
        type: "Gain",
        parameters: {
          gain: 0.195,
        },
      },
    ],
    envelopes: [
      {
        target: "operator:operator-2:amplitude",
        type: "Twang",
        speed: 0.281838,
      },
    ],
    operators: [
      {
        amplitude: 0.317839,
        carrier: true,
      },
      {
        amplitude: 1,
      },
      {},
      {},
    ],
    connections: [
      {
        from: "operator-2",
        to: "operator-1",
      },
      {
        from: "operator-3",
        to: "operator-1",
      },
      {
        from: "operator-4",
        to: "operator-1",
      },
    ],
    feedback: [
      {
        from: "operator-1",
        to: "operator-1",
      },
    ],
  },
  "FM bass": {
    type: "FM (n-op)",
    attack: 0,
    release: -0.0625,
    envelopes: [
      {
        target: "operator:operator-2:amplitude",
        type: "Twang",
        speed: 0.530884,
      },
      {
        target: "operator:operator-3:amplitude",
        type: "Twang",
        speed: 0.111671,
      },
      {
        target: "operator:operator-4:amplitude",
        type: "Twang",
        speed: 0.749894,
      },
    ],
    operators: [
      {
        ratio: 2,
        amplitude: 0.212693,
        carrier: true,
      },
      {
        amplitude: 0.466667,
      },
      {
        amplitude: 0.6,
      },
      {
        ratio: 20,
        amplitude: 0.2,
      },
    ],
    connections: [
      {
        from: "operator-2",
        to: "operator-1",
      },
      {
        from: "operator-3",
        to: "operator-1",
      },
      {
        from: "operator-4",
        to: "operator-3",
      },
    ],
    feedback: [
      {
        from: "operator-1",
        to: "operator-1",
      },
    ],
  },
  "FM flute": {
    type: "FM (n-op)",
    attack: 0.0263,
    release: -0.0625,
    envelopes: [
      {
        target: "operator:operator-2:amplitude",
        type: "Twang",
        speed: 0.595662,
      },
    ],
    operators: [
      {
        amplitude: 0.889949,
        carrier: true,
      },
      {
        amplitude: 0.4,
      },
      {},
      {},
    ],
    connections: [
      {
        from: "operator-2",
        to: "operator-1",
      },
      {
        from: "operator-3",
        to: "operator-1",
      },
      {
        from: "operator-4",
        to: "operator-1",
      },
    ],
    feedback: [
      {
        from: "operator-1",
        to: "operator-1",
      },
    ],
  },
  "FM organ": {
    type: "FM (n-op)",
    attack: 0.0263,
    release: -0.0625,
    effects: [
      {
        type: "Vibrato",
        parameters: {
          rate: 6,
          delay: 0.5,
        },
      },
      {
        type: "Gain",
        parameters: {
          gain: 0.163,
        },
      },
    ],
    operators: [
      {
        amplitude: 0.298432,
        carrier: true,
      },
      {
        ratio: 2,
        amplitude: 0.29826,
        fine: 4,
        carrier: true,
      },
      {
        amplitude: 0.733333,
      },
      {
        ratio: 2,
        amplitude: 0.733333,
        fine: 4,
      },
    ],
    connections: [
      {
        from: "operator-3",
        to: "operator-1",
      },
      {
        from: "operator-4",
        to: "operator-2",
      },
    ],
    feedback: [
      {
        from: "operator-1",
        to: "operator-1",
      },
      {
        from: "operator-2",
        to: "operator-2",
      },
    ],
  },
  "supersaw lead": {
    type: "supersaw",
    attack: 0,
    release: -0.125,
    effects: [
      {
        type: "EQ",
        parameters: {
          bandCount: 1,
          filterType: "lowpass",
          frequency: 6727.17,
          gain: 6.020599913279624,
        },
      },
      {
        type: "Reverb",
      },
    ],
    dynamism: 1,
    spread: 0.58,
  },
  "grand piano": {
    type: "picked string",
    attack: 0,
    release: 1,
    sustain: 0.86,
    effects: [
      {
        type: "EQ",
        parameters: {
          bandCount: 5,
          filterType: "highpass",
          frequency: 148.65,
          gain: -3.010383255120277,
          band1Type: "peaking",
          band1Frequency: 1681.79,
          band1Gain: 12.041199826559248,
          band2Type: "lowpass",
          band2Frequency: 8000,
          band2Gain: -15.050354786458913,
          band3Type: "peaking",
          band3Frequency: 3363.59,
          band3Gain: 12.041199826559248,
          band4Type: "peaking",
          band4Frequency: 2378.41,
          band4Gain: -12.041199826559248,
        },
      },
      {
        id: "effect-2",
        type: "Low Pass",
        parameters: {
          frequency: 4756.83,
          resonance: Math.SQRT1_2,
        },
      },
      {
        id: "effect-3",
        type: "High Pass",
        parameters: {
          frequency: 125,
          resonance: Math.SQRT1_2,
        },
      },
      {
        type: "Reverb",
      },
      {
        type: "Unison",
        parameters: {
          cents: 1,
          spread: 50,
        },
      },
    ],
    envelopes: [
      {
        target: "effect:effect-2:frequency",
        type: "Note Size",
        a: 0,
        b: 1,
      },
      {
        target: "effect:effect-3:frequency",
        type: "Twang",
        speed: 4,
      },
      {
        target: "effect:effect-3:frequency",
        type: "Twang",
        speed: 4,
      },
    ],
    harmonics: [
      1, 1, 0.86, 0.86, 0.86, 0.71, 0.71, 0.71, 0, 0.71, 0.71, 0.71, 0.71, 0.57, 0.57, 0.71, 0.57,
      0.14, 0.57, 0.57, 0.57, 0.57, 0.57, 0.57, 0.57, 0.57, 0.29, 0.57,
    ],
  },
  "bright piano": {
    type: "picked string",
    attack: 0,
    release: 0.5,
    sustain: 0.86,
    effects: [
      {
        type: "EQ",
        parameters: {
          bandCount: 3,
          filterType: "lowpass",
          frequency: 1681.79,
          gain: -3.010383255120277,
          band1Type: "highpass",
          band1Frequency: 148.65,
          band1Gain: -6.020599913279624,
          band2Type: "peaking",
          band2Frequency: 3363.59,
          band2Gain: 3.0102166581593477,
        },
      },
      {
        type: "Reverb",
      },
      {
        type: "Unison",
        parameters: {
          cents: 1,
          spread: 50,
        },
      },
    ],
    harmonics: [
      1, 1, 0.86, 0.86, 0.71, 0.71, 0, 0.71, 0.71, 0.71, 0.71, 0.71, 0.71, 0.14, 0.57, 0.57, 0.57,
      0.57, 0.57, 0.57, 0.29, 0.57, 0.57, 0.57, 0.57, 0.57, 0.57, 0.57,
    ],
  },
  "electric grand": {
    type: "chip wave",
    wave: "1/8 pulse",
    attack: 0,
    release: 1,
    effects: [
      {
        id: "effect-1",
        type: "Low Pass",
        parameters: {
          frequency: 2378.41,
          resonance: Math.SQRT1_2,
        },
      },
      {
        type: "Unison",
        parameters: {
          cents: 1.7999999999999998,
          spread: 50,
        },
      },
    ],
    envelopes: [
      {
        target: "effect:effect-1:frequency",
        type: "Twang",
        speed: 0.25,
      },
    ],
  },
  "honky-tonk piano": {
    type: "picked string",
    attack: 0,
    release: 1,
    sustain: 0.71,
    effects: [
      {
        type: "EQ",
        parameters: {
          bandCount: 1,
          filterType: "lowpass",
          frequency: 5656.85,
          gain: -9.02975487317929,
        },
      },
      {
        type: "Reverb",
      },
      {
        type: "Unison",
        parameters: {
          cents: 9,
          spread: 50,
        },
      },
    ],
    harmonics: [
      1, 1, 0.86, 0.71, 0.86, 0.71, 0.43, 0.71, 0.43, 0.43, 0.57, 0.57, 0.57, 0.29, 0.57, 0.57,
      0.57, 0.57, 0.57, 0.57, 0.43, 0.57, 0.57, 0.57, 0.43, 0.43, 0.43, 0.43,
    ],
  },
  "electric piano 1": {
    type: "harmonics",
    attack: 0,
    release: -0.0625,
    effects: [
      {
        id: "effect-1",
        type: "Low Pass",
        parameters: {
          frequency: 3363.59,
          resonance: Math.SQRT1_2,
        },
      },
    ],
    envelopes: [
      {
        target: "effect:effect-1:frequency",
        type: "Twang",
      },
    ],
    harmonics: [
      0.86, 1, 1, 0.71, 0.71, 0.57, 0.57, 0.43, 0.43, 0.43, 0.29, 0.29, 0.29, 0.14, 0.14, 0.14, 0,
      0, 0, 0, 0, 0.57, 0, 0, 0, 0, 0, 0,
    ],
  },
  "electric piano 2": {
    type: "FM (n-op)",
    attack: 0,
    release: 1,
    effects: [
      {
        id: "effect-1",
        type: "Low Pass",
        parameters: {
          frequency: 13_454.34,
          resonance: Math.SQRT1_2,
        },
      },
      {
        type: "Gain",
        parameters: {
          gain: -0.249,
        },
      },
    ],
    envelopes: [
      {
        target: "effect:effect-1:frequency",
        type: "Twang",
        speed: 0.25,
      },
      {
        target: "operator:operator-4:amplitude",
        type: "Twang",
        speed: 0.148916,
      },
    ],
    operators: [
      {
        amplitude: 0.298474,
        carrier: true,
      },
      {
        amplitude: 0.073994,
        fine: 4,
        carrier: true,
      },
      {
        amplitude: 0.6,
      },
      {
        ratio: 16,
        amplitude: 0.4,
        fine: 4,
      },
    ],
    connections: [
      {
        from: "operator-3",
        to: "operator-1",
      },
      {
        from: "operator-4",
        to: "operator-2",
      },
    ],
    feedback: [
      {
        from: "operator-1",
        to: "operator-1",
      },
      {
        from: "operator-2",
        to: "operator-2",
      },
    ],
  },
  harpsichord: {
    type: "picked string",
    attack: 0,
    release: 0.5,
    sustain: 0.79,
    effects: [
      {
        type: "EQ",
        parameters: {
          bandCount: 2,
          filterType: "highpass",
          frequency: 250,
          gain: -9.02975487317929,
          band1Type: "peaking",
          band1Frequency: 11_313.71,
          band1Gain: 9.03081657143897,
        },
      },
      {
        type: "Reverb",
      },
    ],
    harmonics: [
      1, 1, 1, 0.86, 0.57, 0.86, 0.86, 0.86, 0.86, 0.57, 0.57, 0.71, 0.71, 0.86, 0.86, 0.71, 0.71,
      0.86, 0.86, 0.71, 0.71, 0.71, 0.71, 0.71, 0.71, 0.71, 0.71, 0.71,
    ],
  },
  clavinet: {
    type: "FM (n-op)",
    attack: 0,
    release: -0.0625,
    effects: [
      {
        id: "effect-1",
        type: "Low Pass",
        parameters: {
          frequency: 19_027.31,
          resonance: Math.SQRT1_2,
        },
      },
      {
        type: "Gain",
        parameters: {
          gain: 0.229,
        },
      },
    ],
    envelopes: [
      {
        target: "effect:effect-1:frequency",
        type: "Twang",
      },
      {
        target: "feedbackVolume",
        type: "Twang",
      },
    ],
    operators: [
      {
        ratio: 3,
        amplitude: 0.55743,
        carrier: true,
      },
      {
        offset: 1.5,
        amplitude: 0.4,
        invert: true,
      },
      {
        ratio: 8,
        amplitude: 0.266667,
      },
      {},
    ],
    connections: [
      {
        from: "operator-2",
        to: "operator-1",
      },
      {
        from: "operator-3",
        to: "operator-1",
      },
      {
        from: "operator-4",
        to: "operator-1",
      },
    ],
    feedback: [
      {
        from: "operator-3",
        to: "operator-3",
      },
    ],
    feedbackVolume: 0.4,
  },
  dulcimer: {
    type: "picked string",
    attack: 0,
    release: 1,
    sustain: 0.79,
    effects: [
      {
        type: "EQ",
        parameters: {
          bandCount: 1,
          filterType: "lowpass",
          frequency: 8000,
          gain: -9.02975487317929,
        },
      },
      {
        type: "Reverb",
      },
      {
        type: "Unison",
        parameters: {
          cents: 1,
          spread: 50,
        },
      },
    ],
    harmonics: [
      1, 1, 1, 0.86, 1, 0.86, 0.57, 1, 1, 0.86, 1, 0.86, 1, 0.86, 1, 0.71, 0.57, 0.71, 0.71, 1,
      0.86, 0.71, 0.86, 0.86, 1, 0.86, 0.86, 0.86,
    ],
  },
  celesta: {
    type: "FM (n-op)",
    attack: 0,
    release: 1,
    chords: "strum",
    effects: [
      {
        id: "effect-1",
        type: "Low Pass",
        parameters: {
          frequency: 5656.8542494923795,
          resonance: Math.SQRT2,
        },
      },
      {
        type: "Reverb",
      },
      {
        type: "Gain",
        parameters: {
          gain: 1.428,
        },
      },
    ],
    envelopes: [
      {
        target: "effect:effect-1:frequency",
        type: "Twang",
      },
      {
        target: "operator:operator-3:amplitude",
        type: "Twang",
        speed: 2.999577,
      },
      {
        target: "operator:operator-4:amplitude",
        type: "Twang",
        speed: 0.891251,
      },
    ],
    operators: [
      {
        offset: 1.5,
        amplitude: 0.45577,
        invert: true,
        carrier: true,
      },
      {
        ratio: 8,
        amplitude: 0.139384,
        fine: 4,
        carrier: true,
      },
      {
        ratio: 20,
        amplitude: 0.2,
        fine: 4,
      },
      {
        ratio: 3,
        amplitude: 0.066667,
        fine: 4,
      },
    ],
    connections: [
      {
        from: "operator-3",
        to: "operator-1",
      },
      {
        from: "operator-4",
        to: "operator-1",
      },
      {
        from: "operator-3",
        to: "operator-2",
      },
      {
        from: "operator-4",
        to: "operator-2",
      },
    ],
    feedback: [
      {
        from: "operator-1",
        to: "operator-1",
      },
      {
        from: "operator-2",
        to: "operator-2",
      },
    ],
  },
  glockenspiel: {
    type: "FM (n-op)",
    attack: 0,
    release: 1,
    chords: "strum",
    effects: [
      {
        id: "effect-1",
        type: "Low Pass",
        parameters: {
          frequency: 5656.8542494923795,
          resonance: Math.SQRT2,
        },
      },
      {
        type: "Reverb",
      },
      {
        type: "Gain",
        parameters: {
          gain: 2.186,
        },
      },
    ],
    envelopes: [
      {
        target: "effect:effect-1:frequency",
        type: "Twang",
      },
      {
        target: "operator:operator-4:amplitude",
        type: "Twang",
        speed: 3.365581,
      },
      {
        target: "feedbackVolume",
        type: "Decay",
        speed: 2.5,
      },
    ],
    operators: [
      {
        amplitude: 0.178311,
        carrier: true,
      },
      {
        ratio: 5,
        amplitude: 0.446968,
        fine: 4,
        carrier: true,
      },
      {
        ratio: 8,
        amplitude: 0.178499,
        fine: -7.3,
        carrier: true,
      },
      {
        ratio: 20,
        amplitude: 0.133333,
        fine: -7.3,
      },
    ],
    connections: [
      {
        from: "operator-4",
        to: "operator-1",
      },
      {
        from: "operator-4",
        to: "operator-2",
      },
      {
        from: "operator-4",
        to: "operator-3",
      },
    ],
    feedback: [
      {
        from: "operator-1",
        to: "operator-1",
      },
      {
        from: "operator-2",
        to: "operator-2",
      },
      {
        from: "operator-3",
        to: "operator-3",
      },
    ],
    feedbackVolume: 0.13333333333333333,
  },
  "music box 1": {
    type: "picked string",
    attack: 0,
    release: 1,
    sustain: 0.64,
    effects: [
      {
        type: "EQ",
        parameters: {
          bandCount: 1,
          filterType: "lowpass",
          frequency: 4756.83,
          gain: -6.020599913279624,
        },
      },
      {
        type: "Reverb",
      },
    ],
    harmonics: [
      1, 0, 0, 1, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0.86, 0, 0, 0, 0, 0, 0, 0.71, 0,
    ],
  },
  "music box 2": {
    type: "picked string",
    attack: 0,
    release: 1,
    sustain: 0.29,
    effects: [
      {
        type: "EQ",
        parameters: {
          bandCount: 1,
          filterType: "lowpass",
          frequency: 2828.43,
          gain: -3.010383255120277,
        },
      },
      {
        type: "Reverb",
      },
    ],
    harmonics: [
      1, 0.57, 0.57, 0, 0, 0, 0, 0, 0, 0.57, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0.43, 0, 0, 0, 0, 0, 0, 0,
      0,
    ],
  },
  vibraphone: {
    type: "FM (n-op)",
    attack: 0,
    release: 1,
    effects: [
      {
        id: "effect-1",
        type: "Low Pass",
        parameters: {
          frequency: 2828.42712474619,
          resonance: Math.SQRT2,
        },
      },
      {
        type: "Reverb",
      },
      {
        type: "Gain",
        parameters: {
          gain: 3.1,
        },
      },
    ],
    envelopes: [
      {
        target: "effect:effect-1:frequency",
        type: "Twang",
      },
      {
        target: "feedbackVolume",
        type: "Twang",
        speed: 4,
      },
    ],
    operators: [
      {
        amplitude: 0.298629,
        carrier: true,
      },
      {
        offset: 1.5,
        amplitude: 0.298456,
        fine: 4,
        invert: true,
        carrier: true,
      },
      {
        ratio: 9,
        amplitude: 0.051787,
        fine: -7.3,
        carrier: true,
      },
      {
        ratio: 4,
        amplitude: 0.298236,
        fine: 9.1,
        carrier: true,
      },
    ],
    connections: [],
    feedback: [
      {
        from: "operator-1",
        to: "operator-2",
      },
      {
        from: "operator-2",
        to: "operator-3",
      },
      {
        from: "operator-3",
        to: "operator-4",
      },
    ],
    feedbackVolume: 0.2,
  },
  marimba: {
    type: "FM (n-op)",
    attack: 0,
    release: 1,
    chords: "strum",
    effects: [
      {
        id: "effect-1",
        type: "Low Pass",
        parameters: {
          frequency: 2000,
          resonance: 2.121320343559643,
        },
      },
      {
        type: "Reverb",
      },
      {
        type: "Gain",
        parameters: {
          gain: 9.744,
        },
      },
    ],
    envelopes: [
      {
        target: "effect:effect-1:frequency",
        type: "Decay",
        speed: 2.5,
      },
      {
        target: "operator:operator-3:amplitude",
        type: "Twang",
        speed: 2.382649,
      },
    ],
    operators: [
      {
        amplitude: 0.317392,
        carrier: true,
      },
      {
        ratio: 4,
        amplitude: 0.120455,
        fine: 4,
        carrier: true,
      },
      {
        ratio: 13,
        amplitude: 0.4,
        fine: 4,
      },
      {
        fine: 4,
      },
    ],
    connections: [
      {
        from: "operator-3",
        to: "operator-2",
      },
      {
        from: "operator-4",
        to: "operator-2",
      },
    ],
    feedback: [
      {
        from: "operator-1",
        to: "operator-1",
      },
    ],
  },
  kalimba: {
    type: "FM (n-op)",
    attack: 0,
    release: 1,
    chords: "strum",
    effects: [
      {
        id: "effect-1",
        type: "Low Pass",
        parameters: {
          frequency: 2828.42712474619,
          resonance: Math.SQRT2,
        },
      },
      {
        type: "Reverb",
      },
      {
        type: "Gain",
        parameters: {
          gain: 10.233,
        },
      },
    ],
    envelopes: [
      {
        target: "effect:effect-1:frequency",
        type: "Decay",
        speed: 2.5,
      },
      {
        target: "operator:operator-2:amplitude",
        type: "Twang",
        speed: 0.749894,
      },
      {
        target: "operator:operator-3:amplitude",
        type: "Twang",
        speed: 2.999577,
      },
    ],
    operators: [
      {
        amplitude: 0.410756,
        carrier: true,
      },
      {
        ratio: 5,
        amplitude: 0.2,
      },
      {
        ratio: 20,
        amplitude: 0.2,
      },
      {},
    ],
    connections: [
      {
        from: "operator-2",
        to: "operator-1",
      },
      {
        from: "operator-3",
        to: "operator-1",
      },
      {
        from: "operator-4",
        to: "operator-1",
      },
    ],
    feedback: [
      {
        from: "operator-1",
        to: "operator-1",
      },
    ],
  },
  xylophone: {
    type: "FM (n-op)",
    attack: 0,
    release: -0.0625,
    chords: "strum",
    effects: [
      {
        id: "effect-1",
        type: "Low Pass",
        parameters: {
          frequency: 2000,
          resonance: Math.SQRT2,
        },
      },
      {
        type: "Reverb",
      },
      {
        type: "Gain",
        parameters: {
          gain: 9.073,
        },
      },
    ],
    envelopes: [
      {
        target: "effect:effect-1:frequency",
        type: "Twang",
        speed: 4,
      },
      {
        target: "operator:operator-4:amplitude",
        type: "Twang",
        speed: 2.382649,
      },
    ],
    operators: [
      {
        amplitude: 0.253815,
        carrier: true,
      },
      {
        ratio: 6,
        amplitude: 0.253669,
        fine: 4,
        carrier: true,
      },
      {
        ratio: 11,
        amplitude: 0.254083,
        fine: -7.3,
        carrier: true,
      },
      {
        ratio: 20,
        amplitude: 0.4,
        fine: -7.3,
      },
    ],
    connections: [
      {
        from: "operator-4",
        to: "operator-1",
      },
      {
        from: "operator-4",
        to: "operator-2",
      },
      {
        from: "operator-4",
        to: "operator-3",
      },
    ],
    feedback: [
      {
        from: "operator-1",
        to: "operator-1",
      },
      {
        from: "operator-2",
        to: "operator-2",
      },
      {
        from: "operator-3",
        to: "operator-3",
      },
    ],
  },
  "tubular bell": {
    type: "picked string",
    attack: 0,
    release: 2,
    sustain: 0.86,
    effects: [
      {
        type: "EQ",
        parameters: {
          bandCount: 2,
          filterType: "lowpass",
          frequency: 4000,
          gain: -6.020599913279624,
          band1Type: "highpass",
          band1Frequency: 105.11,
          band1Gain: -9.02975487317929,
        },
      },
      {
        type: "Reverb",
      },
      {
        type: "Unison",
        parameters: {
          cents: 1.7999999999999998,
          spread: 50,
        },
      },
    ],
    harmonics: [
      0.43, 0.71, 0, 1, 0, 1, 0, 0.86, 0, 0, 0.86, 0, 0.14, 0.71, 0.14, 0.14, 0.57, 0.14, 0.14,
      0.43, 0.14, 0.14, 0.43, 0.14, 0.14, 0.43, 0.14, 0.14,
    ],
  },
  "bell synth": {
    type: "FM (n-op)",
    attack: 0,
    release: 1,
    chords: "strum",
    effects: [
      {
        id: "effect-1",
        type: "Low Pass",
        parameters: {
          frequency: 2000,
          resonance: 2.121320343559643,
        },
      },
      {
        type: "Reverb",
      },
      {
        type: "Gain",
        parameters: {
          gain: 6.977,
        },
      },
    ],
    envelopes: [
      {
        target: "effect:effect-1:frequency",
        type: "Twang",
        speed: 0.25,
      },
      {
        target: "operator:operator-2:amplitude",
        type: "Twang",
        speed: 0.148916,
      },
      {
        target: "operator:operator-3:amplitude",
        type: "Twang",
        speed: 3.565004,
      },
    ],
    operators: [
      {
        ratio: 2,
        offset: -1.3,
        amplitude: 0.303789,
        invert: true,
        carrier: true,
      },
      {
        ratio: 7,
        amplitude: 0.4,
      },
      {
        ratio: 20,
        amplitude: 0.066667,
      },
      {},
    ],
    connections: [
      {
        from: "operator-2",
        to: "operator-1",
      },
      {
        from: "operator-3",
        to: "operator-1",
      },
      {
        from: "operator-4",
        to: "operator-1",
      },
    ],
    feedback: [
      {
        from: "operator-1",
        to: "operator-1",
      },
    ],
  },
  "rain drop": {
    type: "FM (n-op)",
    attack: 0,
    release: 1,
    chords: "strum",
    effects: [
      {
        id: "effect-1",
        type: "Low Pass",
        parameters: {
          frequency: 4000,
          resonance: Math.SQRT2,
        },
      },
      {
        type: "Reverb",
      },
      {
        type: "Gain",
        parameters: {
          gain: 7.112,
        },
      },
    ],
    envelopes: [
      {
        target: "effect:effect-1:frequency",
        type: "Twang",
        speed: 4,
      },
      {
        target: "operator:operator-3:amplitude",
        type: "Twang",
        speed: 2.999577,
      },
      {
        target: "operator:operator-4:amplitude",
        type: "Sine",
        speed: 4,
        a: 0,
        b: 1,
      },
    ],
    operators: [
      {
        amplitude: 0.423416,
        carrier: true,
      },
      {
        ratio: 6,
        amplitude: 0.05656,
        fine: 4,
        carrier: true,
      },
      {
        ratio: 20,
        amplitude: 0.2,
        fine: 4,
      },
      {
        amplitude: 0.4,
        fine: 4,
      },
    ],
    connections: [
      {
        from: "operator-3",
        to: "operator-1",
      },
      {
        from: "operator-4",
        to: "operator-1",
      },
      {
        from: "operator-3",
        to: "operator-2",
      },
      {
        from: "operator-4",
        to: "operator-2",
      },
    ],
    feedback: [
      {
        from: "operator-1",
        to: "operator-1",
      },
      {
        from: "operator-2",
        to: "operator-2",
      },
    ],
  },
  crystal: {
    type: "FM (n-op)",
    attack: 0,
    release: 1,
    effects: [
      {
        id: "effect-1",
        type: "Low Pass",
        parameters: {
          frequency: 2828.42712474619,
          resonance: Math.SQRT2,
        },
      },
      {
        type: "Reverb",
      },
      {
        type: "Vibrato",
        parameters: {
          rate: 6,
          delay: 0.5,
        },
      },
      {
        type: "Gain",
        parameters: {
          gain: 4.403,
        },
      },
    ],
    envelopes: [
      {
        target: "effect:effect-1:frequency",
        type: "Twang",
      },
      {
        target: "feedbackVolume",
        type: "Twang",
        speed: 4,
      },
    ],
    operators: [
      {
        amplitude: 0.350036,
        carrier: true,
      },
      {
        ratio: 3,
        amplitude: 0.173092,
        fine: 4,
        carrier: true,
      },
      {
        ratio: 6,
        amplitude: 0.071697,
        fine: -7.3,
        carrier: true,
      },
      {
        ratio: 13,
        amplitude: 0.071527,
        fine: 9.1,
        carrier: true,
      },
    ],
    connections: [],
    feedback: [
      {
        from: "operator-1",
        to: "operator-1",
      },
      {
        from: "operator-2",
        to: "operator-2",
      },
      {
        from: "operator-3",
        to: "operator-3",
      },
      {
        from: "operator-4",
        to: "operator-4",
      },
    ],
    feedbackVolume: 0.26666666666666666,
  },
  "tinkle bell": {
    type: "FM (n-op)",
    attack: 0,
    release: -0.0625,
    chords: "strum",
    effects: [
      {
        id: "effect-1",
        type: "Low Pass",
        parameters: {
          frequency: 2828.42712474619,
          resonance: Math.SQRT2,
        },
      },
      {
        type: "Reverb",
      },
      {
        type: "Gain",
        parameters: {
          gain: 7.271,
        },
      },
    ],
    envelopes: [
      {
        target: "effect:effect-1:frequency",
        type: "Twang",
      },
      {
        target: "feedbackVolume",
        type: "Twang",
        speed: 0.25,
      },
    ],
    operators: [
      {
        ratio: 2,
        offset: -1.3,
        amplitude: 0.162342,
        invert: true,
        carrier: true,
      },
      {
        ratio: 5,
        amplitude: 0.162248,
        fine: 4,
        carrier: true,
      },
      {
        ratio: 7,
        amplitude: 0.162513,
        fine: -7.3,
        carrier: true,
      },
      {
        ratio: 16,
        amplitude: 0.162129,
        fine: 9.1,
        carrier: true,
      },
    ],
    connections: [],
    feedback: [
      {
        from: "operator-1",
        to: "operator-2",
      },
      {
        from: "operator-2",
        to: "operator-3",
      },
      {
        from: "operator-3",
        to: "operator-4",
      },
    ],
    feedbackVolume: 0.3333333333333333,
  },
  agogo: {
    type: "FM (n-op)",
    attack: 0,
    release: 1,
    chords: "strum",
    effects: [
      {
        id: "effect-1",
        type: "Low Pass",
        parameters: {
          frequency: 4000,
          resonance: Math.SQRT2,
        },
      },
      {
        type: "Reverb",
      },
      {
        type: "Gain",
        parameters: {
          gain: 7.534,
        },
      },
    ],
    envelopes: [
      {
        target: "effect:effect-1:frequency",
        type: "Decay",
        speed: 2.5,
      },
      {
        target: "feedbackVolume",
        type: "Decay",
        speed: 2.5,
      },
    ],
    operators: [
      {
        ratio: 2,
        amplitude: 0.133928,
        carrier: true,
      },
      {
        ratio: 5,
        amplitude: 0.063559,
        fine: 4,
        carrier: true,
      },
      {
        ratio: 8,
        amplitude: 0.134069,
        fine: -7.3,
        carrier: true,
      },
      {
        ratio: 13,
        amplitude: 0.207559,
        fine: 9.1,
        carrier: true,
      },
    ],
    connections: [],
    feedback: [
      {
        from: "operator-1",
        to: "operator-4",
      },
    ],
    feedbackVolume: 1,
  },
  "nylon guitar": {
    type: "FM (n-op)",
    attack: 0,
    release: 1,
    chords: "strum",
    effects: [
      {
        id: "effect-1",
        type: "Low Pass",
        parameters: {
          frequency: 5656.8542494923795,
          resonance: Math.SQRT2,
        },
      },
      {
        type: "Reverb",
      },
      {
        type: "Gain",
        parameters: {
          gain: 6.436,
        },
      },
    ],
    envelopes: [
      {
        target: "effect:effect-1:frequency",
        type: "Twang",
        speed: 4,
      },
      {
        target: "feedbackVolume",
        type: "Twang",
        speed: 4,
      },
    ],
    operators: [
      {
        amplitude: 0.525484,
        carrier: true,
      },
      {
        amplitude: 0.4,
      },
      {
        ratio: 5,
        amplitude: 0.133333,
      },
      {
        ratio: 7,
        amplitude: 0.266667,
      },
    ],
    connections: [
      {
        from: "operator-2",
        to: "operator-1",
      },
      {
        from: "operator-3",
        to: "operator-2",
      },
      {
        from: "operator-4",
        to: "operator-3",
      },
    ],
    feedback: [
      {
        from: "operator-3",
        to: "operator-3",
      },
    ],
    feedbackVolume: 0.4,
  },
  "steel guitar": {
    type: "picked string",
    attack: 0,
    release: 1,
    sustain: 0.71,
    effects: [
      {
        type: "Reverb",
      },
    ],
    harmonics: [
      1, 1, 0.86, 0.71, 0.71, 0.71, 0.86, 0.86, 0.71, 0.57, 0.43, 0.43, 0.43, 0.57, 0.57, 0.57,
      0.57, 0.57, 0.43, 0.43, 0.43, 0.43, 0.43, 0.43, 0.43, 0.43, 0.43, 0.43,
    ],
  },
  "jazz guitar": {
    type: "harmonics",
    attack: 0,
    release: -0.0625,
    chords: "strum",
    effects: [
      {
        id: "effect-1",
        type: "Low Pass",
        parameters: {
          frequency: 2000,
          resonance: Math.SQRT2,
        },
      },
      {
        type: "Reverb",
      },
    ],
    envelopes: [
      {
        target: "effect:effect-1:frequency",
        type: "Twang",
      },
    ],
    harmonics: [
      1, 1, 0.86, 0.71, 0.57, 0.71, 0.71, 0.43, 0.57, 0.71, 0.57, 0.43, 0.29, 0.29, 0.29, 0.29,
      0.29, 0.29, 0.29, 0.29, 0.14, 0.14, 0.14, 0.14, 0.14, 0.14, 0.14, 0,
    ],
  },
  "clean guitar": {
    type: "harmonics",
    attack: 0,
    release: -0.0625,
    chords: "strum",
    effects: [
      {
        id: "effect-1",
        type: "Low Pass",
        parameters: {
          frequency: 2828.42712474619,
          resonance: Math.SQRT2,
        },
      },
      {
        type: "Reverb",
      },
    ],
    envelopes: [
      {
        target: "effect:effect-1:frequency",
        type: "Twang",
      },
    ],
    harmonics: [
      0.86, 1, 1, 1, 0.86, 0.57, 0.86, 1, 1, 1, 0.71, 0.57, 0.43, 0.71, 0.86, 0.71, 0.57, 0.57,
      0.71, 0.71, 0.71, 0.71, 0.57, 0.57, 0.57, 0.57, 0.57, 0.43,
    ],
  },
  "muted guitar": {
    type: "FM (n-op)",
    attack: 0,
    release: -0.0625,
    chords: "strum",
    effects: [
      {
        id: "effect-1",
        type: "Low Pass",
        parameters: {
          frequency: 2000,
          resonance: Math.SQRT2,
        },
      },
      {
        type: "Reverb",
      },
      {
        type: "Gain",
        parameters: {
          gain: 9.271,
        },
      },
    ],
    envelopes: [
      {
        target: "effect:effect-1:frequency",
        type: "Twang",
        speed: 4,
      },
      {
        target: "operator:operator-2:amplitude",
        type: "Twang",
        speed: 0.176986,
      },
      {
        target: "operator:operator-3:amplitude",
        type: "Twang",
        speed: 0.707946,
      },
      {
        target: "operator:operator-4:amplitude",
        type: "Twang",
        speed: 2.831783,
      },
      {
        target: "feedbackVolume",
        type: "Twang",
      },
    ],
    operators: [
      {
        amplitude: 0.342737,
        carrier: true,
      },
      {
        amplitude: 0.266667,
      },
      {
        ratio: 4,
        amplitude: 0.266667,
      },
      {
        ratio: 16,
        amplitude: 0.266667,
      },
    ],
    connections: [
      {
        from: "operator-2",
        to: "operator-1",
      },
      {
        from: "operator-3",
        to: "operator-1",
      },
      {
        from: "operator-4",
        to: "operator-3",
      },
    ],
    feedback: [
      {
        from: "operator-1",
        to: "operator-1",
      },
    ],
    feedbackVolume: 0.4666666666666667,
  },
  "acoustic bass": {
    type: "harmonics",
    attack: 0,
    release: 1,
    chords: "strum",
    effects: [
      {
        id: "effect-1",
        type: "Low Pass",
        parameters: {
          frequency: 4000,
          resonance: Math.SQRT2,
        },
      },
      {
        type: "Reverb",
      },
    ],
    envelopes: [
      {
        target: "effect:effect-1:frequency",
        type: "Twang",
        speed: 4,
      },
    ],
    harmonics: [
      1, 0.86, 0.71, 0.71, 0.71, 0.71, 0.57, 0.57, 0.57, 0.57, 0.43, 0.43, 0.43, 0.43, 0.43, 0.29,
      0.29, 0.29, 0.29, 0.29, 0.29, 0.14, 0.14, 0.14, 0.14, 0.14, 0.14, 0.14,
    ],
  },
  "fingered bass": {
    type: "harmonics",
    attack: 0,
    release: 1,
    chords: "strum",
    effects: [
      {
        id: "effect-1",
        type: "Low Pass",
        parameters: {
          frequency: 2828.42712474619,
          resonance: Math.SQRT2,
        },
      },
      {
        type: "Reverb",
      },
    ],
    envelopes: [
      {
        target: "effect:effect-1:frequency",
        type: "Twang",
        speed: 4,
      },
    ],
    harmonics: [
      1, 0.86, 0.71, 0.57, 0.71, 0.43, 0.57, 0.29, 0.29, 0.29, 0.29, 0.29, 0.29, 0.14, 0.14, 0.14,
      0.14, 0.14, 0.14, 0.14, 0.14, 0.14, 0.14, 0.14, 0.14, 0.14, 0.14, 0,
    ],
  },
  "picked bass": {
    type: "FM (n-op)",
    attack: 0,
    release: 1,
    chords: "strum",
    effects: [
      {
        id: "effect-1",
        type: "Low Pass",
        parameters: {
          frequency: 2828.42712474619,
          resonance: Math.SQRT1_2,
        },
      },
      {
        type: "Reverb",
      },
      {
        type: "Gain",
        parameters: {
          gain: 12.569,
        },
      },
    ],
    envelopes: [
      {
        target: "effect:effect-1:frequency",
        type: "Twang",
        speed: 4,
      },
      {
        target: "operator:operator-3:amplitude",
        type: "Twang",
        speed: 0.222813,
      },
      {
        target: "feedbackVolume",
        type: "Twang",
        speed: 4,
      },
    ],
    operators: [
      {
        amplitude: 0.483012,
        carrier: true,
      },
      {
        amplitude: 0.333333,
      },
      {
        ratio: 11,
        amplitude: 0.066667,
      },
      {
        amplitude: 0.6,
      },
    ],
    connections: [
      {
        from: "operator-2",
        to: "operator-1",
      },
      {
        from: "operator-3",
        to: "operator-1",
      },
      {
        from: "operator-4",
        to: "operator-3",
      },
    ],
    feedback: [
      {
        from: "operator-3",
        to: "operator-3",
      },
    ],
    feedbackVolume: 0.26666666666666666,
  },
  "fretless bass": {
    type: "harmonics",
    attack: 0,
    release: -0.0625,
    chords: "strum",
    effects: [
      {
        id: "effect-1",
        type: "Low Pass",
        parameters: {
          frequency: 1000,
          resonance: Math.SQRT2,
        },
      },
      {
        type: "Reverb",
      },
    ],
    envelopes: [
      {
        target: "effect:effect-1:frequency",
        type: "Flare",
        speed: 8,
        a: 0,
        b: 1,
      },
    ],
    harmonics: [
      1, 1, 0.86, 0.71, 0.71, 0.57, 0.57, 0.71, 0.71, 0.71, 0.57, 0.57, 0.57, 0.57, 0.57, 0.57,
      0.57, 0.43, 0.43, 0.43, 0.43, 0.43, 0.43, 0.43, 0.43, 0.29, 0.29, 0.14,
    ],
  },
  "slap bass 1": {
    type: "harmonics",
    attack: 0,
    release: -0.0625,
    chords: "strum",
    effects: [
      {
        id: "effect-1",
        type: "Low Pass",
        parameters: {
          frequency: 4000,
          resonance: Math.SQRT1_2,
        },
      },
      {
        type: "Reverb",
      },
    ],
    envelopes: [
      {
        target: "effect:effect-1:frequency",
        type: "Twang",
        speed: 4,
      },
    ],
    harmonics: [
      1, 1, 1, 1, 0.86, 0.71, 0.57, 0.29, 0.29, 0.43, 0.43, 0.57, 0.71, 0.57, 0.29, 0.29, 0.43,
      0.57, 0.57, 0.57, 0.43, 0.43, 0.43, 0.57, 0.71, 0.71, 0.71, 0.71,
    ],
  },
  "slap bass 2": {
    type: "FM (n-op)",
    attack: 0,
    release: -0.0625,
    chords: "strum",
    effects: [
      {
        id: "effect-1",
        type: "Low Pass",
        parameters: {
          frequency: 5656.8542494923795,
          resonance: Math.SQRT1_2,
        },
      },
      {
        type: "Reverb",
      },
      {
        type: "Gain",
        parameters: {
          gain: 9.599,
        },
      },
    ],
    envelopes: [
      {
        target: "effect:effect-1:frequency",
        type: "Twang",
        speed: 4,
      },
    ],
    operators: [
      {
        ratio: 3,
        amplitude: 0.263681,
        carrier: true,
      },
      {
        amplitude: 0.466667,
      },
      {
        ratio: 13,
        amplitude: 0.2,
      },
      {
        amplitude: 0.733333,
      },
    ],
    connections: [
      {
        from: "operator-2",
        to: "operator-1",
      },
      {
        from: "operator-3",
        to: "operator-2",
      },
      {
        from: "operator-4",
        to: "operator-3",
      },
    ],
    feedback: [
      {
        from: "operator-3",
        to: "operator-3",
      },
    ],
    feedbackVolume: 0.26666666666666666,
  },
  "bass synth 1": {
    type: "FM (n-op)",
    attack: 0,
    release: -0.0625,
    chords: "strum",
    effects: [
      {
        id: "effect-1",
        type: "Low Pass",
        parameters: {
          frequency: 4000,
          resonance: 2.8284271247461903,
        },
      },
      {
        type: "Reverb",
      },
      {
        type: "Gain",
        parameters: {
          gain: 3.413,
        },
      },
    ],
    envelopes: [
      {
        target: "effect:effect-1:frequency",
        type: "Twang",
      },
      {
        target: "operator:operator-3:amplitude",
        type: "Twang",
        speed: 1.264911,
      },
      {
        target: "operator:operator-4:amplitude",
        type: "Twang",
        speed: 0.334965,
      },
      {
        target: "feedbackVolume",
        type: "Twang",
      },
    ],
    operators: [
      {
        amplitude: 0.320705,
        carrier: true,
      },
      {
        amplitude: 0.11431,
        fine: 4,
        carrier: true,
      },
      {
        amplitude: 0.933333,
      },
      {
        offset: 1.5,
        amplitude: 0.866667,
        fine: 4,
        invert: true,
      },
    ],
    connections: [
      {
        from: "operator-3",
        to: "operator-1",
      },
      {
        from: "operator-4",
        to: "operator-2",
      },
    ],
    feedback: [
      {
        from: "operator-3",
        to: "operator-3",
      },
      {
        from: "operator-4",
        to: "operator-4",
      },
    ],
    feedbackVolume: 0.6,
  },
  "bass synth 2": {
    type: "FM (n-op)",
    attack: 0,
    release: 1,
    chords: "strum",
    effects: [
      {
        id: "effect-1",
        type: "Low Pass",
        parameters: {
          frequency: 1000,
          resonance: 3.5355339059327378,
        },
      },
      {
        type: "Reverb",
      },
      {
        type: "Gain",
        parameters: {
          gain: 7.247,
        },
      },
    ],
    envelopes: [
      {
        target: "effect:effect-1:frequency",
        type: "Punch",
        a: 2,
        b: 1,
      },
      {
        target: "feedbackVolume",
        type: "Twang",
        speed: 0.25,
      },
    ],
    operators: [
      {
        amplitude: 0.166357,
        carrier: true,
      },
      {
        amplitude: 0.6,
      },
      {
        ratio: 3,
      },
      {},
    ],
    connections: [
      {
        from: "operator-2",
        to: "operator-1",
      },
      {
        from: "operator-3",
        to: "operator-1",
      },
      {
        from: "operator-4",
        to: "operator-1",
      },
    ],
    feedback: [
      {
        from: "operator-1",
        to: "operator-2",
      },
    ],
    feedbackVolume: 0.26666666666666666,
  },
  "bass & lead": {
    type: "chip wave",
    wave: "sawtooth",
    attack: 0,
    release: -0.0625,
    effects: [
      {
        id: "effect-1",
        type: "Low Pass",
        parameters: {
          frequency: 4000,
          resonance: 4.949747468305833,
        },
      },
      {
        type: "Reverb",
      },
      {
        type: "Unison",
        parameters: {
          cents: 1.7999999999999998,
          spread: 50,
        },
      },
    ],
    envelopes: [
      {
        target: "effect:effect-1:frequency",
        type: "Twang",
      },
    ],
  },
  "dubstep yoi yoi": {
    type: "chip wave",
    wave: "sawtooth",
    attack: 0.0263,
    release: -0.0625,
    transition: "slide",
    effects: [
      {
        type: "EQ",
        parameters: {
          bandCount: 1,
          filterType: "lowpass",
          frequency: 6727.17,
          gain: -3.010383255120277,
        },
      },
      {
        id: "effect-2",
        type: "Low Pass",
        parameters: {
          frequency: 594.6,
          resonance: Math.SQRT1_2,
        },
      },
      {
        type: "Bitcrusher",
        parameters: {
          bits: 11.313708498984761,
        },
      },
      {
        type: "Sample Rate Reduction",
        parameters: {
          sampleRate: 15_591.704525163372,
        },
      },
    ],
    envelopes: [
      {
        target: "effect:effect-2:frequency",
        type: "Flare",
        speed: 8,
        a: 0,
        b: 1,
      },
    ],
  },
  "pizzicato strings": {
    type: "FM (n-op)",
    attack: 0.0125,
    release: 1.5,
    effects: [
      {
        id: "effect-1",
        type: "Low Pass",
        parameters: {
          frequency: 1000,
          resonance: Math.SQRT2,
        },
      },
      {
        type: "Reverb",
      },
      {
        type: "Gain",
        parameters: {
          gain: 9.075,
        },
      },
    ],
    envelopes: [
      {
        target: "effect:effect-1:frequency",
        type: "Twang",
        speed: 4,
      },
      {
        target: "feedbackVolume",
        type: "Twang",
        speed: 4,
      },
    ],
    operators: [
      {
        amplitude: 0.357973,
        carrier: true,
      },
      {
        ratio: 3,
        amplitude: 0.193102,
        fine: 4,
        carrier: true,
      },
      {
        ratio: 6,
        amplitude: 0.124639,
        fine: -7.3,
        carrier: true,
      },
      {
        offset: 1.5,
        amplitude: 0.666667,
        fine: -7.3,
        invert: true,
      },
    ],
    connections: [
      {
        from: "operator-4",
        to: "operator-1",
      },
      {
        from: "operator-4",
        to: "operator-2",
      },
      {
        from: "operator-4",
        to: "operator-3",
      },
    ],
    feedback: [
      {
        from: "operator-1",
        to: "operator-1",
      },
      {
        from: "operator-2",
        to: "operator-2",
      },
      {
        from: "operator-3",
        to: "operator-3",
      },
      {
        from: "operator-4",
        to: "operator-4",
      },
    ],
    feedbackVolume: 0.4666666666666667,
  },
  harp: {
    type: "FM (n-op)",
    attack: 0,
    release: 1,
    chords: "strum",
    effects: [
      {
        id: "effect-1",
        type: "Low Pass",
        parameters: {
          frequency: 2828.42712474619,
          resonance: Math.SQRT1_2,
        },
      },
      {
        type: "Reverb",
      },
      {
        type: "Gain",
        parameters: {
          gain: 12.792,
        },
      },
    ],
    envelopes: [
      {
        target: "effect:effect-1:frequency",
        type: "Twang",
        speed: 4,
      },
      {
        target: "feedbackVolume",
        type: "Twang",
      },
    ],
    operators: [
      {
        amplitude: 0.561512,
        carrier: true,
      },
      {
        ratio: 4,
        amplitude: 0.076001,
        fine: 4,
        carrier: true,
      },
      {
        ratio: 2,
        offset: -1.3,
        amplitude: 0.2,
        invert: true,
      },
      {
        amplitude: 0.4,
        fine: 4,
      },
    ],
    connections: [
      {
        from: "operator-3",
        to: "operator-1",
      },
      {
        from: "operator-4",
        to: "operator-2",
      },
    ],
    feedback: [
      {
        from: "operator-3",
        to: "operator-3",
      },
    ],
    feedbackVolume: 0.4,
  },
  sitar: {
    type: "FM (n-op)",
    attack: 0,
    release: 1,
    chords: "strum",
    effects: [
      {
        id: "effect-1",
        type: "Low Pass",
        parameters: {
          frequency: 8000,
          resonance: 3.5355339059327378,
        },
      },
      {
        type: "Reverb",
      },
      {
        type: "Gain",
        parameters: {
          gain: 0.788,
        },
      },
    ],
    envelopes: [
      {
        target: "effect:effect-1:frequency",
        type: "Twang",
      },
      {
        target: "operator:operator-2:amplitude",
        type: "Twang",
        speed: 0.079057,
      },
      {
        target: "operator:operator-3:amplitude",
        type: "Twang",
        speed: 0.187474,
      },
      {
        target: "operator:operator-4:amplitude",
        type: "Swell",
        speed: 2.331829,
        a: 0,
        b: 1,
        curve: 0.630957,
      },
    ],
    operators: [
      {
        amplitude: 0.338181,
        carrier: true,
      },
      {
        amplitude: 0.933333,
      },
      {
        ratio: 9,
        amplitude: 0.2,
      },
      {
        ratio: 16,
        amplitude: 0.6,
      },
    ],
    connections: [
      {
        from: "operator-2",
        to: "operator-1",
      },
      {
        from: "operator-3",
        to: "operator-1",
      },
      {
        from: "operator-4",
        to: "operator-1",
      },
    ],
    feedback: [
      {
        from: "operator-1",
        to: "operator-1",
      },
    ],
  },
  banjo: {
    type: "FM (n-op)",
    attack: 0,
    release: 1,
    chords: "strum",
    effects: [
      {
        id: "effect-1",
        type: "Low Pass",
        parameters: {
          frequency: 2828.42712474619,
          resonance: Math.SQRT2,
        },
      },
      {
        type: "Reverb",
      },
      {
        type: "Gain",
        parameters: {
          gain: 5.186,
        },
      },
    ],
    envelopes: [
      {
        target: "effect:effect-1:frequency",
        type: "Twang",
      },
      {
        target: "operator:operator-3:amplitude",
        type: "Twang",
        speed: 0.187474,
      },
    ],
    operators: [
      {
        ratio: 4,
        amplitude: 0.299321,
        carrier: true,
      },
      {
        amplitude: 0.666667,
      },
      {
        ratio: 11,
        amplitude: 0.2,
      },
      {
        amplitude: 0.733333,
      },
    ],
    connections: [
      {
        from: "operator-2",
        to: "operator-1",
      },
      {
        from: "operator-3",
        to: "operator-1",
      },
      {
        from: "operator-4",
        to: "operator-3",
      },
    ],
    feedback: [
      {
        from: "operator-2",
        to: "operator-2",
      },
    ],
    feedbackVolume: 0.26666666666666666,
  },
  ukulele: {
    type: "FM (n-op)",
    attack: 0,
    release: 1,
    chords: "strum",
    effects: [
      {
        id: "effect-1",
        type: "Low Pass",
        parameters: {
          frequency: 2000,
          resonance: Math.SQRT1_2,
        },
      },
      {
        type: "Reverb",
      },
      {
        type: "Gain",
        parameters: {
          gain: 12.562,
        },
      },
    ],
    envelopes: [
      {
        target: "effect:effect-1:frequency",
        type: "Twang",
        speed: 4,
      },
      {
        target: "operator:operator-3:amplitude",
        type: "Twang",
        speed: 0.707946,
      },
      {
        target: "feedbackVolume",
        type: "Twang",
        speed: 4,
      },
    ],
    operators: [
      {
        ratio: 2,
        amplitude: 0.318559,
        carrier: true,
      },
      {
        amplitude: 0.4,
      },
      {
        ratio: 9,
        amplitude: 0.266667,
      },
      {
        amplitude: 0.733333,
      },
    ],
    connections: [
      {
        from: "operator-2",
        to: "operator-1",
      },
      {
        from: "operator-3",
        to: "operator-1",
      },
      {
        from: "operator-4",
        to: "operator-3",
      },
    ],
    feedback: [
      {
        from: "operator-3",
        to: "operator-3",
      },
    ],
    feedbackVolume: 0.3333333333333333,
  },
  shamisen: {
    type: "FM (n-op)",
    attack: 0,
    release: 1,
    effects: [
      {
        id: "effect-1",
        type: "Low Pass",
        parameters: {
          frequency: 8000,
          resonance: Math.SQRT2,
        },
      },
      {
        type: "Reverb",
      },
      {
        type: "Gain",
        parameters: {
          gain: 3.616,
        },
      },
    ],
    envelopes: [
      {
        target: "effect:effect-1:frequency",
        type: "Twang",
        speed: 4,
      },
      {
        target: "operator:operator-3:amplitude",
        type: "Twang",
        speed: 0.176986,
      },
      {
        target: "feedbackVolume",
        type: "Twang",
        speed: 0.25,
      },
    ],
    operators: [
      {
        amplitude: 0.348533,
        carrier: true,
      },
      {
        amplitude: 0.8,
      },
      {
        ratio: 16,
        amplitude: 0.266667,
      },
      {
        amplitude: 0.466667,
      },
    ],
    connections: [
      {
        from: "operator-2",
        to: "operator-1",
      },
      {
        from: "operator-3",
        to: "operator-1",
      },
      {
        from: "operator-4",
        to: "operator-3",
      },
    ],
    feedback: [
      {
        from: "operator-3",
        to: "operator-3",
      },
    ],
    feedbackVolume: 0.6,
  },
  koto: {
    type: "FM (n-op)",
    attack: 0,
    release: 1,
    effects: [
      {
        id: "effect-1",
        type: "Low Pass",
        parameters: {
          frequency: 4000,
          resonance: Math.SQRT2,
        },
      },
      {
        type: "Reverb",
      },
      {
        type: "Gain",
        parameters: {
          gain: 3.239,
        },
      },
    ],
    envelopes: [
      {
        target: "effect:effect-1:frequency",
        type: "Twang",
      },
      {
        target: "operator:operator-3:amplitude",
        type: "Twang",
        speed: 0.125297,
      },
      {
        target: "operator:operator-4:amplitude",
        type: "Twang",
        speed: 0.125297,
      },
      {
        target: "feedbackVolume",
        type: "Twang",
      },
    ],
    operators: [
      {
        offset: 1.5,
        amplitude: 0.245128,
        invert: true,
        carrier: true,
      },
      {
        ratio: 6,
        amplitude: 0.16003,
        fine: 4,
        carrier: true,
      },
      {
        ratio: 4,
        amplitude: 0.533333,
      },
      {
        ratio: 2,
        offset: -1.3,
        amplitude: 0.533333,
        fine: 4,
        invert: true,
      },
    ],
    connections: [
      {
        from: "operator-3",
        to: "operator-1",
      },
      {
        from: "operator-4",
        to: "operator-2",
      },
    ],
    feedback: [
      {
        from: "operator-1",
        to: "operator-1",
      },
      {
        from: "operator-2",
        to: "operator-2",
      },
    ],
    feedbackVolume: 0.3333333333333333,
  },
  "overdrive guitar": {
    type: "picked string",
    attack: 0,
    release: 0.25,
    sustain: 0.71,
    effects: [
      {
        type: "EQ",
        parameters: {
          bandCount: 4,
          filterType: "lowpass",
          frequency: 4756.83,
          gain: -3.010383255120277,
          band1Type: "highpass",
          band1Frequency: 210.22,
          band1Gain: 0,
          band2Type: "lowpass",
          band2Frequency: 5656.85,
          band2Gain: 0,
          band3Type: "peaking",
          band3Frequency: 840.9,
          band3Gain: -6.020599913279624,
        },
      },
      {
        type: "High Pass",
        parameters: {
          frequency: 297.3,
          resonance: Math.SQRT1_2,
        },
      },
      {
        id: "effect-3",
        type: "Low Pass",
        parameters: {
          frequency: 2378.41,
          resonance: Math.SQRT1_2,
        },
      },
      {
        type: "Overdrive",
        parameters: {
          drive: 28.400000000000002,
        },
      },
    ],
    envelopes: [
      {
        target: "effect:effect-3:frequency",
        type: "Note Size",
        a: 0,
        b: 1,
      },
    ],
    harmonics: [
      0.86, 1, 1, 0.86, 0.86, 0.86, 0.86, 0.71, 0.71, 0.71, 0.71, 0.71, 0.71, 0.71, 0.71, 0.71,
      0.71, 0.57, 0.57, 0.57, 0.57, 0.57, 0.57, 0.57, 0.57, 0.57, 0.57, 0.57,
    ],
  },
  "distortion guitar": {
    type: "picked string",
    attack: 0,
    release: 0.25,
    sustain: 0.71,
    effects: [
      {
        type: "EQ",
        parameters: {
          bandCount: 5,
          filterType: "lowpass",
          frequency: 4756.83,
          gain: -3.010383255120277,
          band1Type: "highpass",
          band1Frequency: 210.22,
          band1Gain: 0,
          band2Type: "lowpass",
          band2Frequency: 5656.85,
          band2Gain: 0,
          band3Type: "peaking",
          band3Frequency: 594.6,
          band3Gain: -9.02975487317929,
          band4Type: "peaking",
          band4Frequency: 1000,
          band4Gain: -12.041199826559248,
        },
      },
      {
        type: "High Pass",
        parameters: {
          frequency: 353.55,
          resonance: Math.SQRT1_2,
        },
      },
      {
        id: "effect-3",
        type: "Low Pass",
        parameters: {
          frequency: 2000,
          resonance: Math.SQRT1_2,
        },
      },
      {
        type: "Reverb",
      },
      {
        type: "Overdrive",
        parameters: {
          drive: 34.4,
        },
      },
    ],
    envelopes: [
      {
        target: "effect:effect-3:frequency",
        type: "Note Size",
        a: 0,
        b: 1,
      },
    ],
    harmonics: [
      0.86, 1, 1, 0.86, 0.86, 0.86, 0.86, 0.71, 0.71, 0.71, 0.71, 0.71, 0.71, 0.71, 0.71, 0.71,
      0.71, 0.57, 0.57, 0.57, 0.57, 0.57, 0.57, 0.57, 0.57, 0.57, 0.57, 0.57,
    ],
  },
  "charango synth": {
    type: "FM (n-op)",
    attack: 0,
    release: -0.0625,
    effects: [
      {
        type: "EQ",
        parameters: {
          bandCount: 1,
          filterType: "lowpass",
          frequency: 11_313.71,
          gain: 0,
        },
      },
      {
        type: "Gain",
        parameters: {
          gain: 0.054,
        },
      },
    ],
    envelopes: [
      {
        target: "feedbackVolume",
        type: "Twang",
        speed: 0.25,
      },
    ],
    operators: [
      {
        ratio: 3,
        amplitude: 0.275969,
        carrier: true,
      },
      {
        offset: 1.5,
        amplitude: 0.333333,
        invert: true,
      },
      {
        ratio: 4,
        amplitude: 0.4,
      },
      {
        ratio: 3,
        amplitude: 0.466667,
      },
    ],
    connections: [
      {
        from: "operator-2",
        to: "operator-1",
      },
      {
        from: "operator-3",
        to: "operator-1",
      },
      {
        from: "operator-4",
        to: "operator-3",
      },
    ],
    feedback: [
      {
        from: "operator-1",
        to: "operator-2",
      },
      {
        from: "operator-2",
        to: "operator-3",
      },
      {
        from: "operator-3",
        to: "operator-4",
      },
    ],
    feedbackVolume: 0.5333333333333333,
  },
  "guitar harmonics": {
    type: "FM (n-op)",
    attack: 0,
    release: -0.0625,
    effects: [
      {
        type: "EQ",
        parameters: {
          bandCount: 1,
          filterType: "lowpass",
          frequency: 4000,
          gain: 6.020599913279624,
        },
      },
      {
        type: "Reverb",
      },
      {
        type: "Gain",
        parameters: {
          gain: 6.024,
        },
      },
    ],
    envelopes: [
      {
        target: "operator:operator-2:amplitude",
        type: "Swell",
        speed: 34.552805,
        a: 0,
        b: 1,
        curve: 0.794328,
      },
      {
        target: "operator:operator-3:amplitude",
        type: "Punch",
        speed: 0.891251,
        a: 1.728462,
        b: 1,
      },
      {
        target: "operator:operator-4:amplitude",
        type: "Twang",
        speed: 1.419254,
      },
    ],
    operators: [
      {
        ratio: 4,
        amplitude: 0.223954,
        carrier: true,
      },
      {
        ratio: 16,
        amplitude: 0.333333,
      },
      {
        amplitude: 0.133333,
      },
      {
        offset: 1.5,
        amplitude: 0.8,
        invert: true,
      },
    ],
    connections: [
      {
        from: "operator-2",
        to: "operator-1",
      },
      {
        from: "operator-3",
        to: "operator-1",
      },
      {
        from: "operator-4",
        to: "operator-2",
      },
      {
        from: "operator-4",
        to: "operator-3",
      },
    ],
    feedback: [
      {
        from: "operator-1",
        to: "operator-1",
      },
    ],
    feedbackVolume: 0.13333333333333333,
  },
  "PWM overdrive": {
    type: "pulse width",
    attack: 0,
    release: -0.0625,
    effects: [
      {
        type: "EQ",
        parameters: {
          bandCount: 1,
          filterType: "lowpass",
          frequency: 5656.85,
          gain: 3.0102166581593477,
        },
      },
    ],
    envelopes: [
      {
        target: "pulseWidth",
        type: "Punch",
        a: 2,
        b: 1,
      },
    ],
    pulseWidth: 0.18,
  },
  "PWM distortion": {
    type: "pulse width",
    attack: 0,
    release: -0.0625,
    effects: [
      {
        type: "EQ",
        parameters: {
          bandCount: 1,
          filterType: "lowpass",
          frequency: 3363.59,
          gain: 6.020599913279624,
        },
      },
      {
        type: "Vibrato",
        parameters: {
          rate: 6,
          delay: 0.5,
        },
      },
    ],
    envelopes: [
      {
        target: "pulseWidth",
        type: "Swell",
        speed: 32,
        a: 0,
        b: 1,
      },
    ],
  },
  "FM overdrive": {
    type: "FM (n-op)",
    attack: 0,
    release: -0.0625,
    effects: [
      {
        type: "EQ",
        parameters: {
          bandCount: 1,
          filterType: "lowpass",
          frequency: 4756.83,
          gain: 0,
        },
      },
      {
        type: "Reverb",
      },
      {
        type: "Gain",
        parameters: {
          gain: 3.406,
        },
      },
    ],
    envelopes: [
      {
        target: "operator:operator-3:amplitude",
        type: "Twang",
        speed: 2.382649,
      },
      {
        target: "operator:operator-4:amplitude",
        type: "Swell",
        speed: 2.331829,
        a: 0,
        b: 1,
        curve: 0.429866,
      },
      {
        target: "feedbackVolume",
        type: "Punch",
        a: 2,
        b: 1,
      },
    ],
    operators: [
      {
        offset: 1.5,
        amplitude: 0.33702,
        invert: true,
        carrier: true,
      },
      {
        amplitude: 0.8,
      },
      {
        ratio: 2,
        offset: -1.3,
        amplitude: 0.4,
        invert: true,
      },
      {
        amplitude: 0.8,
      },
    ],
    connections: [
      {
        from: "operator-2",
        to: "operator-1",
      },
      {
        from: "operator-3",
        to: "operator-1",
      },
      {
        from: "operator-4",
        to: "operator-3",
      },
    ],
    feedback: [
      {
        from: "operator-1",
        to: "operator-2",
      },
    ],
    feedbackVolume: 0.13333333333333333,
  },
  "FM distortion": {
    type: "FM (n-op)",
    attack: 0,
    release: -0.0625,
    effects: [
      {
        type: "EQ",
        parameters: {
          bandCount: 1,
          filterType: "lowpass",
          frequency: 4000,
          gain: 6.020599913279624,
        },
      },
      {
        type: "Reverb",
      },
      {
        type: "Gain",
        parameters: {
          gain: 2.647,
        },
      },
    ],
    envelopes: [
      {
        target: "operator:operator-3:amplitude",
        type: "Swell",
        speed: 37.309261,
        a: 0,
        b: 1,
        curve: 0.630957,
      },
      {
        target: "operator:operator-4:amplitude",
        type: "Swell",
        speed: 2.15955,
        a: 0,
        b: 1,
        curve: 0.857696,
      },
    ],
    operators: [
      {
        offset: 1.5,
        amplitude: 0.369751,
        invert: true,
        carrier: true,
      },
      {
        amplitude: 0.733333,
      },
      {
        amplitude: 0.6,
      },
      {
        ratio: 2,
        offset: -1.3,
        amplitude: 0.266667,
        invert: true,
      },
    ],
    connections: [
      {
        from: "operator-2",
        to: "operator-1",
      },
      {
        from: "operator-3",
        to: "operator-1",
      },
      {
        from: "operator-4",
        to: "operator-3",
      },
    ],
    feedback: [
      {
        from: "operator-1",
        to: "operator-2",
      },
    ],
    feedbackVolume: 0.26666666666666666,
  },
  "drawbar organ 1": {
    type: "harmonics",
    attack: 0,
    release: -0.0625,
    effects: [
      {
        type: "EQ",
        parameters: {
          bandCount: 1,
          filterType: "lowpass",
          frequency: 2828.42712474619,
          gain: 0,
        },
      },
      {
        type: "Reverb",
      },
    ],
    harmonics: [
      0.86, 0.86, 0, 0.86, 0, 0, 0, 0.86, 0, 0, 0, 0, 0, 0, 0, 0.86, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0,
      0, 0,
    ],
  },
  "drawbar organ 2": {
    type: "harmonics",
    attack: 0,
    release: -0.0625,
    effects: [
      {
        type: "EQ",
        parameters: {
          bandCount: 1,
          filterType: "lowpass",
          frequency: 2828.42712474619,
          gain: 0,
        },
      },
      {
        type: "Reverb",
      },
    ],
    harmonics: [
      0.86, 0.29, 0.71, 0.86, 0.71, 0.14, 0, 1, 0, 0, 0, 0.86, 0, 0, 0, 0.71, 0, 0, 0, 0.57, 0, 0,
      0, 0.29, 0, 0, 0, 0,
    ],
  },
  "percussive organ": {
    type: "FM (n-op)",
    attack: 0,
    release: -0.0625,
    effects: [
      {
        id: "effect-1",
        type: "Low Pass",
        parameters: {
          frequency: 2000,
          resonance: Math.SQRT2,
        },
      },
      {
        type: "Reverb",
      },
      {
        type: "Vibrato",
        parameters: {
          rate: 6,
        },
      },
      {
        type: "Gain",
        parameters: {
          gain: 5.613,
        },
      },
    ],
    envelopes: [
      {
        target: "effect:effect-1:frequency",
        type: "Punch",
        a: 2,
        b: 1,
      },
      {
        target: "feedbackVolume",
        type: "Decay",
        speed: 2.5,
      },
    ],
    operators: [
      {
        amplitude: 0.142639,
        carrier: true,
      },
      {
        ratio: 2,
        amplitude: 0.142557,
        fine: 4,
        carrier: true,
      },
      {
        ratio: 3,
        amplitude: 0.182732,
        fine: -7.3,
        carrier: true,
      },
      {
        ratio: 4,
        amplitude: 0.1823,
        fine: 9.1,
        carrier: true,
      },
    ],
    connections: [],
    feedback: [
      {
        from: "operator-1",
        to: "operator-3",
      },
      {
        from: "operator-2",
        to: "operator-4",
      },
    ],
    feedbackVolume: 0.4666666666666667,
  },
  "rock organ": {
    type: "FM (n-op)",
    attack: 0,
    release: -0.0625,
    effects: [
      {
        id: "effect-1",
        type: "Low Pass",
        parameters: {
          frequency: 4000,
          resonance: Math.SQRT2,
        },
      },
      {
        type: "Reverb",
      },
      {
        type: "Chorus",
      },
      {
        type: "Vibrato",
        parameters: {
          rate: 6,
          delay: 0.5,
        },
      },
      {
        type: "Gain",
        parameters: {
          gain: 2.714,
        },
      },
    ],
    envelopes: [
      {
        target: "effect:effect-1:frequency",
        type: "Punch",
        a: 2,
        b: 1,
      },
      {
        target: "feedbackVolume",
        type: "Flare",
        speed: 32,
        a: 0,
        b: 1,
      },
    ],
    operators: [
      {
        amplitude: 0.242607,
        carrier: true,
      },
      {
        ratio: 4,
        amplitude: 0.242467,
        fine: 4,
        carrier: true,
      },
      {
        ratio: 6,
        amplitude: 0.242863,
        fine: -7.3,
        carrier: true,
      },
      {
        ratio: 2,
        amplitude: 0.333333,
        fine: -7.3,
      },
    ],
    connections: [
      {
        from: "operator-4",
        to: "operator-1",
      },
      {
        from: "operator-4",
        to: "operator-2",
      },
      {
        from: "operator-4",
        to: "operator-3",
      },
    ],
    feedback: [
      {
        from: "operator-1",
        to: "operator-1",
      },
      {
        from: "operator-2",
        to: "operator-2",
      },
      {
        from: "operator-3",
        to: "operator-3",
      },
    ],
    feedbackVolume: 0.13333333333333333,
  },
  "pipe organ": {
    type: "FM (n-op)",
    attack: 0.0413,
    release: 0.125,
    effects: [
      {
        type: "EQ",
        parameters: {
          bandCount: 1,
          filterType: "lowpass",
          frequency: 5656.8542494923795,
          gain: 0,
        },
      },
      {
        type: "Reverb",
      },
      {
        type: "Gain",
        parameters: {
          gain: 1.239,
        },
      },
    ],
    operators: [
      {
        amplitude: 0.206255,
        carrier: true,
      },
      {
        ratio: 2,
        amplitude: 0.260342,
        fine: 4,
        carrier: true,
      },
      {
        ratio: 4,
        amplitude: 0.260767,
        fine: -7.3,
        carrier: true,
      },
      {
        ratio: 8,
        amplitude: 0.205984,
        fine: 9.1,
        carrier: true,
      },
    ],
    connections: [],
    feedback: [
      {
        from: "operator-1",
        to: "operator-1",
      },
      {
        from: "operator-2",
        to: "operator-2",
      },
      {
        from: "operator-3",
        to: "operator-3",
      },
      {
        from: "operator-4",
        to: "operator-4",
      },
    ],
    feedbackVolume: 0.3333333333333333,
  },
  "reed organ": {
    type: "harmonics",
    attack: 0.0263,
    release: -0.0625,
    effects: [
      {
        type: "EQ",
        parameters: {
          bandCount: 1,
          filterType: "lowpass",
          frequency: 2000,
          gain: 0,
        },
      },
      {
        type: "Reverb",
      },
    ],
    harmonics: [
      0.71, 0.86, 1, 0.86, 0.71, 1, 0.57, 0.71, 0.71, 0.71, 0.43, 0.43, 0.43, 0.71, 0.43, 0.71,
      0.57, 0.57, 0.57, 0.57, 0.57, 0.57, 0.57, 0.29, 0.43, 0.29, 0.29, 0.14,
    ],
  },
  accordion: {
    type: "chip wave",
    wave: "double saw",
    attack: 0.0413,
    release: 0.125,
    effects: [
      {
        id: "effect-1",
        type: "Low Pass",
        parameters: {
          frequency: 5656.8542494923795,
          resonance: Math.SQRT1_2,
        },
      },
      {
        type: "Reverb",
      },
      {
        type: "Unison",
        parameters: {
          cents: 9,
          spread: 50,
        },
      },
    ],
    envelopes: [
      {
        target: "effect:effect-1:frequency",
        type: "Swell",
        speed: 32,
        a: 0,
        b: 1,
      },
    ],
  },
  bandoneon: {
    type: "harmonics",
    attack: 0.0263,
    release: -0.0625,
    effects: [
      {
        id: "effect-1",
        type: "Low Pass",
        parameters: {
          frequency: 4000,
          resonance: 2.121320343559643,
        },
      },
      {
        type: "Reverb",
      },
      {
        type: "Unison",
        parameters: {
          cents: 4.5,
          spread: 50,
        },
      },
    ],
    envelopes: [
      {
        target: "effect:effect-1:frequency",
        type: "Swell",
        speed: 32,
        a: 0,
        b: 1,
      },
    ],
    harmonics: [
      0.86, 0.86, 0.86, 0.57, 0.71, 0.86, 0.57, 0.71, 0.71, 0.71, 0.57, 0.43, 0.57, 0.43, 0.71,
      0.43, 0.71, 0.57, 0.57, 0.43, 0.43, 0.43, 0.57, 0.43, 0.43, 0.29, 0.29, 0.29,
    ],
  },
  bagpipe: {
    type: "harmonics",
    attack: 0.0413,
    release: 0.125,
    effects: [
      {
        id: "effect-1",
        type: "Low Pass",
        parameters: {
          frequency: 5656.8542494923795,
          resonance: 2.8284271247461903,
        },
      },
      {
        type: "Reverb",
      },
      {
        type: "Unison",
        parameters: {
          cents: 4.5,
          spread: 50,
        },
      },
    ],
    envelopes: [
      {
        target: "effect:effect-1:frequency",
        type: "Punch",
        a: 2,
        b: 1,
      },
    ],
    harmonics: [
      0.71, 0.86, 0.86, 1, 1, 0.86, 0.57, 1, 0.86, 0.71, 0.71, 0.71, 0.57, 0.57, 0.57, 0.71, 0.57,
      0.71, 0.57, 0.71, 0.43, 0.57, 0.57, 0.43, 0.43, 0.43, 0.43, 0.43,
    ],
  },
  violin: {
    type: "FM (n-op)",
    attack: 0.0413,
    release: 0.125,
    effects: [
      {
        type: "EQ",
        parameters: {
          bandCount: 2,
          filterType: "lowpass",
          frequency: 4000,
          gain: 3.0102166581593477,
          band1Type: "highpass",
          band1Frequency: 105.11,
          band1Gain: -9.02975487317929,
        },
      },
      {
        type: "Reverb",
      },
      {
        type: "Vibrato",
        parameters: {
          rate: 6,
          delay: 0.5,
        },
      },
      {
        type: "Gain",
        parameters: {
          gain: 4.62,
        },
      },
    ],
    envelopes: [
      {
        target: "operator:operator-4:amplitude",
        type: "Swell",
        speed: 34.552805,
        a: 0,
        b: 1,
        curve: 0.794328,
      },
      {
        target: "feedbackVolume",
        type: "Twang",
        speed: 0.25,
      },
    ],
    operators: [
      {
        ratio: 4,
        amplitude: 0.15171,
        carrier: true,
      },
      {
        ratio: 3,
        amplitude: 0.151623,
        fine: 4,
        carrier: true,
      },
      {
        ratio: 2,
        amplitude: 0.466667,
        fine: 4,
      },
      {
        ratio: 7,
        amplitude: 0.333333,
        fine: 4,
      },
    ],
    connections: [
      {
        from: "operator-3",
        to: "operator-1",
      },
      {
        from: "operator-4",
        to: "operator-1",
      },
      {
        from: "operator-3",
        to: "operator-2",
      },
      {
        from: "operator-4",
        to: "operator-2",
      },
    ],
    feedback: [
      {
        from: "operator-1",
        to: "operator-2",
      },
    ],
    feedbackVolume: 0.3333333333333333,
  },
  viola: {
    type: "FM (n-op)",
    attack: 0.0413,
    release: 0.125,
    effects: [
      {
        type: "EQ",
        parameters: {
          bandCount: 1,
          filterType: "lowpass",
          frequency: 2000,
          gain: 0,
        },
      },
      {
        type: "Reverb",
      },
      {
        type: "Vibrato",
        parameters: {
          rate: 6,
          delay: 0.5,
        },
      },
      {
        type: "Gain",
        parameters: {
          gain: 6.817,
        },
      },
    ],
    envelopes: [
      {
        target: "feedbackVolume",
        type: "Swell",
        speed: 32,
        a: 0,
        b: 1,
      },
    ],
    operators: [
      {
        ratio: 2,
        amplitude: 0.270453,
        carrier: true,
      },
      {
        ratio: 7,
        amplitude: 0.107769,
        fine: 4,
        carrier: true,
      },
      {
        ratio: 13,
        amplitude: 0.044639,
        fine: -7.3,
        carrier: true,
      },
      {
        amplitude: 0.333333,
        fine: -7.3,
      },
    ],
    connections: [
      {
        from: "operator-4",
        to: "operator-1",
      },
      {
        from: "operator-4",
        to: "operator-2",
      },
      {
        from: "operator-4",
        to: "operator-3",
      },
    ],
    feedback: [
      {
        from: "operator-1",
        to: "operator-1",
      },
      {
        from: "operator-2",
        to: "operator-2",
      },
      {
        from: "operator-3",
        to: "operator-3",
      },
    ],
    feedbackVolume: 0.5333333333333333,
  },
  cello: {
    type: "FM (n-op)",
    attack: 0.0125,
    release: 0.25,
    effects: [
      {
        type: "EQ",
        parameters: {
          bandCount: 3,
          filterType: "lowpass",
          frequency: 4000,
          gain: -15.050354786458913,
          band1Type: "highpass",
          band1Frequency: 297.3,
          band1Gain: -3.010383255120277,
          band2Type: "peaking",
          band2Frequency: 4756.83,
          band2Gain: 15.051570031120537,
        },
      },
      {
        id: "effect-2",
        type: "Low Pass",
        parameters: {
          frequency: 16_000,
          resonance: Math.SQRT1_2,
        },
      },
      {
        type: "Reverb",
      },
      {
        type: "Gain",
        parameters: {
          gain: 4.506,
        },
      },
    ],
    envelopes: [
      {
        target: "effect:effect-2:frequency",
        type: "Swell",
        speed: 32,
        a: 0,
        b: 1,
      },
      {
        target: "operator:operator-4:amplitude",
        type: "Swell",
        speed: 34.552805,
        a: 0,
        b: 1,
        curve: 0.926119,
      },
    ],
    operators: [
      {
        ratio: 16,
        amplitude: 0.055849,
        carrier: true,
      },
      {
        offset: 1.5,
        amplitude: 0.196465,
        fine: 4,
        invert: true,
        carrier: true,
      },
      {
        amplitude: 0.6,
        fine: 4,
      },
      {
        ratio: 6,
        amplitude: 0.2,
        fine: 4,
      },
    ],
    connections: [
      {
        from: "operator-3",
        to: "operator-1",
      },
      {
        from: "operator-3",
        to: "operator-2",
      },
      {
        from: "operator-4",
        to: "operator-3",
      },
    ],
    feedback: [
      {
        from: "operator-1",
        to: "operator-1",
      },
      {
        from: "operator-2",
        to: "operator-2",
      },
    ],
    feedbackVolume: 0.2,
  },
  contrabass: {
    type: "FM (n-op)",
    attack: 0.0413,
    release: 0.125,
    effects: [
      {
        type: "EQ",
        parameters: {
          bandCount: 1,
          filterType: "lowpass",
          frequency: 2000,
          gain: 0,
        },
      },
      {
        type: "Reverb",
      },
      {
        type: "Vibrato",
        parameters: {
          rate: 6,
          delay: 0.5,
        },
      },
      {
        type: "Gain",
        parameters: {
          gain: 6.154,
        },
      },
    ],
    envelopes: [
      {
        target: "operator:operator-4:amplitude",
        type: "Swell",
        speed: 34.552805,
        a: 0,
        b: 1,
        curve: 0.926119,
      },
    ],
    operators: [
      {
        ratio: 16,
        amplitude: 0.057968,
        carrier: true,
      },
      {
        amplitude: 0.20392,
        fine: 4,
        carrier: true,
      },
      {
        amplitude: 0.666667,
        fine: 4,
      },
      {
        ratio: 6,
        amplitude: 0.2,
        fine: 4,
      },
    ],
    connections: [
      {
        from: "operator-3",
        to: "operator-1",
      },
      {
        from: "operator-3",
        to: "operator-2",
      },
      {
        from: "operator-4",
        to: "operator-3",
      },
    ],
    feedback: [
      {
        from: "operator-1",
        to: "operator-1",
      },
      {
        from: "operator-2",
        to: "operator-2",
      },
    ],
  },
  fiddle: {
    type: "FM (n-op)",
    attack: 0.0263,
    release: -0.0625,
    effects: [
      {
        type: "EQ",
        parameters: {
          bandCount: 1,
          filterType: "lowpass",
          frequency: 2828.42712474619,
          gain: 0,
        },
      },
      {
        type: "Reverb",
      },
      {
        type: "Vibrato",
        parameters: {
          rate: 6,
          delay: 0.5,
        },
      },
      {
        type: "Gain",
        parameters: {
          gain: 5.887,
        },
      },
    ],
    envelopes: [
      {
        target: "feedbackVolume",
        type: "Twang",
        speed: 4,
      },
    ],
    operators: [
      {
        ratio: 2,
        amplitude: 0.193529,
        carrier: true,
      },
      {
        ratio: 8,
        amplitude: 0.122469,
        fine: 4,
        carrier: true,
      },
      {
        amplitude: 0.533333,
        fine: 4,
      },
      {
        ratio: 16,
        amplitude: 0.2,
        fine: 4,
      },
    ],
    connections: [
      {
        from: "operator-3",
        to: "operator-1",
      },
      {
        from: "operator-4",
        to: "operator-1",
      },
      {
        from: "operator-3",
        to: "operator-2",
      },
      {
        from: "operator-4",
        to: "operator-2",
      },
    ],
    feedback: [
      {
        from: "operator-3",
        to: "operator-3",
      },
      {
        from: "operator-4",
        to: "operator-4",
      },
    ],
    feedbackVolume: 0.3333333333333333,
  },
  "tremolo strings": {
    type: "FM (n-op)",
    attack: 0.0125,
    release: 1.5,
    effects: [
      {
        id: "effect-1",
        type: "Low Pass",
        parameters: {
          frequency: 2000,
          resonance: Math.SQRT1_2,
        },
      },
      {
        type: "Reverb",
      },
      {
        type: "Chorus",
      },
      {
        type: "Gain",
        parameters: {
          gain: 6.862,
        },
      },
    ],
    envelopes: [
      {
        target: "effect:effect-1:frequency",
        type: "Sine",
        speed: 4,
        a: 0,
        b: 1,
      },
    ],
    operators: [
      {
        amplitude: 0.132092,
        carrier: true,
      },
      {
        ratio: 2,
        offset: -1.3,
        amplitude: 0.132016,
        fine: 4,
        invert: true,
        carrier: true,
      },
      {
        ratio: 4,
        amplitude: 0.132231,
        fine: -7.3,
        carrier: true,
      },
      {
        ratio: 7,
        amplitude: 0.131918,
        fine: 9.1,
        carrier: true,
      },
    ],
    connections: [],
    feedback: [
      {
        from: "operator-1",
        to: "operator-2",
      },
      {
        from: "operator-2",
        to: "operator-3",
      },
      {
        from: "operator-3",
        to: "operator-4",
      },
    ],
    feedbackVolume: 0.8,
  },
  strings: {
    type: "FM (n-op)",
    attack: 0.0413,
    release: 0.125,
    effects: [
      {
        type: "EQ",
        parameters: {
          bandCount: 1,
          filterType: "lowpass",
          frequency: 2828.42712474619,
          gain: 0,
        },
      },
      {
        type: "Reverb",
      },
      {
        type: "Chorus",
      },
      {
        type: "Gain",
        parameters: {
          gain: 4.369,
        },
      },
    ],
    envelopes: [
      {
        target: "operator:operator-4:amplitude",
        type: "Swell",
        speed: 34.552805,
        a: 0,
        b: 1,
        curve: 0.926119,
      },
      {
        target: "feedbackVolume",
        type: "Twang",
        speed: 0.25,
      },
    ],
    operators: [
      {
        ratio: 4,
        amplitude: 0.163923,
        carrier: true,
      },
      {
        ratio: 3,
        amplitude: 0.163828,
        fine: 4,
        carrier: true,
      },
      {
        ratio: 2,
        amplitude: 0.466667,
        fine: 4,
      },
      {
        ratio: 7,
        amplitude: 0.2,
        fine: 4,
      },
    ],
    connections: [
      {
        from: "operator-3",
        to: "operator-1",
      },
      {
        from: "operator-4",
        to: "operator-1",
      },
      {
        from: "operator-3",
        to: "operator-2",
      },
      {
        from: "operator-4",
        to: "operator-2",
      },
    ],
    feedback: [
      {
        from: "operator-4",
        to: "operator-4",
      },
    ],
    feedbackVolume: 0.3333333333333333,
  },
  "slow strings": {
    type: "FM (n-op)",
    attack: 0.0575,
    release: 2,
    effects: [
      {
        id: "effect-1",
        type: "Low Pass",
        parameters: {
          frequency: 1414.213562373095,
          resonance: Math.SQRT1_2,
        },
      },
      {
        type: "Reverb",
      },
      {
        type: "Chorus",
      },
      {
        type: "Gain",
        parameters: {
          gain: 7.32,
        },
      },
    ],
    envelopes: [
      {
        target: "effect:effect-1:frequency",
        type: "Swell",
        speed: 8,
        a: 0,
        b: 1,
      },
      {
        target: "operator:operator-4:amplitude",
        type: "Swell",
        speed: 34.552805,
        a: 0,
        b: 1,
        curve: 0.857696,
      },
      {
        target: "feedbackVolume",
        type: "Flare",
        speed: 2,
        a: 0,
        b: 1,
      },
    ],
    operators: [
      {
        ratio: 4,
        amplitude: 0.189308,
        carrier: true,
      },
      {
        ratio: 3,
        amplitude: 0.189198,
        fine: 4,
        carrier: true,
      },
      {
        ratio: 2,
        amplitude: 0.466667,
        fine: 4,
      },
      {
        ratio: 7,
        amplitude: 0.266667,
        fine: 4,
      },
    ],
    connections: [
      {
        from: "operator-3",
        to: "operator-1",
      },
      {
        from: "operator-4",
        to: "operator-1",
      },
      {
        from: "operator-3",
        to: "operator-2",
      },
      {
        from: "operator-4",
        to: "operator-2",
      },
    ],
    feedback: [
      {
        from: "operator-4",
        to: "operator-4",
      },
    ],
    feedbackVolume: 0.4,
  },
  "strings synth 1": {
    type: "chip wave",
    wave: "sawtooth",
    attack: 0.0575,
    release: 2,
    effects: [
      {
        type: "EQ",
        parameters: {
          bandCount: 1,
          filterType: "lowpass",
          frequency: 1414.213562373095,
          gain: 0,
        },
      },
      {
        type: "Reverb",
      },
      {
        type: "Chorus",
      },
      {
        type: "Vibrato",
        parameters: {
          rate: 6,
          delay: 0.5,
        },
      },
      {
        type: "Unison",
        parameters: {
          cents: 4.5,
          spread: 50,
        },
      },
    ],
  },
  "strings synth 2": {
    type: "FM (n-op)",
    attack: 0.0575,
    release: 2,
    effects: [
      {
        type: "EQ",
        parameters: {
          bandCount: 1,
          filterType: "lowpass",
          frequency: 2000,
          gain: 0,
        },
      },
      {
        type: "Reverb",
      },
      {
        type: "Chorus",
      },
      {
        type: "Gain",
        parameters: {
          gain: -5.938,
        },
      },
    ],
    envelopes: [
      {
        target: "feedbackVolume",
        type: "Swell",
        speed: 32,
        a: 0,
        b: 1,
      },
    ],
    operators: [
      {
        ratio: 3,
        amplitude: 0.079218,
        carrier: true,
      },
      {
        ratio: 2,
        amplitude: 0.103159,
        fine: 4,
        carrier: true,
      },
      {
        amplitude: 0.132231,
        fine: -7.3,
        carrier: true,
      },
      {
        amplitude: 0.166608,
        fine: 9.1,
        carrier: true,
      },
    ],
    connections: [],
    feedback: [
      {
        from: "operator-1",
        to: "operator-1",
      },
      {
        from: "operator-2",
        to: "operator-2",
      },
      {
        from: "operator-3",
        to: "operator-3",
      },
      {
        from: "operator-4",
        to: "operator-4",
      },
    ],
    feedbackVolume: 0.8,
  },
  "orchestra hit 1": {
    type: "FM (n-op)",
    attack: 0,
    release: 1,
    effects: [
      {
        id: "effect-1",
        type: "Low Pass",
        parameters: {
          frequency: 8000,
          resonance: Math.SQRT2,
        },
      },
      {
        type: "Reverb",
      },
      {
        type: "Chorus",
      },
      {
        type: "Gain",
        parameters: {
          gain: -8.922,
        },
      },
    ],
    envelopes: [
      {
        target: "effect:effect-1:frequency",
        type: "Note Size",
        a: 0,
        b: 1,
      },
      {
        target: "operator:operator-1:amplitude",
        type: "Twang",
        speed: 0.25,
      },
      {
        target: "operator:operator-2:amplitude",
        type: "Flare",
        speed: 2,
        a: 0,
        b: 1,
      },
      {
        target: "operator:operator-3:amplitude",
        type: "Flare",
        speed: 8,
        a: 0,
        b: 1,
      },
      {
        target: "operator:operator-4:amplitude",
        type: "Flare",
        speed: 32,
        a: 0,
        b: 1,
      },
      {
        target: "feedbackVolume",
        type: "Twang",
        speed: 0.25,
      },
    ],
    operators: [
      {
        amplitude: 0.317839,
        carrier: true,
      },
      {
        ratio: 2,
        amplitude: 0.317655,
        fine: 4,
        carrier: true,
      },
      {
        ratio: 4,
        amplitude: 0.318174,
        fine: -7.3,
        carrier: true,
      },
      {
        ratio: 8,
        amplitude: 0.317422,
        fine: 9.1,
        carrier: true,
      },
    ],
    connections: [],
    feedback: [
      {
        from: "operator-1",
        to: "operator-1",
      },
      {
        from: "operator-2",
        to: "operator-2",
      },
      {
        from: "operator-3",
        to: "operator-3",
      },
      {
        from: "operator-4",
        to: "operator-4",
      },
    ],
    feedbackVolume: 0.9333333333333333,
  },
  "orchestra hit 2": {
    type: "FM (n-op)",
    attack: 0.0125,
    release: 1.5,
    effects: [
      {
        id: "effect-1",
        type: "Low Pass",
        parameters: {
          frequency: 8000,
          resonance: Math.SQRT1_2,
        },
      },
      {
        type: "Reverb",
      },
      {
        type: "Chorus",
      },
      {
        type: "Vibrato",
        parameters: {
          rate: 6,
          delay: 0.5,
        },
      },
      {
        type: "Gain",
        parameters: {
          gain: -14.715,
        },
      },
    ],
    envelopes: [
      {
        target: "effect:effect-1:frequency",
        type: "Decay",
        speed: 2.5,
      },
    ],
    operators: [
      {
        amplitude: 0.187883,
        carrier: true,
      },
      {
        ratio: 2,
        amplitude: 0.282016,
        fine: 4,
        carrier: true,
      },
      {
        ratio: 3,
        amplitude: 0.188081,
        fine: -7.3,
        carrier: true,
      },
      {
        ratio: 4,
        amplitude: 0.281808,
        fine: 9.1,
        carrier: true,
      },
    ],
    connections: [],
    feedback: [
      {
        from: "operator-1",
        to: "operator-1",
      },
      {
        from: "operator-2",
        to: "operator-2",
      },
      {
        from: "operator-3",
        to: "operator-3",
      },
      {
        from: "operator-4",
        to: "operator-4",
      },
    ],
    feedbackVolume: 0.9333333333333333,
  },
  "supersaw string": {
    type: "supersaw",
    attack: 0.0263,
    release: 0.125,
    effects: [
      {
        type: "EQ",
        parameters: {
          bandCount: 2,
          filterType: "lowpass",
          frequency: 2828.43,
          gain: 3.0102166581593477,
          band1Type: "lowpass",
          band1Frequency: 3363.59,
          band1Gain: -15.050354786458913,
        },
      },
      {
        id: "effect-2",
        type: "High Pass",
        parameters: {
          frequency: 500,
          resonance: Math.SQRT1_2,
        },
      },
      {
        type: "Reverb",
      },
    ],
    envelopes: [
      {
        target: "effect:effect-2:frequency",
        type: "Twang",
        speed: 4,
      },
    ],
    dynamism: 0.83,
    spread: 0.08,
    pulseWidth: 0.35,
    shape: 0.5,
  },
  "choir soprano": {
    type: "harmonics",
    attack: 0.0413,
    release: 0.5,
    effects: [
      {
        type: "EQ",
        parameters: {
          bandCount: 6,
          filterType: "lowpass",
          frequency: 2828.43,
          gain: 6.020599913279624,
          band1Type: "peaking",
          band1Frequency: 1189.21,
          band1Gain: 15.051570031120537,
          band2Type: "highpass",
          band2Frequency: 707.11,
          band2Gain: 9.03081657143897,
          band3Type: "peaking",
          band3Frequency: 2000,
          band3Gain: -21.070954699738536,
          band4Type: "peaking",
          band4Frequency: 840.9,
          band4Gain: -12.041199826559248,
          band5Type: "lowpass",
          band5Frequency: 6727.17,
          band5Gain: 21.072093171538487,
        },
      },
      {
        type: "Reverb",
      },
      {
        type: "Chorus",
      },
      {
        type: "Vibrato",
        parameters: {
          rate: 6,
        },
      },
    ],
    harmonics: [
      1, 1, 0.86, 0.57, 0.29, 0.29, 0.57, 0.71, 0.57, 0.29, 0.14, 0.14, 0.14, 0.29, 0.43, 0.57,
      0.43, 0.29, 0.14, 0.14, 0.14, 0.14, 0.14, 0.14, 0, 0, 0, 0,
    ],
  },
  "choir tenor": {
    type: "harmonics",
    attack: 0.0413,
    release: 1,
    effects: [
      {
        type: "EQ",
        parameters: {
          bandCount: 6,
          filterType: "peaking",
          frequency: 1000,
          gain: 21.072093171538487,
          band1Type: "peaking",
          band1Frequency: 707.11,
          band1Gain: 15.051570031120537,
          band2Type: "peaking",
          band2Frequency: 840.9,
          band2Gain: -21.070954699738536,
          band3Type: "peaking",
          band3Frequency: 1681.79,
          band3Gain: -21.070954699738536,
          band4Type: "highpass",
          band4Frequency: 297.3,
          band4Gain: -3.010383255120277,
          band5Type: "lowpass",
          band5Frequency: 2828.43,
          band5Gain: 21.072093171538487,
        },
      },
      {
        type: "Reverb",
      },
      {
        type: "Chorus",
      },
      {
        type: "Vibrato",
        parameters: {
          rate: 6,
        },
      },
    ],
    harmonics: [
      0.86, 1, 1, 0.86, 0.71, 0.57, 0.43, 0.29, 0.29, 0.29, 0.29, 0.43, 0.43, 0.43, 0.29, 0.29,
      0.29, 0.29, 0.29, 0.29, 0.29, 0.29, 0.29, 0.14, 0.14, 0.14, 0.14, 0.14,
    ],
  },
  "choir bass": {
    type: "harmonics",
    attack: 0.0413,
    release: 1,
    effects: [
      {
        type: "EQ",
        parameters: {
          bandCount: 5,
          filterType: "lowpass",
          frequency: 2378.41,
          gain: 21.072093171538487,
          band1Type: "peaking",
          band1Frequency: 594.6,
          band1Gain: 15.051570031120537,
          band2Type: "peaking",
          band2Frequency: 1681.79,
          band2Gain: -21.070954699738536,
          band3Type: "peaking",
          band3Frequency: 707.11,
          band3Gain: -21.070954699738536,
          band4Type: "peaking",
          band4Frequency: 840.9,
          band4Gain: 21.072093171538487,
        },
      },
      {
        type: "Reverb",
      },
      {
        type: "Chorus",
      },
      {
        type: "Vibrato",
        parameters: {
          rate: 6,
        },
      },
    ],
    harmonics: [
      0.71, 0.86, 1, 1, 0.86, 0.86, 0.57, 0.43, 0.29, 0.29, 0.29, 0.29, 0.29, 0.29, 0.43, 0.43,
      0.43, 0.43, 0.43, 0.29, 0.29, 0.29, 0.29, 0.14, 0.14, 0.14, 0.14, 0.14,
    ],
  },
  "solo soprano": {
    type: "harmonics",
    attack: 0.0413,
    release: 0.25,
    effects: [
      {
        type: "EQ",
        parameters: {
          bandCount: 5,
          filterType: "lowpass",
          frequency: 2828.43,
          gain: 6.020599913279624,
          band1Type: "peaking",
          band1Frequency: 1189.21,
          band1Gain: 15.051570031120537,
          band2Type: "highpass",
          band2Frequency: 707.11,
          band2Gain: 9.03081657143897,
          band3Type: "peaking",
          band3Frequency: 2000,
          band3Gain: -21.070954699738536,
          band4Type: "peaking",
          band4Frequency: 840.9,
          band4Gain: -12.041199826559248,
        },
      },
      {
        type: "Reverb",
      },
      {
        type: "Vibrato",
        parameters: {
          rate: 6,
        },
      },
    ],
    harmonics: [
      0.86, 1, 0.86, 0.43, 0.14, 0.14, 0.57, 0.71, 0.57, 0.14, 0.14, 0.14, 0.14, 0.14, 0.43, 0.57,
      0.43, 0.14, 0.14, 0.14, 0.14, 0.14, 0.14, 0.14, 0, 0, 0, 0,
    ],
  },
  "solo tenor": {
    type: "harmonics",
    attack: 0.0413,
    release: 0.25,
    effects: [
      {
        type: "EQ",
        parameters: {
          bandCount: 6,
          filterType: "peaking",
          frequency: 1000,
          gain: 21.072093171538487,
          band1Type: "peaking",
          band1Frequency: 707.11,
          band1Gain: 15.051570031120537,
          band2Type: "peaking",
          band2Frequency: 840.9,
          band2Gain: -21.070954699738536,
          band3Type: "peaking",
          band3Frequency: 1681.79,
          band3Gain: -21.070954699738536,
          band4Type: "highpass",
          band4Frequency: 297.3,
          band4Gain: -3.010383255120277,
          band5Type: "lowpass",
          band5Frequency: 2828.43,
          band5Gain: 21.072093171538487,
        },
      },
      {
        type: "Reverb",
      },
      {
        type: "Vibrato",
        parameters: {
          rate: 6,
        },
      },
    ],
    harmonics: [
      0.86, 1, 1, 0.86, 0.71, 0.57, 0.43, 0.29, 0.29, 0.29, 0.29, 0.43, 0.43, 0.43, 0.29, 0.29,
      0.29, 0.29, 0.29, 0.29, 0.29, 0.29, 0.29, 0.14, 0.14, 0.14, 0.14, 0.14,
    ],
  },
  "solo bass": {
    type: "harmonics",
    attack: 0.0263,
    release: 0.25,
    effects: [
      {
        type: "EQ",
        parameters: {
          bandCount: 6,
          filterType: "lowpass",
          frequency: 2378.41,
          gain: 15.051570031120537,
          band1Type: "peaking",
          band1Frequency: 594.6,
          band1Gain: 18.06179973983887,
          band2Type: "peaking",
          band2Frequency: 1681.79,
          band2Gain: -21.070954699738536,
          band3Type: "peaking",
          band3Frequency: 707.11,
          band3Gain: -21.070954699738536,
          band4Type: "peaking",
          band4Frequency: 840.9,
          band4Gain: 18.06179973983887,
          band5Type: "highpass",
          band5Frequency: 210.22,
          band5Gain: 3.0102166581593477,
        },
      },
      {
        type: "Reverb",
      },
      {
        type: "Vibrato",
        parameters: {
          rate: 6,
        },
      },
    ],
    harmonics: [
      0.71, 0.86, 1, 1, 0.86, 0.86, 0.57, 0.43, 0.29, 0.29, 0.29, 0.29, 0.29, 0.29, 0.43, 0.43,
      0.43, 0.43, 0.43, 0.29, 0.29, 0.29, 0.29, 0.14, 0.14, 0.14, 0.14, 0.14,
    ],
  },
  "voice ooh": {
    type: "harmonics",
    attack: 0.0263,
    release: -0.0625,
    effects: [
      {
        type: "EQ",
        parameters: {
          bandCount: 1,
          filterType: "lowpass",
          frequency: 1414.213562373095,
          gain: 0,
        },
      },
      {
        type: "Reverb",
      },
      {
        type: "Vibrato",
        parameters: {
          rate: 6,
        },
      },
    ],
    harmonics: [
      1, 0.57, 0.43, 0.43, 0.14, 0.14, 0, 0, 0, 0.14, 0.29, 0.29, 0.14, 0, 0.14, 0.29, 0.29, 0.14,
      0, 0, 0, 0, 0, 0, 0, 0, 0, 0,
    ],
  },
  "voice synth": {
    type: "chip wave",
    wave: "rounded",
    attack: 0.0125,
    release: 1.5,
    effects: [
      {
        type: "EQ",
        parameters: {
          bandCount: 1,
          filterType: "lowpass",
          frequency: 4000,
          gain: 0,
        },
      },
      {
        type: "Reverb",
      },
      {
        type: "Chorus",
      },
      {
        type: "Vibrato",
        parameters: {
          rate: 6,
        },
      },
    ],
  },
  "vox synth lead": {
    type: "FM (n-op)",
    attack: 0.0413,
    release: 0.125,
    effects: [
      {
        type: "EQ",
        parameters: {
          bandCount: 1,
          filterType: "lowpass",
          frequency: 2828.42712474619,
          gain: 0,
        },
      },
      {
        type: "Reverb",
      },
      {
        type: "Chorus",
      },
      {
        type: "Vibrato",
        parameters: {
          rate: 6,
        },
      },
      {
        type: "Gain",
        parameters: {
          gain: 4.3,
        },
      },
    ],
    envelopes: [
      {
        target: "feedbackVolume",
        type: "Punch",
        a: 2,
        b: 1,
      },
    ],
    operators: [
      {
        ratio: 2,
        amplitude: 0.322378,
        carrier: true,
      },
      {
        ratio: 9,
        amplitude: 0.091536,
        fine: 4,
        carrier: true,
      },
      {
        ratio: 20,
        amplitude: 0.012248,
        fine: -7.3,
        carrier: true,
      },
      {
        offset: 1.5,
        amplitude: 0.266667,
        fine: -7.3,
        invert: true,
      },
    ],
    connections: [
      {
        from: "operator-4",
        to: "operator-1",
      },
      {
        from: "operator-4",
        to: "operator-2",
      },
      {
        from: "operator-4",
        to: "operator-3",
      },
    ],
    feedback: [
      {
        from: "operator-1",
        to: "operator-2",
      },
      {
        from: "operator-2",
        to: "operator-3",
      },
      {
        from: "operator-3",
        to: "operator-4",
      },
    ],
    feedbackVolume: 0.13333333333333333,
  },
  "tiny robot": {
    type: "FM (n-op)",
    attack: 0.0263,
    release: -0.0625,
    transition: "slide",
    effects: [
      {
        type: "Reverb",
      },
      {
        type: "Vibrato",
        parameters: {
          rate: 6,
          delay: 0.5,
        },
      },
      {
        type: "Gain",
        parameters: {
          gain: 0.236,
        },
      },
    ],
    envelopes: [
      {
        target: "operator:operator-2:amplitude",
        type: "Punch",
        speed: 0.841395,
        a: 1.421746,
        b: 1,
      },
      {
        target: "feedbackVolume",
        type: "Twang",
        speed: 0.25,
      },
    ],
    operators: [
      {
        ratio: 2,
        amplitude: 0.545172,
        carrier: true,
      },
      {
        amplitude: 0.466667,
      },
      {
        offset: 1.5,
        amplitude: 0.466667,
        invert: true,
      },
      {},
    ],
    connections: [
      {
        from: "operator-2",
        to: "operator-1",
      },
      {
        from: "operator-3",
        to: "operator-1",
      },
      {
        from: "operator-4",
        to: "operator-1",
      },
    ],
    feedback: [
      {
        from: "operator-1",
        to: "operator-1",
      },
    ],
    feedbackVolume: 0.13333333333333333,
  },
  yowie: {
    type: "FM (n-op)",
    attack: 0.0413,
    release: 0.125,
    effects: [
      {
        id: "effect-1",
        type: "Low Pass",
        parameters: {
          frequency: 2000,
          resonance: 4.949747468305833,
        },
      },
      {
        type: "Reverb",
      },
      {
        type: "Gain",
        parameters: {
          gain: 3.605,
        },
      },
    ],
    envelopes: [
      {
        target: "effect:effect-1:frequency",
        type: "Sine",
        speed: 2,
        a: 0,
        b: 1,
      },
      {
        target: "feedbackVolume",
        type: "Sine",
        a: 0,
        b: 1,
      },
    ],
    operators: [
      {
        ratio: 2,
        amplitude: 0.238345,
        carrier: true,
      },
      {
        ratio: 16,
        amplitude: 0.333333,
      },
      {
        amplitude: 0.333333,
      },
      {},
    ],
    connections: [
      {
        from: "operator-2",
        to: "operator-1",
      },
      {
        from: "operator-3",
        to: "operator-2",
      },
      {
        from: "operator-4",
        to: "operator-2",
      },
    ],
    feedback: [
      {
        from: "operator-1",
        to: "operator-1",
      },
    ],
    feedbackVolume: 0.8,
  },
  mouse: {
    type: "FM (n-op)",
    attack: 0.0263,
    release: -0.0625,
    transition: "slide in pattern",
    effects: [
      {
        type: "Reverb",
      },
      {
        type: "Vibrato",
        parameters: {
          rate: 6,
        },
      },
      {
        type: "Gain",
        parameters: {
          gain: 0.423,
        },
      },
    ],
    envelopes: [
      {
        type: "Note Size",
        a: 0,
        b: 1,
      },
      {
        target: "feedbackVolume",
        type: "Flare",
        speed: 8,
        a: 0,
        b: 1,
      },
    ],
    operators: [
      {
        ratio: 2,
        amplitude: 0.573062,
        carrier: true,
      },
      {
        ratio: 5,
        amplitude: 0.466464,
        fine: 4,
        carrier: true,
      },
      {
        fine: -7.3,
        carrier: true,
      },
      {
        fine: 9.1,
        carrier: true,
      },
    ],
    connections: [],
    feedback: [
      {
        from: "operator-1",
        to: "operator-1",
      },
      {
        from: "operator-2",
        to: "operator-2",
      },
    ],
    feedbackVolume: 0.3333333333333333,
  },
  gumdrop: {
    type: "FM (n-op)",
    attack: 0,
    release: -0.0625,
    effects: [
      {
        type: "EQ",
        parameters: {
          bandCount: 1,
          filterType: "lowpass",
          frequency: 8000,
          gain: 0,
        },
      },
      {
        type: "Reverb",
      },
      {
        type: "Gain",
        parameters: {
          gain: 1.41,
        },
      },
    ],
    envelopes: [
      {
        target: "none",
        type: "Note Size",
        a: 0,
        b: 1,
      },
      {
        target: "operator:operator-1:amplitude",
        type: "Punch",
        a: 2,
        b: 1,
      },
      {
        target: "operator:operator-2:amplitude",
        type: "Punch",
        a: 2,
        b: 1,
      },
      {
        target: "operator:operator-3:amplitude",
        type: "Punch",
        a: 2,
        b: 1,
      },
      {
        target: "operator:operator-4:amplitude",
        type: "Twang",
        speed: 1.686786,
      },
    ],
    operators: [
      {
        ratio: 2,
        amplitude: 0.317839,
        carrier: true,
      },
      {
        ratio: 4,
        amplitude: 0.317655,
        fine: 4,
        carrier: true,
      },
      {
        ratio: 7,
        amplitude: 0.318174,
        fine: -7.3,
        carrier: true,
      },
      {
        amplitude: 0.666667,
        fine: -7.3,
      },
    ],
    connections: [
      {
        from: "operator-4",
        to: "operator-1",
      },
      {
        from: "operator-4",
        to: "operator-2",
      },
      {
        from: "operator-4",
        to: "operator-3",
      },
    ],
    feedback: [
      {
        from: "operator-1",
        to: "operator-1",
      },
      {
        from: "operator-2",
        to: "operator-2",
      },
      {
        from: "operator-3",
        to: "operator-3",
      },
    ],
  },
  "echo drop": {
    type: "FM (n-op)",
    attack: 0,
    release: -0.0625,
    effects: [
      {
        id: "effect-1",
        type: "Low Pass",
        parameters: {
          frequency: 2828.42712474619,
          resonance: Math.SQRT2,
        },
      },
      {
        type: "Reverb",
      },
      {
        type: "Chorus",
      },
      {
        type: "Gain",
        parameters: {
          gain: 4.017,
        },
      },
    ],
    envelopes: [
      {
        target: "effect:effect-1:frequency",
        type: "Punch",
        a: 2,
        b: 1,
      },
      {
        target: "operator:operator-4:amplitude",
        type: "Swell",
        speed: 2.15955,
        a: 0,
        b: 1,
        curve: 0.794328,
      },
    ],
    operators: [
      {
        ratio: 2,
        offset: -1.3,
        amplitude: 0.276917,
        invert: true,
        carrier: true,
      },
      {
        offset: 1.5,
        amplitude: 0.333333,
        invert: true,
      },
      {
        ratio: 11,
        amplitude: 0.133333,
      },
      {
        ratio: 16,
        amplitude: 0.333333,
      },
    ],
    connections: [
      {
        from: "operator-2",
        to: "operator-1",
      },
      {
        from: "operator-3",
        to: "operator-1",
      },
      {
        from: "operator-4",
        to: "operator-3",
      },
    ],
    feedback: [
      {
        from: "operator-1",
        to: "operator-1",
      },
    ],
    feedbackVolume: 0.13333333333333333,
  },
  "dark choir": {
    type: "spectrum",
    attack: 0.0263,
    release: -0.0625,
    effects: [
      {
        id: "effect-1",
        type: "Low Pass",
        parameters: {
          frequency: 4000,
          resonance: 2.121320343559643,
        },
      },
      {
        type: "Reverb",
      },
    ],
    envelopes: [
      {
        target: "effect:effect-1:frequency",
        type: "Swell",
        speed: 32,
        a: 0,
        b: 1,
      },
    ],
    spectrum: [
      0.43, 0.14, 0.14, 0.14, 0.14, 0.14, 0.14, 1, 0.14, 0.14, 0.14, 0.57, 0.14, 0.14, 1, 0.14,
      0.43, 0.14, 0.43, 0.14, 0.14, 0.43, 0.14, 0.29, 0.14, 0.29, 0.14, 0.14, 0.29, 0,
    ],
  },
  trumpet: {
    type: "FM (n-op)",
    attack: 0.0263,
    release: -0.0625,
    effects: [
      {
        type: "EQ",
        parameters: {
          bandCount: 1,
          filterType: "lowpass",
          frequency: 2828.42712474619,
          gain: 0,
        },
      },
      {
        type: "Reverb",
      },
      {
        type: "Gain",
        parameters: {
          gain: 6.649,
        },
      },
    ],
    envelopes: [
      {
        target: "operator:operator-3:amplitude",
        type: "Flare",
        speed: 46.747313,
        a: 0,
        b: 1,
        curve: 9.261187,
      },
      {
        target: "feedbackVolume",
        type: "Swell",
        speed: 32,
        a: 0,
        b: 1,
      },
    ],
    operators: [
      {
        amplitude: 0.360727,
        carrier: true,
      },
      {
        amplitude: 0.533333,
      },
      {
        amplitude: 0.333333,
      },
      {},
    ],
    connections: [
      {
        from: "operator-2",
        to: "operator-1",
      },
      {
        from: "operator-3",
        to: "operator-1",
      },
      {
        from: "operator-4",
        to: "operator-1",
      },
    ],
    feedback: [
      {
        from: "operator-1",
        to: "operator-1",
      },
    ],
    feedbackVolume: 0.6,
  },
  trombone: {
    type: "FM (n-op)",
    attack: 0.0263,
    release: -0.0625,
    effects: [
      {
        type: "EQ",
        parameters: {
          bandCount: 1,
          filterType: "lowpass",
          frequency: 2000,
          gain: 0,
        },
      },
      {
        type: "Reverb",
      },
      {
        type: "Gain",
        parameters: {
          gain: 8.958,
        },
      },
    ],
    envelopes: [
      {
        target: "feedbackVolume",
        type: "Swell",
        speed: 32,
        a: 0,
        b: 1,
      },
    ],
    operators: [
      {
        amplitude: 0.448319,
        carrier: true,
      },
      {
        amplitude: 0.533333,
      },
      {},
      {},
    ],
    connections: [
      {
        from: "operator-2",
        to: "operator-1",
      },
      {
        from: "operator-3",
        to: "operator-1",
      },
      {
        from: "operator-4",
        to: "operator-1",
      },
    ],
    feedback: [
      {
        from: "operator-2",
        to: "operator-2",
      },
    ],
    feedbackVolume: 0.4666666666666667,
  },
  tuba: {
    type: "FM (n-op)",
    attack: 0.0263,
    release: -0.0625,
    effects: [
      {
        type: "EQ",
        parameters: {
          bandCount: 1,
          filterType: "lowpass",
          frequency: 2000,
          gain: 0,
        },
      },
      {
        type: "Reverb",
      },
      {
        type: "Gain",
        parameters: {
          gain: 6.536,
        },
      },
    ],
    envelopes: [
      {
        target: "feedbackVolume",
        type: "Swell",
        speed: 32,
        a: 0,
        b: 1,
      },
    ],
    operators: [
      {
        amplitude: 0.477033,
        carrier: true,
      },
      {
        amplitude: 0.4,
      },
      {},
      {},
    ],
    connections: [
      {
        from: "operator-2",
        to: "operator-1",
      },
      {
        from: "operator-3",
        to: "operator-1",
      },
      {
        from: "operator-4",
        to: "operator-1",
      },
    ],
    feedback: [
      {
        from: "operator-2",
        to: "operator-2",
      },
    ],
    feedbackVolume: 0.5333333333333333,
  },
  "muted trumpet": {
    type: "FM (n-op)",
    attack: 0.0263,
    release: -0.0625,
    effects: [
      {
        type: "EQ",
        parameters: {
          bandCount: 2,
          filterType: "lowpass",
          frequency: 8000,
          gain: 9.03081657143897,
          band1Type: "peaking",
          band1Frequency: 4000,
          band1Gain: 9.03081657143897,
        },
      },
      {
        id: "effect-2",
        type: "Low Pass",
        parameters: {
          frequency: 3363.59,
          resonance: Math.SQRT1_2,
        },
      },
      {
        type: "Reverb",
      },
      {
        type: "Gain",
        parameters: {
          gain: 4.849,
        },
      },
    ],
    envelopes: [
      {
        target: "effect:effect-2:frequency",
        type: "Swell",
        speed: 32,
        a: 0,
        b: 1,
      },
      {
        target: "operator:operator-4:amplitude",
        type: "Swell",
        speed: 34.552805,
        a: 0,
        b: 1,
        curve: 0.630957,
      },
      {
        target: "feedbackVolume",
        type: "Flare",
        speed: 8,
        a: 0,
        b: 1,
      },
    ],
    operators: [
      {
        amplitude: 0.308747,
        carrier: true,
      },
      {
        amplitude: 0.333333,
      },
      {
        ratio: 9,
        amplitude: 0.333333,
      },
      {
        ratio: 13,
        amplitude: 0.466667,
      },
    ],
    connections: [
      {
        from: "operator-2",
        to: "operator-1",
      },
      {
        from: "operator-3",
        to: "operator-1",
      },
      {
        from: "operator-4",
        to: "operator-3",
      },
    ],
    feedback: [
      {
        from: "operator-1",
        to: "operator-1",
      },
    ],
    feedbackVolume: 0.3333333333333333,
  },
  "french horn": {
    type: "FM (n-op)",
    attack: 0.0263,
    release: -0.0625,
    effects: [
      {
        type: "EQ",
        parameters: {
          bandCount: 2,
          filterType: "lowpass",
          frequency: 4000,
          gain: 0,
          band1Type: "peaking",
          band1Frequency: 2378.41,
          band1Gain: 9.03081657143897,
        },
      },
      {
        type: "Reverb",
      },
      {
        type: "Gain",
        parameters: {
          gain: 3.41,
        },
      },
    ],
    envelopes: [
      {
        target: "operator:operator-3:amplitude",
        type: "Swell",
        speed: 37.309261,
        a: 0,
        b: 1,
        curve: 0.584341,
      },
      {
        target: "operator:operator-4:amplitude",
        type: "Flare",
        speed: 46.747313,
        a: 0,
        b: 1,
        curve: 10,
      },
      {
        target: "feedbackVolume",
        type: "Swell",
        speed: 32,
        a: 0,
        b: 1,
      },
    ],
    operators: [
      {
        amplitude: 0.400309,
        carrier: true,
      },
      {
        amplitude: 0.218432,
        fine: 4,
        carrier: true,
      },
      {
        amplitude: 0.666667,
      },
      {
        offset: 1.5,
        amplitude: 0.533333,
        fine: 4,
        invert: true,
      },
    ],
    connections: [
      {
        from: "operator-3",
        to: "operator-1",
      },
      {
        from: "operator-4",
        to: "operator-2",
      },
    ],
    feedback: [
      {
        from: "operator-1",
        to: "operator-1",
      },
      {
        from: "operator-2",
        to: "operator-2",
      },
    ],
    feedbackVolume: 0.2,
  },
  "brass section": {
    type: "FM (n-op)",
    attack: 0.0263,
    release: -0.0625,
    effects: [
      {
        id: "effect-1",
        type: "Low Pass",
        parameters: {
          frequency: 2828.42712474619,
          resonance: Math.SQRT2,
        },
      },
      {
        type: "Reverb",
      },
      {
        type: "Gain",
        parameters: {
          gain: 5.499,
        },
      },
    ],
    envelopes: [
      {
        target: "effect:effect-1:frequency",
        type: "Punch",
        a: 2,
        b: 1,
      },
      {
        target: "operator:operator-3:amplitude",
        type: "Swell",
        speed: 37.309261,
        a: 0,
        b: 1,
        curve: 0.584341,
      },
      {
        target: "operator:operator-4:amplitude",
        type: "Swell",
        speed: 37.309261,
        a: 0,
        b: 1,
        curve: 0.584341,
      },
      {
        target: "feedbackVolume",
        type: "Swell",
        speed: 32,
        a: 0,
        b: 1,
      },
    ],
    operators: [
      {
        amplitude: 0.301157,
        carrier: true,
      },
      {
        amplitude: 0.200404,
        fine: 4,
        carrier: true,
      },
      {
        amplitude: 0.666667,
      },
      {
        offset: 1.5,
        amplitude: 0.666667,
        fine: 4,
        invert: true,
      },
    ],
    connections: [
      {
        from: "operator-3",
        to: "operator-1",
      },
      {
        from: "operator-4",
        to: "operator-2",
      },
    ],
    feedback: [
      {
        from: "operator-1",
        to: "operator-1",
      },
      {
        from: "operator-2",
        to: "operator-2",
      },
    ],
    feedbackVolume: 0.4,
  },
  "brass synth 1": {
    type: "FM (n-op)",
    attack: 0.0263,
    release: -0.0625,
    effects: [
      {
        type: "EQ",
        parameters: {
          bandCount: 1,
          filterType: "lowpass",
          frequency: 4000,
          gain: 0,
        },
      },
      {
        type: "Reverb",
      },
      {
        type: "Gain",
        parameters: {
          gain: 1.1,
        },
      },
    ],
    envelopes: [
      {
        target: "operator:operator-3:amplitude",
        type: "Flare",
        speed: 186.989252,
        a: 0,
        b: 1,
        curve: 10,
      },
      {
        target: "operator:operator-4:amplitude",
        type: "Flare",
        speed: 46.747313,
        a: 0,
        b: 1,
        curve: 10,
      },
      {
        target: "feedbackVolume",
        type: "Swell",
        speed: 32,
        a: 0,
        b: 1,
      },
    ],
    operators: [
      {
        amplitude: 0.276559,
        carrier: true,
      },
      {
        amplitude: 0.276399,
        fine: 4,
        carrier: true,
      },
      {
        amplitude: 0.8,
      },
      {
        offset: 1.5,
        amplitude: 0.533333,
        fine: 4,
        invert: true,
      },
    ],
    connections: [
      {
        from: "operator-3",
        to: "operator-1",
      },
      {
        from: "operator-4",
        to: "operator-2",
      },
    ],
    feedback: [
      {
        from: "operator-1",
        to: "operator-1",
      },
      {
        from: "operator-2",
        to: "operator-2",
      },
    ],
    feedbackVolume: 0.7333333333333333,
  },
  "brass synth 2": {
    type: "FM (n-op)",
    attack: 0.0263,
    release: -0.0625,
    effects: [
      {
        id: "effect-1",
        type: "Low Pass",
        parameters: {
          frequency: 4000,
          resonance: 2.8284271247461903,
        },
      },
      {
        type: "Reverb",
      },
      {
        type: "Gain",
        parameters: {
          gain: 2.135,
        },
      },
    ],
    envelopes: [
      {
        target: "effect:effect-1:frequency",
        type: "Twang",
        speed: 0.25,
      },
      {
        target: "operator:operator-3:amplitude",
        type: "Flare",
        speed: 186.989252,
        a: 0,
        b: 1,
        curve: 10,
      },
      {
        target: "operator:operator-4:amplitude",
        type: "Flare",
        speed: 186.989252,
        a: 0,
        b: 1,
        curve: 10,
      },
      {
        target: "feedbackVolume",
        type: "Swell",
        speed: 32,
        a: 0,
        b: 1,
      },
    ],
    operators: [
      {
        amplitude: 0.352719,
        carrier: true,
      },
      {
        amplitude: 0.352515,
        fine: 4,
        carrier: true,
      },
      {
        amplitude: 0.666667,
      },
      {
        offset: 1.5,
        amplitude: 0.466667,
        fine: 4,
        invert: true,
      },
    ],
    connections: [
      {
        from: "operator-3",
        to: "operator-1",
      },
      {
        from: "operator-4",
        to: "operator-2",
      },
    ],
    feedback: [
      {
        from: "operator-1",
        to: "operator-1",
      },
      {
        from: "operator-2",
        to: "operator-2",
      },
    ],
    feedbackVolume: 0.6,
  },
  "pulse brass": {
    type: "pulse width",
    attack: 0.0263,
    release: -0.0625,
    effects: [
      {
        id: "effect-1",
        type: "Low Pass",
        parameters: {
          frequency: 4000,
          resonance: 2.121320343559643,
        },
      },
      {
        type: "Reverb",
      },
    ],
    envelopes: [
      {
        target: "effect:effect-1:frequency",
        type: "Swell",
        speed: 32,
        a: 0,
        b: 1,
      },
      {
        target: "pulseWidth",
        type: "Flare",
        speed: 2,
        a: 0,
        b: 1,
      },
    ],
  },
  "soprano sax": {
    type: "FM (n-op)",
    attack: 0.0263,
    release: -0.0625,
    effects: [
      {
        type: "EQ",
        parameters: {
          bandCount: 1,
          filterType: "lowpass",
          frequency: 2000,
          gain: 0,
        },
      },
      {
        type: "Reverb",
      },
      {
        type: "Gain",
        parameters: {
          gain: 6.441,
        },
      },
    ],
    envelopes: [
      {
        target: "operator:operator-2:amplitude",
        type: "Swell",
        speed: 34.552805,
        a: 0,
        b: 1,
        curve: 0.857696,
      },
      {
        target: "operator:operator-4:amplitude",
        type: "Punch",
        speed: 0.891251,
        a: 1.56861,
        b: 1,
      },
      {
        target: "feedbackVolume",
        type: "Swell",
        speed: 32,
        a: 0,
        b: 1,
      },
    ],
    operators: [
      {
        amplitude: 0.32884,
        carrier: true,
      },
      {
        ratio: 4,
        amplitude: 0.266667,
      },
      {
        amplitude: 0.466667,
      },
      {
        ratio: 5,
        amplitude: 0.266667,
      },
    ],
    connections: [
      {
        from: "operator-2",
        to: "operator-1",
      },
      {
        from: "operator-3",
        to: "operator-2",
      },
      {
        from: "operator-4",
        to: "operator-3",
      },
    ],
    feedback: [
      {
        from: "operator-4",
        to: "operator-4",
      },
    ],
    feedbackVolume: 0.3333333333333333,
  },
  "alto sax": {
    type: "FM (n-op)",
    attack: 0.0263,
    release: -0.0625,
    effects: [
      {
        type: "EQ",
        parameters: {
          bandCount: 1,
          filterType: "lowpass",
          frequency: 2000,
          gain: 0,
        },
      },
      {
        type: "Reverb",
      },
      {
        type: "Gain",
        parameters: {
          gain: 8.735,
        },
      },
    ],
    envelopes: [
      {
        target: "operator:operator-3:amplitude",
        type: "Swell",
        speed: 34.552805,
        a: 0,
        b: 1,
        curve: 0.681292,
      },
      {
        target: "feedbackVolume",
        type: "Punch",
        a: 2,
        b: 1,
      },
    ],
    operators: [
      {
        amplitude: 0.245096,
        carrier: true,
      },
      {
        amplitude: 0.4,
      },
      {
        ratio: 4,
        amplitude: 0.4,
      },
      {
        amplitude: 0.8,
      },
    ],
    connections: [
      {
        from: "operator-2",
        to: "operator-1",
      },
      {
        from: "operator-3",
        to: "operator-1",
      },
      {
        from: "operator-4",
        to: "operator-3",
      },
    ],
    feedback: [
      {
        from: "operator-1",
        to: "operator-1",
      },
    ],
    feedbackVolume: 0.26666666666666666,
  },
  "tenor sax": {
    type: "FM (n-op)",
    attack: 0.0263,
    release: -0.0625,
    effects: [
      {
        type: "EQ",
        parameters: {
          bandCount: 1,
          filterType: "lowpass",
          frequency: 2828.42712474619,
          gain: 0,
        },
      },
      {
        type: "Reverb",
      },
      {
        type: "Gain",
        parameters: {
          gain: 6.955,
        },
      },
    ],
    envelopes: [
      {
        target: "feedbackVolume",
        type: "Swell",
        speed: 32,
        a: 0,
        b: 1,
      },
    ],
    operators: [
      {
        ratio: 2,
        amplitude: 0.275008,
        carrier: true,
      },
      {
        ratio: 3,
        amplitude: 0.466667,
      },
      {
        amplitude: 0.2,
      },
      {
        ratio: 8,
        amplitude: 0.2,
      },
    ],
    connections: [
      {
        from: "operator-2",
        to: "operator-1",
      },
      {
        from: "operator-3",
        to: "operator-2",
      },
      {
        from: "operator-4",
        to: "operator-3",
      },
    ],
    feedback: [
      {
        from: "operator-1",
        to: "operator-1",
      },
    ],
    feedbackVolume: 0.4,
  },
  "baritone sax": {
    type: "FM (n-op)",
    attack: 0.0263,
    release: -0.0625,
    effects: [
      {
        type: "EQ",
        parameters: {
          bandCount: 1,
          filterType: "lowpass",
          frequency: 2828.42712474619,
          gain: 0,
        },
      },
      {
        type: "Reverb",
      },
      {
        type: "Gain",
        parameters: {
          gain: 5.503,
        },
      },
    ],
    envelopes: [
      {
        target: "operator:operator-4:amplitude",
        type: "Punch",
        speed: 0.891251,
        a: 1.56861,
        b: 1,
      },
      {
        target: "feedbackVolume",
        type: "Swell",
        speed: 8,
        a: 0,
        b: 1,
      },
    ],
    operators: [
      {
        amplitude: 0.329971,
        carrier: true,
      },
      {
        ratio: 8,
        amplitude: 0.266667,
      },
      {
        ratio: 4,
        amplitude: 0.333333,
      },
      {
        amplitude: 0.266667,
      },
    ],
    connections: [
      {
        from: "operator-2",
        to: "operator-1",
      },
      {
        from: "operator-3",
        to: "operator-1",
      },
      {
        from: "operator-4",
        to: "operator-3",
      },
    ],
    feedback: [
      {
        from: "operator-1",
        to: "operator-1",
      },
    ],
    feedbackVolume: 0.13333333333333333,
  },
  "sax synth": {
    type: "FM (n-op)",
    attack: 0.0263,
    release: -0.0625,
    effects: [
      {
        type: "EQ",
        parameters: {
          bandCount: 1,
          filterType: "lowpass",
          frequency: 8000,
          gain: 0,
        },
      },
      {
        type: "Reverb",
      },
      {
        type: "Vibrato",
        parameters: {
          rate: 6,
        },
      },
      {
        type: "Gain",
        parameters: {
          gain: 1.406,
        },
      },
    ],
    operators: [
      {
        ratio: 4,
        amplitude: 0.317839,
        carrier: true,
      },
      {
        amplitude: 1,
      },
      {},
      {},
    ],
    connections: [
      {
        from: "operator-2",
        to: "operator-1",
      },
      {
        from: "operator-3",
        to: "operator-1",
      },
      {
        from: "operator-4",
        to: "operator-1",
      },
    ],
    feedback: [
      {
        from: "operator-1",
        to: "operator-1",
      },
      {
        from: "operator-2",
        to: "operator-2",
      },
    ],
    feedbackVolume: 0.26666666666666666,
  },
  shehnai: {
    type: "FM (n-op)",
    attack: 0.0263,
    release: -0.0625,
    effects: [
      {
        type: "EQ",
        parameters: {
          bandCount: 1,
          filterType: "lowpass",
          frequency: 8000,
          gain: 0,
        },
      },
      {
        type: "Reverb",
      },
      {
        type: "Vibrato",
        parameters: {
          rate: 6,
        },
      },
      {
        type: "Gain",
        parameters: {
          gain: 2.373,
        },
      },
    ],
    operators: [
      {
        ratio: 4,
        amplitude: 0.65815,
        carrier: true,
      },
      {
        amplitude: 0.533333,
      },
      {},
      {},
    ],
    connections: [
      {
        from: "operator-2",
        to: "operator-1",
      },
      {
        from: "operator-3",
        to: "operator-1",
      },
      {
        from: "operator-4",
        to: "operator-1",
      },
    ],
    feedback: [
      {
        from: "operator-1",
        to: "operator-1",
      },
    ],
    feedbackVolume: 0.2,
  },
  oboe: {
    type: "FM (n-op)",
    attack: 0.0413,
    release: 0.125,
    effects: [
      {
        id: "effect-1",
        type: "Low Pass",
        parameters: {
          frequency: 4000,
          resonance: Math.SQRT2,
        },
      },
      {
        type: "Reverb",
      },
      {
        type: "Gain",
        parameters: {
          gain: 2.883,
        },
      },
    ],
    envelopes: [
      {
        target: "effect:effect-1:frequency",
        type: "Swell",
        speed: 32,
        a: 0,
        b: 1,
      },
      {
        target: "feedbackVolume",
        type: "Sine",
        speed: 2,
        a: 0,
        b: 1,
      },
    ],
    operators: [
      {
        amplitude: 0.129421,
        carrier: true,
      },
      {
        ratio: 4,
        amplitude: 0.400202,
        fine: 4,
        carrier: true,
      },
      {
        amplitude: 0.4,
        fine: 4,
      },
      {
        ratio: 6,
        amplitude: 0.133333,
        fine: 4,
      },
    ],
    connections: [
      {
        from: "operator-3",
        to: "operator-2",
      },
      {
        from: "operator-4",
        to: "operator-2",
      },
    ],
    feedback: [
      {
        from: "operator-2",
        to: "operator-2",
      },
    ],
    feedbackVolume: 0.13333333333333333,
  },
  "english horn": {
    type: "FM (n-op)",
    attack: 0.0413,
    release: 0.125,
    effects: [
      {
        type: "EQ",
        parameters: {
          bandCount: 1,
          filterType: "lowpass",
          frequency: 2000,
          gain: 0,
        },
      },
      {
        type: "Reverb",
      },
      {
        type: "Gain",
        parameters: {
          gain: 9.93,
        },
      },
    ],
    envelopes: [
      {
        target: "operator:operator-3:amplitude",
        type: "Punch",
        speed: 0.841395,
        a: 1.386923,
        b: 1,
      },
    ],
    operators: [
      {
        ratio: 4,
        amplitude: 0.32286,
        carrier: true,
      },
      {
        ratio: 2,
        amplitude: 0.210777,
        fine: 4,
        carrier: true,
      },
      {
        amplitude: 0.533333,
        fine: 4,
      },
      {
        ratio: 8,
        amplitude: 0.266667,
        fine: 4,
      },
    ],
    connections: [
      {
        from: "operator-3",
        to: "operator-2",
      },
      {
        from: "operator-4",
        to: "operator-2",
      },
    ],
    feedback: [
      {
        from: "operator-2",
        to: "operator-2",
      },
    ],
    feedbackVolume: 0.13333333333333333,
  },
  bassoon: {
    type: "FM (n-op)",
    attack: 0.0263,
    release: -0.0625,
    effects: [
      {
        type: "EQ",
        parameters: {
          bandCount: 1,
          filterType: "lowpass",
          frequency: 707.1067811865476,
          gain: 0,
        },
      },
      {
        type: "Reverb",
      },
      {
        type: "Gain",
        parameters: {
          gain: 12.713,
        },
      },
    ],
    envelopes: [
      {
        target: "operator:operator-3:amplitude",
        type: "Swell",
        speed: 34.552805,
        a: 0,
        b: 1,
        curve: 0.681292,
      },
    ],
    operators: [
      {
        ratio: 2,
        amplitude: 0.268009,
        carrier: true,
      },
      {
        amplitude: 0.4,
      },
      {
        ratio: 6,
        amplitude: 0.4,
      },
      {},
    ],
    connections: [
      {
        from: "operator-2",
        to: "operator-1",
      },
      {
        from: "operator-3",
        to: "operator-1",
      },
      {
        from: "operator-4",
        to: "operator-3",
      },
    ],
    feedback: [
      {
        from: "operator-1",
        to: "operator-1",
      },
    ],
    feedbackVolume: 0.13333333333333333,
  },
  clarinet: {
    type: "harmonics",
    attack: 0.0263,
    release: -0.0625,
    effects: [
      {
        type: "EQ",
        parameters: {
          bandCount: 1,
          filterType: "lowpass",
          frequency: 1414.213562373095,
          gain: 0,
        },
      },
      {
        type: "Reverb",
      },
    ],
    harmonics: [
      1, 0.43, 0.86, 0.57, 0.86, 0.71, 0.86, 0.71, 0.71, 0.71, 0.71, 0.71, 0.71, 0.43, 0.71, 0.71,
      0.57, 0.57, 0.57, 0.57, 0.57, 0.57, 0.43, 0.43, 0.43, 0.29, 0.14, 0,
    ],
  },
  harmonica: {
    type: "FM (n-op)",
    attack: 0.0263,
    release: -0.0625,
    effects: [
      {
        id: "effect-1",
        type: "Low Pass",
        parameters: {
          frequency: 5656.8542494923795,
          resonance: 2.121320343559643,
        },
      },
      {
        type: "Reverb",
      },
      {
        type: "Gain",
        parameters: {
          gain: 1.953,
        },
      },
    ],
    envelopes: [
      {
        target: "effect:effect-1:frequency",
        type: "Swell",
        speed: 32,
        a: 0,
        b: 1,
      },
      {
        target: "operator:operator-3:amplitude",
        type: "Twang",
        speed: 0.210349,
      },
      {
        target: "feedbackVolume",
        type: "Sine",
        speed: 2,
        a: 0,
        b: 1,
      },
    ],
    operators: [
      {
        ratio: 2,
        amplitude: 0.260624,
        carrier: true,
      },
      {
        amplitude: 1,
      },
      {
        ratio: 2,
        offset: -1.3,
        amplitude: 0.133333,
        invert: true,
      },
      {},
    ],
    connections: [
      {
        from: "operator-2",
        to: "operator-1",
      },
      {
        from: "operator-3",
        to: "operator-1",
      },
      {
        from: "operator-4",
        to: "operator-3",
      },
    ],
    feedback: [
      {
        from: "operator-1",
        to: "operator-1",
      },
    ],
    feedbackVolume: 0.6,
  },
  flute: {
    type: "FM (n-op)",
    attack: 0.0263,
    release: -0.0625,
    effects: [
      {
        type: "EQ",
        parameters: {
          bandCount: 1,
          filterType: "lowpass",
          frequency: 9513.66,
          gain: -6.020599913279624,
        },
      },
      {
        type: "Gain",
        parameters: {
          gain: 1.835,
        },
      },
    ],
    envelopes: [
      {
        target: "operator:operator-4:amplitude",
        type: "Punch",
        speed: 0.944061,
        a: 1.84368,
        b: 1,
      },
      {
        target: "feedbackVolume",
        type: "Decay",
        speed: 1.75,
      },
    ],
    operators: [
      {
        amplitude: 0.586416,
        carrier: true,
      },
      {
        ratio: 2,
        amplitude: 0.266667,
      },
      {
        amplitude: 0.2,
      },
      {
        offset: 1.5,
        amplitude: 0.066667,
        invert: true,
      },
    ],
    connections: [
      {
        from: "operator-2",
        to: "operator-1",
      },
      {
        from: "operator-3",
        to: "operator-1",
      },
      {
        from: "operator-4",
        to: "operator-1",
      },
    ],
    feedback: [
      {
        from: "operator-4",
        to: "operator-4",
      },
    ],
    feedbackVolume: 0.4666666666666667,
  },
  recorder: {
    type: "harmonics",
    attack: 0.0263,
    release: -0.0625,
    effects: [
      {
        id: "effect-1",
        type: "Low Pass",
        parameters: {
          frequency: 4000,
          resonance: 2.121320343559643,
        },
      },
      {
        type: "Reverb",
      },
    ],
    envelopes: [
      {
        target: "effect:effect-1:frequency",
        type: "Swell",
        speed: 8,
        a: 0,
        b: 1,
      },
    ],
    harmonics: [
      1, 0.43, 0.57, 0.43, 0.57, 0.43, 0.43, 0.43, 0.43, 0.43, 0.43, 0.43, 0.43, 0.29, 0.29, 0.29,
      0.29, 0.29, 0.29, 0.29, 0.14, 0.14, 0.14, 0.14, 0.14, 0.14, 0.14, 0,
    ],
  },
  whistle: {
    type: "harmonics",
    attack: 0.0263,
    release: -0.0625,
    effects: [
      {
        type: "EQ",
        parameters: {
          bandCount: 1,
          filterType: "lowpass",
          frequency: 2000,
          gain: 0,
        },
      },
      {
        type: "Reverb",
      },
      {
        type: "Chorus",
      },
      {
        type: "Vibrato",
        parameters: {
          rate: 6,
          delay: 0.5,
        },
      },
    ],
    harmonics: [1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  },
  ocarina: {
    type: "harmonics",
    attack: 0.0263,
    release: -0.0625,
    effects: [
      {
        type: "EQ",
        parameters: {
          bandCount: 1,
          filterType: "lowpass",
          frequency: 2828.42712474619,
          gain: 0,
        },
      },
      {
        type: "Reverb",
      },
    ],
    harmonics: [
      1, 0.14, 0.57, 0.14, 0.29, 0.14, 0.14, 0.14, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0,
      0, 0, 0, 0,
    ],
  },
  piccolo: {
    type: "FM (n-op)",
    attack: 0.0263,
    release: -0.0625,
    effects: [
      {
        type: "EQ",
        parameters: {
          bandCount: 1,
          filterType: "lowpass",
          frequency: 5656.8542494923795,
          gain: 0,
        },
      },
      {
        type: "Reverb",
      },
      {
        type: "Gain",
        parameters: {
          gain: 1.481,
        },
      },
    ],
    envelopes: [
      {
        target: "operator:operator-3:amplitude",
        type: "Punch",
        speed: 0.891251,
        a: 1.639526,
        b: 1,
      },
      {
        target: "operator:operator-4:amplitude",
        type: "Punch",
        speed: 0.841395,
        a: 1.510682,
        b: 1,
      },
      {
        target: "feedbackVolume",
        type: "Twang",
        speed: 4,
      },
    ],
    operators: [
      {
        amplitude: 0.389671,
        carrier: true,
      },
      {
        amplitude: 0.138892,
        fine: 4,
        carrier: true,
      },
      {
        ratio: 2,
        offset: -1.3,
        amplitude: 0.2,
        invert: true,
      },
      {
        offset: 1.5,
        amplitude: 0.333333,
        fine: 4,
        invert: true,
      },
    ],
    connections: [
      {
        from: "operator-3",
        to: "operator-1",
      },
      {
        from: "operator-4",
        to: "operator-2",
      },
    ],
    feedback: [
      {
        from: "operator-4",
        to: "operator-4",
      },
    ],
    feedbackVolume: 1,
  },
  shakuhachi: {
    type: "FM (n-op)",
    attack: 0.0263,
    release: -0.0625,
    effects: [
      {
        type: "EQ",
        parameters: {
          bandCount: 1,
          filterType: "lowpass",
          frequency: 4000,
          gain: 0,
        },
      },
      {
        type: "Reverb",
      },
      {
        type: "Chorus",
      },
      {
        type: "Vibrato",
        parameters: {
          rate: 6,
          delay: 0.5,
        },
      },
      {
        type: "Gain",
        parameters: {
          gain: 2.566,
        },
      },
    ],
    envelopes: [
      {
        target: "operator:operator-2:amplitude",
        type: "Punch",
        speed: 0.891251,
        a: 1.639526,
        b: 1,
      },
      {
        target: "operator:operator-3:amplitude",
        type: "Twang",
        speed: 2.831783,
      },
    ],
    operators: [
      {
        amplitude: 0.317839,
        carrier: true,
      },
      {
        ratio: 2,
        amplitude: 0.2,
      },
      {
        offset: 1.5,
        amplitude: 0.266667,
        invert: true,
      },
      {
        ratio: 20,
        amplitude: 1,
      },
    ],
    connections: [
      {
        from: "operator-2",
        to: "operator-1",
      },
      {
        from: "operator-3",
        to: "operator-1",
      },
      {
        from: "operator-4",
        to: "operator-3",
      },
    ],
    feedback: [
      {
        from: "operator-3",
        to: "operator-4",
      },
    ],
    feedbackVolume: 1,
  },
  "pan flute": {
    type: "spectrum",
    attack: 0.0125,
    release: -0.0625,
    effects: [
      {
        type: "EQ",
        parameters: {
          bandCount: 1,
          filterType: "lowpass",
          frequency: 9513.66,
          gain: 15.051570031120537,
        },
      },
      {
        id: "effect-2",
        type: "High Pass",
        parameters: {
          frequency: 4756.83,
          resonance: Math.SQRT1_2,
        },
      },
      {
        type: "Reverb",
      },
    ],
    envelopes: [
      {
        target: "effect:effect-2:frequency",
        type: "Twang",
        speed: 4,
      },
      {
        type: "Punch",
        a: 2,
        b: 1,
      },
    ],
    spectrum: [
      1, 0, 0, 0, 0, 0, 0, 0.14, 0, 0, 0, 0.71, 0, 0, 0.14, 0, 0.57, 0, 0.29, 0.14, 0.29, 0.14,
      0.14, 0.29, 0.14, 0.29, 0.14, 0.14, 0.29, 0.14,
    ],
  },
  "blown bottle": {
    type: "FM (n-op)",
    attack: 0.0413,
    release: 0.125,
    effects: [
      {
        type: "EQ",
        parameters: {
          bandCount: 1,
          filterType: "lowpass",
          frequency: 5656.8542494923795,
          gain: 0,
        },
      },
      {
        type: "Reverb",
      },
      {
        type: "Chorus",
      },
      {
        type: "Gain",
        parameters: {
          gain: 0.891,
        },
      },
    ],
    envelopes: [
      {
        target: "feedbackVolume",
        type: "Twang",
        speed: 4,
      },
    ],
    operators: [
      {
        amplitude: 0.775818,
        carrier: true,
      },
      {
        ratio: 3,
        amplitude: 0.056581,
        fine: 4,
        carrier: true,
      },
      {
        ratio: 6,
        amplitude: 0.023158,
        fine: -7.3,
        carrier: true,
      },
      {
        ratio: 11,
        amplitude: 0.023103,
        fine: 9.1,
        carrier: true,
      },
    ],
    connections: [],
    feedback: [
      {
        from: "operator-1",
        to: "operator-1",
      },
      {
        from: "operator-2",
        to: "operator-2",
      },
      {
        from: "operator-3",
        to: "operator-3",
      },
      {
        from: "operator-4",
        to: "operator-4",
      },
    ],
    feedbackVolume: 0.4666666666666667,
  },
  calliope: {
    type: "spectrum",
    attack: 0.0413,
    release: 0.125,
    effects: [
      {
        type: "EQ",
        parameters: {
          bandCount: 1,
          filterType: "lowpass",
          frequency: 5656.8542494923795,
          gain: 0,
        },
      },
      {
        type: "Reverb",
      },
    ],
    spectrum: [
      1, 0, 0, 0, 0, 0, 0, 0.86, 0, 0, 0, 0.71, 0, 0, 0.57, 0, 0.43, 0, 0.29, 0.14, 0.14, 0.29,
      0.14, 0.14, 0.14, 0.14, 0.14, 0.14, 0.14, 0.14,
    ],
  },
  chiffer: {
    type: "spectrum",
    attack: 0,
    release: -0.0625,
    effects: [
      {
        id: "effect-1",
        type: "Low Pass",
        parameters: {
          frequency: 2000,
          resonance: Math.SQRT2,
        },
      },
      {
        type: "Reverb",
      },
    ],
    envelopes: [
      {
        target: "effect:effect-1:frequency",
        type: "Punch",
        a: 2,
        b: 1,
      },
    ],
    spectrum: [
      0.86, 0, 0, 0, 0, 0, 0, 0.71, 0, 0, 0, 0.71, 0, 0, 0.57, 0, 0.57, 0, 0.43, 0.14, 0.14, 0.43,
      0.14, 0.29, 0.14, 0.29, 0.29, 0.29, 0.29, 0.14,
    ],
  },
  "breath noise": {
    type: "spectrum",
    attack: 0.0413,
    release: 0.25,
    chords: "strum",
    effects: [
      {
        id: "effect-1",
        type: "High Pass",
        parameters: {
          frequency: 840.9,
          resonance: Math.SQRT1_2,
        },
      },
      {
        id: "effect-2",
        type: "Low Pass",
        parameters: {
          frequency: 16_000,
          resonance: Math.SQRT1_2,
        },
      },
      {
        type: "Reverb",
      },
    ],
    envelopes: [
      {
        target: "effect:effect-1:frequency",
        type: "Twang",
        speed: 4,
      },
      {
        target: "effect:effect-2:frequency",
        type: "Twang",
        speed: 4,
      },
    ],
    spectrum: [
      0.71, 0, 0, 0, 0, 0, 0, 0.29, 0, 0, 0, 0.71, 0, 0, 0.29, 0, 1, 0.29, 0.14, 0.29, 1, 0.29, 1,
      0.14, 0.14, 0.71, 0, 0.29, 0, 0,
    ],
  },
  "new age pad": {
    type: "FM (n-op)",
    attack: 0,
    release: 1,
    effects: [
      {
        type: "Chorus",
      },
      {
        type: "Gain",
        parameters: {
          gain: -1.664,
        },
      },
    ],
    envelopes: [
      {
        target: "operator:operator-2:amplitude",
        type: "Swell",
        speed: 8.638201,
        a: 0,
        b: 1,
        curve: 0.857696,
      },
      {
        target: "operator:operator-3:amplitude",
        type: "Twang",
        speed: 0.187474,
      },
      {
        target: "feedbackVolume",
        type: "Swell",
        speed: 2,
        a: 0,
        b: 1,
      },
    ],
    operators: [
      {
        ratio: 2,
        amplitude: 0.541269,
        carrier: true,
      },
      {
        offset: 1.5,
        amplitude: 0.266667,
        invert: true,
      },
      {
        ratio: 6,
        amplitude: 0.2,
      },
      {
        ratio: 13,
        amplitude: 0.2,
      },
    ],
    connections: [
      {
        from: "operator-2",
        to: "operator-1",
      },
      {
        from: "operator-3",
        to: "operator-1",
      },
      {
        from: "operator-4",
        to: "operator-3",
      },
    ],
    feedback: [
      {
        from: "operator-1",
        to: "operator-1",
      },
      {
        from: "operator-2",
        to: "operator-2",
      },
    ],
    feedbackVolume: 0.2,
  },
  "warm pad": {
    type: "FM (n-op)",
    attack: 0.0575,
    release: 2,
    effects: [
      {
        id: "effect-1",
        type: "Low Pass",
        parameters: {
          frequency: 3363.59,
          resonance: Math.SQRT1_2,
        },
      },
      {
        type: "Chorus",
      },
      {
        type: "Gain",
        parameters: {
          gain: 3.93,
        },
      },
    ],
    envelopes: [
      {
        target: "effect:effect-1:frequency",
        type: "Swell",
        speed: 2,
        a: 0,
        b: 1,
      },
      {
        target: "operator:operator-2:amplitude",
        type: "Swell",
        speed: 34.552805,
        a: 0,
        b: 1,
        curve: 0.681292,
      },
    ],
    operators: [
      {
        amplitude: 0.501947,
        carrier: true,
      },
      {
        amplitude: 0.4,
      },
      {},
      {},
    ],
    connections: [
      {
        from: "operator-2",
        to: "operator-1",
      },
      {
        from: "operator-3",
        to: "operator-1",
      },
      {
        from: "operator-4",
        to: "operator-1",
      },
    ],
    feedback: [
      {
        from: "operator-1",
        to: "operator-1",
      },
    ],
    feedbackVolume: 0.4666666666666667,
  },
  "polysynth pad": {
    type: "chip wave",
    wave: "sawtooth",
    attack: 0,
    release: 1,
    effects: [
      {
        id: "effect-1",
        type: "Low Pass",
        parameters: {
          frequency: 2828.43,
          resonance: Math.SQRT1_2,
        },
      },
      {
        type: "Chorus",
      },
      {
        type: "Vibrato",
        parameters: {
          rate: 6,
          delay: 0.5,
        },
      },
      {
        type: "Unison",
        parameters: {
          cents: 9,
          spread: 50,
        },
      },
    ],
    envelopes: [
      {
        target: "effect:effect-1:frequency",
        type: "Twang",
        speed: 0.25,
      },
    ],
  },
  "space voice pad": {
    type: "FM (n-op)",
    attack: 0.0125,
    release: 1.5,
    effects: [
      {
        type: "EQ",
        parameters: {
          bandCount: 3,
          filterType: "lowpass",
          frequency: 6727.17,
          gain: 15.051570031120537,
          band1Type: "peaking",
          band1Frequency: 2828.43,
          band1Gain: 15.051570031120537,
          band2Type: "peaking",
          band2Frequency: 1414.21,
          band2Gain: -15.050354786458913,
        },
      },
      {
        type: "Chorus",
      },
      {
        type: "Gain",
        parameters: {
          gain: -0.929,
        },
      },
    ],
    envelopes: [
      {
        target: "operator:operator-4:amplitude",
        type: "Punch",
        speed: 0.891251,
        a: 1.728462,
        b: 1,
      },
      {
        target: "feedbackVolume",
        type: "Swell",
        speed: 8,
        a: 0,
        b: 1,
      },
    ],
    operators: [
      {
        amplitude: 0.299474,
        carrier: true,
      },
      {
        ratio: 2,
        amplitude: 0.189514,
        fine: 4,
        carrier: true,
      },
      {
        ratio: 3,
        amplitude: 0.148331,
        fine: -7.3,
        carrier: true,
      },
      {
        ratio: 11,
        amplitude: 0.133333,
        fine: -7.3,
      },
    ],
    connections: [
      {
        from: "operator-4",
        to: "operator-1",
      },
      {
        from: "operator-4",
        to: "operator-2",
      },
      {
        from: "operator-4",
        to: "operator-3",
      },
    ],
    feedback: [
      {
        from: "operator-1",
        to: "operator-1",
      },
      {
        from: "operator-2",
        to: "operator-2",
      },
      {
        from: "operator-3",
        to: "operator-3",
      },
      {
        from: "operator-4",
        to: "operator-4",
      },
    ],
    feedbackVolume: 0.3333333333333333,
  },
  "bowed glass pad": {
    type: "FM (n-op)",
    attack: 0.0575,
    release: 2,
    effects: [
      {
        id: "effect-1",
        type: "Low Pass",
        parameters: {
          frequency: 4756.83,
          resonance: Math.SQRT1_2,
        },
      },
      {
        type: "Gain",
        parameters: {
          gain: 3.789,
        },
      },
    ],
    envelopes: [
      {
        target: "effect:effect-1:frequency",
        type: "Twang",
        speed: 0.25,
      },
      {
        target: "operator:operator-3:amplitude",
        type: "Twang",
        speed: 0.132721,
      },
      {
        target: "operator:operator-4:amplitude",
        type: "Flare",
        speed: 11.686828,
        a: 0,
        b: 1,
        curve: 8.576959,
      },
    ],
    operators: [
      {
        amplitude: 0.246356,
        carrier: true,
      },
      {
        ratio: 2,
        amplitude: 0.376924,
        fine: 4,
        carrier: true,
      },
      {
        ratio: 3,
        amplitude: 0.466667,
      },
      {
        ratio: 7,
        amplitude: 0.266667,
        fine: 4,
      },
    ],
    connections: [
      {
        from: "operator-3",
        to: "operator-1",
      },
      {
        from: "operator-4",
        to: "operator-2",
      },
    ],
    feedback: [
      {
        from: "operator-1",
        to: "operator-1",
      },
      {
        from: "operator-2",
        to: "operator-2",
      },
    ],
  },
  "metallic pad": {
    type: "FM (n-op)",
    attack: 0.0125,
    release: 1.5,
    effects: [
      {
        id: "effect-1",
        type: "Low Pass",
        parameters: {
          frequency: 6727.17,
          resonance: Math.SQRT1_2,
        },
      },
      {
        type: "Gain",
        parameters: {
          gain: 2.53,
        },
      },
    ],
    envelopes: [
      {
        target: "effect:effect-1:frequency",
        type: "Twang",
        speed: 0.25,
      },
      {
        target: "operator:operator-3:amplitude",
        type: "Swell",
        speed: 8.638201,
        a: 0,
        b: 1,
        curve: 0.630957,
      },
      {
        target: "feedbackVolume",
        type: "Twang",
        speed: 0.25,
      },
    ],
    operators: [
      {
        amplitude: 0.374044,
        carrier: true,
      },
      {
        offset: 1.5,
        amplitude: 0.106617,
        fine: 4,
        invert: true,
        carrier: true,
      },
      {
        amplitude: 0.466667,
      },
      {
        ratio: 11,
        amplitude: 0.466667,
        fine: 4,
      },
    ],
    connections: [
      {
        from: "operator-3",
        to: "operator-1",
      },
      {
        from: "operator-4",
        to: "operator-2",
      },
    ],
    feedback: [
      {
        from: "operator-1",
        to: "operator-1",
      },
      {
        from: "operator-2",
        to: "operator-2",
      },
    ],
    feedbackVolume: 0.8666666666666667,
  },
  "sweep pad": {
    type: "chip wave",
    wave: "sawtooth",
    attack: 0.0575,
    release: 2,
    effects: [
      {
        id: "effect-1",
        type: "Low Pass",
        parameters: {
          frequency: 4000,
          resonance: Math.SQRT1_2,
        },
      },
      {
        type: "Chorus",
      },
      {
        type: "Unison",
        parameters: {
          cents: 4.5,
          spread: 50,
        },
      },
    ],
    envelopes: [
      {
        target: "effect:effect-1:frequency",
        type: "Flare",
        speed: 2,
        a: 0,
        b: 1,
      },
    ],
  },
  atmosphere: {
    type: "FM (n-op)",
    attack: 0,
    release: 1,
    effects: [
      {
        type: "EQ",
        parameters: {
          bandCount: 1,
          filterType: "lowpass",
          frequency: 4756.83,
          gain: 0,
        },
      },
      {
        type: "Reverb",
      },
      {
        type: "Chorus",
      },
      {
        type: "Gain",
        parameters: {
          gain: 3.634,
        },
      },
    ],
    envelopes: [
      {
        target: "operator:operator-2:amplitude",
        type: "Swell",
        speed: 2.331829,
        a: 0,
        b: 1,
        curve: 0.584341,
      },
      {
        target: "operator:operator-3:amplitude",
        type: "Twang",
        speed: 0.530884,
      },
      {
        target: "operator:operator-4:amplitude",
        type: "Twang",
        speed: 0.132721,
      },
    ],
    operators: [
      {
        amplitude: 0.31732,
        carrier: true,
      },
      {
        offset: 1.5,
        amplitude: 0.666667,
        invert: true,
      },
      {
        ratio: 3,
        amplitude: 0.466667,
      },
      {
        amplitude: 0.466667,
      },
    ],
    connections: [
      {
        from: "operator-2",
        to: "operator-1",
      },
      {
        from: "operator-3",
        to: "operator-1",
      },
      {
        from: "operator-4",
        to: "operator-1",
      },
    ],
    feedback: [
      {
        from: "operator-3",
        to: "operator-3",
      },
      {
        from: "operator-4",
        to: "operator-4",
      },
    ],
    feedbackVolume: 0.2,
  },
  brightness: {
    type: "picked string",
    attack: 0.0125,
    release: 1.5,
    sustain: 0.86,
    effects: [
      {
        type: "EQ",
        parameters: {
          bandCount: 1,
          filterType: "lowpass",
          frequency: 4756.83,
          gain: 6.020599913279624,
        },
      },
      {
        type: "Chorus",
      },
      {
        type: "Unison",
        parameters: {
          cents: 0,
          interval: 12,
          spread: 50,
        },
      },
    ],
    harmonics: [
      1, 0.86, 0.86, 0.86, 0.43, 0.57, 0.43, 0.71, 0.43, 0.43, 0.43, 0.57, 0.43, 0.43, 0.57, 0.71,
      0.57, 0.43, 0.29, 0.43, 0.57, 0.57, 0.43, 0.29, 0.29, 0.29, 0.29, 0.14,
    ],
  },
  goblins: {
    type: "FM (n-op)",
    attack: 0.0575,
    release: 2,
    effects: [
      {
        type: "EQ",
        parameters: {
          bandCount: 1,
          filterType: "peaking",
          frequency: 2828.43,
          gain: 21.072093171538487,
        },
      },
      {
        id: "effect-2",
        type: "Low Pass",
        parameters: {
          frequency: 1681.79,
          resonance: Math.SQRT1_2,
        },
      },
      {
        type: "Chorus",
      },
      {
        type: "Gain",
        parameters: {
          gain: 5.503,
        },
      },
    ],
    envelopes: [
      {
        target: "effect:effect-2:frequency",
        type: "Swell",
        speed: 8,
        a: 0,
        b: 1,
      },
      {
        target: "operator:operator-2:amplitude",
        type: "Swell",
        speed: 2.15955,
        a: 0,
        b: 1,
        curve: 0.794328,
      },
      {
        target: "operator:operator-3:amplitude",
        type: "Sine",
        speed: 4,
        a: 0,
        b: 1,
      },
      {
        target: "feedbackVolume",
        type: "Flare",
        speed: 2,
        a: 0,
        b: 1,
      },
    ],
    operators: [
      {
        amplitude: 0.395151,
        carrier: true,
      },
      {
        ratio: 4,
        amplitude: 0.333333,
      },
      {
        amplitude: 0.666667,
      },
      {},
    ],
    connections: [
      {
        from: "operator-2",
        to: "operator-1",
      },
      {
        from: "operator-3",
        to: "operator-2",
      },
      {
        from: "operator-4",
        to: "operator-3",
      },
    ],
    feedback: [
      {
        from: "operator-1",
        to: "operator-1",
      },
    ],
    feedbackVolume: 0.6666666666666666,
  },
  "sci-fi": {
    type: "FM (n-op)",
    attack: 0.0125,
    release: 1,
    effects: [
      {
        type: "EQ",
        parameters: {
          bandCount: 1,
          filterType: "peaking",
          frequency: 9513.66,
          gain: 9.03081657143897,
        },
      },
      {
        id: "effect-2",
        type: "Low Pass",
        parameters: {
          frequency: 6727.17,
          resonance: Math.SQRT1_2,
        },
      },
      {
        type: "Chorus",
      },
      {
        type: "Gain",
        parameters: {
          gain: 0.717,
        },
      },
    ],
    envelopes: [
      {
        target: "effect:effect-2:frequency",
        type: "Twang",
        speed: 0.25,
      },
      {
        target: "operator:operator-3:amplitude",
        type: "Twang",
        speed: 0.157739,
      },
      {
        target: "operator:operator-4:amplitude",
        type: "Sine",
        speed: 2,
        a: 0,
        b: 1,
      },
      {
        target: "feedbackVolume",
        type: "Twang",
        speed: 0.25,
      },
    ],
    operators: [
      {
        offset: 1.5,
        amplitude: 0.303562,
        invert: true,
        carrier: true,
      },
      {
        ratio: 2,
        amplitude: 0.161407,
        fine: 4,
        carrier: true,
      },
      {
        ratio: 5,
        amplitude: 0.333333,
        fine: 4,
      },
      {
        ratio: 11,
        amplitude: 0.533333,
        fine: 4,
      },
    ],
    connections: [
      {
        from: "operator-3",
        to: "operator-1",
      },
      {
        from: "operator-3",
        to: "operator-2",
      },
      {
        from: "operator-4",
        to: "operator-3",
      },
    ],
    feedback: [
      {
        from: "operator-1",
        to: "operator-1",
      },
      {
        from: "operator-2",
        to: "operator-2",
      },
      {
        from: "operator-3",
        to: "operator-3",
      },
      {
        from: "operator-4",
        to: "operator-4",
      },
    ],
    feedbackVolume: 0.5333333333333333,
  },
  "flutter pad": {
    type: "FM (n-op)",
    attack: 0,
    release: 1,
    effects: [
      {
        id: "effect-1",
        type: "Low Pass",
        parameters: {
          frequency: 4000,
          resonance: Math.SQRT1_2,
        },
      },
      {
        type: "Chorus",
      },
      {
        type: "Vibrato",
        parameters: {
          rate: 6,
          delay: 0.5,
        },
      },
      {
        type: "Gain",
        parameters: {
          gain: 1.325,
        },
      },
    ],
    envelopes: [
      {
        target: "effect:effect-1:frequency",
        type: "Twang",
        speed: 0.25,
      },
      {
        target: "operator:operator-3:amplitude",
        type: "Sine",
        speed: 4,
        a: 0,
        b: 1,
      },
      {
        target: "operator:operator-4:amplitude",
        type: "Punch",
        speed: 0.841395,
        a: 1.462471,
        b: 1,
      },
    ],
    operators: [
      {
        amplitude: 0.318282,
        carrier: true,
      },
      {
        ratio: 5,
        amplitude: 0.083734,
        fine: 4,
        carrier: true,
      },
      {
        ratio: 7,
        amplitude: 0.333333,
        fine: 4,
      },
      {
        offset: 1.5,
        amplitude: 0.4,
        fine: 4,
        invert: true,
      },
    ],
    connections: [
      {
        from: "operator-3",
        to: "operator-1",
      },
      {
        from: "operator-4",
        to: "operator-1",
      },
      {
        from: "operator-3",
        to: "operator-2",
      },
      {
        from: "operator-4",
        to: "operator-2",
      },
    ],
    feedback: [
      {
        from: "operator-1",
        to: "operator-1",
      },
      {
        from: "operator-2",
        to: "operator-2",
      },
      {
        from: "operator-3",
        to: "operator-3",
      },
    ],
    feedbackVolume: 0.6,
  },
  "feedback pad": {
    type: "FM (n-op)",
    attack: 0.0575,
    release: 2,
    effects: [
      {
        type: "EQ",
        parameters: {
          bandCount: 1,
          filterType: "peaking",
          frequency: 2378.41,
          gain: 18.06179973983887,
        },
      },
      {
        type: "Gain",
        parameters: {
          gain: -1.864,
        },
      },
    ],
    envelopes: [
      {
        target: "feedbackVolume",
        type: "Swell",
        speed: 8,
        a: 0,
        b: 1,
      },
    ],
    operators: [
      {
        amplitude: 0.317839,
        carrier: true,
      },
      {
        amplitude: 0.317655,
        fine: 4,
        carrier: true,
      },
      {
        amplitude: 0.318174,
        fine: -7.3,
        carrier: true,
      },
      {
        offset: 1.5,
        amplitude: 0.317422,
        fine: 9.1,
        invert: true,
        carrier: true,
      },
    ],
    connections: [],
    feedback: [
      {
        from: "operator-1",
        to: "operator-1",
      },
      {
        from: "operator-2",
        to: "operator-2",
      },
      {
        from: "operator-3",
        to: "operator-3",
      },
      {
        from: "operator-4",
        to: "operator-4",
      },
    ],
    feedbackVolume: 0.5333333333333333,
  },
  "supersaw pad": {
    type: "supersaw",
    attack: 0.0263,
    release: 0.5,
    effects: [
      {
        type: "EQ",
        parameters: {
          bandCount: 1,
          filterType: "lowpass",
          frequency: 8000,
          gain: -15.050354786458913,
        },
      },
      {
        type: "Reverb",
      },
    ],
    dynamism: 1,
    spread: 0.58,
  },
  "standard drumset": {
    type: "drumset",
    effects: [
      {
        type: "EQ",
        parameters: {
          bandCount: 1,
          filterType: "lowpass",
          frequency: 8000,
          gain: 0,
        },
      },
      {
        type: "Reverb",
      },
    ],
    drums: [
      {
        spectrum: [
          0.57, 0.71, 0.71, 0.86, 0.86, 0.86, 0.71, 0.71, 0.71, 0.71, 0.57, 0.57, 0.57, 0.57, 0.43,
          0.43, 0.43, 0.43, 0.29, 0.29, 0.29, 0.29, 0.29, 0.29, 0.29, 0.29, 0.29, 0.29, 0.29, 0.29,
        ],
        envelope: {
          type: "Twang",
          speed: 4,
        },
      },
      {
        spectrum: [
          0, 0, 0, 1, 0.71, 0.71, 0.57, 0.86, 0.57, 0.57, 0.57, 0.71, 0.43, 0.43, 0.57, 0.43, 0.43,
          0.43, 0.43, 0.43, 0.43, 0.43, 0.43, 0.43, 0.43, 0.43, 0.43, 0.43, 0.43, 0.43,
        ],
        envelope: {
          type: "Twang",
          speed: 4,
        },
      },
      {
        spectrum: [
          0, 0, 0, 0, 1, 0.57, 0.43, 0.43, 0.29, 0.57, 0.43, 0.29, 0.71, 0.43, 0.43, 0.43, 0.43,
          0.57, 0.43, 0.43, 0.43, 0.43, 0.43, 0.43, 0.43, 0.43, 0.29, 0.43, 0.43, 0.43,
        ],
        envelope: {
          type: "Twang",
          speed: 4,
        },
      },
      {
        spectrum: [
          0, 0, 0, 0, 0, 0.71, 0.57, 0.43, 0.43, 0.43, 0.57, 0.57, 0.43, 0.29, 0.57, 0.43, 0.43,
          0.43, 0.29, 0.43, 0.57, 0.43, 0.43, 0.43, 0.43, 0.43, 0.43, 0.29, 0.43, 0.43,
        ],
        envelope: {
          type: "Twang",
          speed: 4,
        },
      },
      {
        spectrum: [
          0, 0.14, 0.29, 0.43, 0.86, 0.71, 0.29, 0.43, 0.43, 0.43, 0.43, 0.29, 0.71, 0.29, 0.71,
          0.29, 0.43, 0.43, 0.43, 0.43, 0.57, 0.43, 0.43, 0.57, 0.43, 0.43, 0.43, 0.57, 0.57, 0.57,
        ],
        envelope: {
          type: "Decay",
          speed: 1.75,
        },
      },
      {
        spectrum: [
          0, 0, 0.14, 0.14, 0.14, 0.14, 0.29, 0.29, 0.29, 0.43, 0.43, 0.43, 0.57, 0.57, 0.57, 0.71,
          0.71, 0.71, 0.71, 0.71, 0.71, 0.71, 0.71, 0.57, 0.57, 0.57, 0.57, 0.43, 0.43, 0.43,
        ],
        envelope: {
          type: "Decay",
          speed: 2.5,
        },
      },
      {
        spectrum: [
          0.43, 0.43, 0.43, 0.71, 0.29, 0.29, 0.43, 0.43, 0.43, 0.29, 0.43, 0.43, 0.43, 0.29, 0.29,
          0.43, 0.43, 0.29, 0.29, 0.29, 0.57, 0.14, 0.57, 0.43, 0.43, 0.57, 0.43, 0.43, 0.57, 0.57,
        ],
        envelope: {
          type: "Twang",
          speed: 0.25,
        },
      },
      {
        spectrum: [
          0.29, 0.43, 0.43, 0.43, 0.43, 0.29, 0.29, 0.43, 0.29, 0.29, 0.43, 0.29, 0.14, 0.29, 0.43,
          0.29, 0.43, 0.29, 0.57, 0.29, 0.43, 0.57, 0.43, 0.71, 0.43, 0.71, 0.57, 0.57, 0.71, 0.71,
        ],
        envelope: {
          type: "Decay",
        },
      },
      {
        spectrum: [
          0.43, 0.29, 0.29, 0.43, 0.29, 0.29, 0.29, 0.57, 0.29, 0.29, 0.29, 0.57, 0.43, 0.43, 0.29,
          0.29, 0.57, 0.43, 0.43, 0.43, 0.71, 0.43, 0.43, 0.71, 0.57, 0.71, 0.71, 0.71, 0.71, 0.71,
        ],
        envelope: {
          type: "Twang",
          speed: 0.25,
        },
      },
      {
        spectrum: [
          0.57, 0.57, 0.57, 0.43, 0.57, 0.57, 0.43, 0.43, 0.57, 0.43, 0.43, 0.43, 0.71, 0.57, 0.43,
          0.57, 0.86, 0.71, 0.57, 0.86, 0.71, 0.57, 0.86, 1, 0.71, 0.86, 0.86, 0.86, 0.86, 0.86,
        ],
        envelope: {
          type: "Decay",
        },
      },
      {
        spectrum: [
          0, 0, 0.14, 0.14, 0.14, 0.14, 0.29, 0.29, 0.29, 0.43, 0.43, 0.43, 0.57, 0.57, 0.71, 0.71,
          0.86, 0.86, 1, 1, 1, 1, 1, 1, 1, 1, 0.86, 0.57, 0.29, 0,
        ],
        envelope: {
          type: "Flare",
          speed: 32,
          a: 0,
          b: 1,
        },
      },
      {
        spectrum: [
          0.14, 0.14, 0.14, 0.14, 0.29, 0.14, 0.14, 0.29, 0.14, 0.43, 0.14, 0.43, 0.57, 0.86, 0.57,
          0.57, 1, 0.57, 0.43, 0.43, 0.57, 1, 0.57, 0.43, 0.29, 0.14, 0, 0, 0, 0,
        ],
        envelope: {
          type: "Decay",
          speed: 1.75,
        },
      },
    ],
  },
  "steel pan": {
    type: "FM (n-op)",
    attack: 0,
    release: 0.5,
    effects: [
      {
        type: "EQ",
        parameters: {
          bandCount: 1,
          filterType: "highpass",
          frequency: 62.5,
          gain: -15.050354786458913,
        },
      },
      {
        id: "effect-2",
        type: "Low Pass",
        parameters: {
          frequency: 13_454.34,
          resonance: Math.SQRT1_2,
        },
      },
      {
        type: "Reverb",
      },
      {
        type: "Chorus",
        parameters: {
          amount: 67,
        },
      },
      {
        type: "Gain",
        parameters: {
          gain: -5.929,
        },
      },
    ],
    envelopes: [
      {
        target: "effect:effect-2:frequency",
        type: "Decay",
        speed: 1.75,
      },
      {
        target: "operator:operator-2:amplitude",
        type: "Flare",
        speed: 173.174248,
        a: 0,
        b: 1,
        curve: 6.812921,
      },
      {
        target: "operator:operator-3:amplitude",
        type: "Flare",
        speed: 46.747313,
        a: 0,
        b: 1,
        curve: 9.261187,
      },
      {
        target: "operator:operator-4:amplitude",
        type: "Swell",
        speed: 8.638201,
        a: 0,
        b: 1,
        curve: 0.857696,
      },
    ],
    operators: [
      {
        offset: 1.5,
        amplitude: 0.566422,
        invert: true,
        carrier: true,
      },
      {
        ratio: 7,
        amplitude: 0.2,
      },
      {
        ratio: 3,
        amplitude: 0.333333,
      },
      {
        ratio: 4,
        amplitude: 0.266667,
      },
    ],
    connections: [
      {
        from: "operator-2",
        to: "operator-1",
      },
      {
        from: "operator-3",
        to: "operator-1",
      },
      {
        from: "operator-4",
        to: "operator-3",
      },
    ],
    feedback: [
      {
        from: "operator-1",
        to: "operator-1",
      },
    ],
  },
  "steel pan synth": {
    type: "FM (n-op)",
    attack: 0,
    release: -0.0625,
    effects: [
      {
        id: "effect-1",
        type: "Low Pass",
        parameters: {
          frequency: 13_454.34,
          resonance: Math.SQRT1_2,
        },
      },
      {
        type: "Gain",
        parameters: {
          gain: 4.223,
        },
      },
    ],
    envelopes: [
      {
        target: "effect:effect-1:frequency",
        type: "Twang",
        speed: 4,
      },
      {
        target: "operator:operator-1:amplitude",
        type: "Note Size",
        a: 0,
        b: 1,
      },
      {
        target: "operator:operator-2:amplitude",
        type: "Note Size",
        a: 0,
        b: 1,
      },
      {
        target: "operator:operator-3:amplitude",
        type: "Flare",
        speed: 32,
        a: 0,
        b: 1,
      },
      {
        target: "operator:operator-4:amplitude",
        type: "Flare",
        speed: 43.293562,
        a: 0,
        b: 1,
        curve: 6.812921,
      },
      {
        target: "feedbackVolume",
        type: "Flare",
        speed: 32,
        a: 0,
        b: 1,
      },
    ],
    operators: [
      {
        offset: 1.5,
        amplitude: 0.256911,
        invert: true,
        carrier: true,
      },
      {
        ratio: 2,
        amplitude: 0.470284,
        fine: 4,
        carrier: true,
      },
      {
        ratio: 4,
        amplitude: 0.386257,
        fine: -7.3,
        carrier: true,
      },
      {
        offset: 1.5,
        amplitude: 0.2,
        fine: -7.3,
        invert: true,
      },
    ],
    connections: [
      {
        from: "operator-4",
        to: "operator-3",
      },
    ],
    feedback: [
      {
        from: "operator-1",
        to: "operator-1",
      },
    ],
    feedbackVolume: 0.3333333333333333,
  },
  timpani: {
    type: "spectrum",
    attack: 0,
    release: 1,
    effects: [
      {
        type: "EQ",
        parameters: {
          bandCount: 1,
          filterType: "peaking",
          frequency: 6727.17,
          gain: 15.051570031120537,
        },
      },
      {
        id: "effect-2",
        type: "Low Pass",
        parameters: {
          frequency: 19_027.31,
          resonance: Math.SQRT1_2,
        },
      },
      {
        type: "Reverb",
      },
      {
        id: "effect-4",
        type: "Pitch Shift",
        parameters: {
          interval: 12,
        },
      },
    ],
    envelopes: [
      {
        target: "effect:effect-2:frequency",
        type: "Twang",
        speed: 4,
      },
      {
        target: "effect:effect-4:interval",
        type: "Twang",
        speed: 4,
      },
    ],
    spectrum: [
      1, 0, 0, 0, 0.86, 0, 0, 0.71, 0, 0.14, 0.43, 0.14, 0.43, 0.43, 0, 0.29, 0.43, 0.29, 0.29,
      0.29, 0.43, 0.29, 0.43, 0.29, 0.43, 0.43, 0.43, 0.43, 0.43, 0.43,
    ],
  },
  "dark strike": {
    type: "spectrum",
    attack: 0,
    release: 1,
    effects: [
      {
        id: "effect-1",
        type: "Low Pass",
        parameters: {
          frequency: 4756.83,
          resonance: Math.SQRT1_2,
        },
      },
      {
        type: "Reverb",
      },
    ],
    envelopes: [
      {
        target: "effect:effect-1:frequency",
        type: "Twang",
      },
    ],
    spectrum: [
      0, 0, 0.14, 0.14, 0.14, 0.29, 0.29, 0.43, 0.43, 0.86, 0.43, 0.43, 0.43, 0.29, 0.86, 0.29,
      0.29, 0.29, 0.86, 0.29, 0.14, 0.14, 0.14, 0.14, 0, 0, 0, 0, 0, 0,
    ],
  },
  woodblock: {
    type: "spectrum",
    attack: 0,
    release: 1,
    chords: "strum",
    effects: [
      {
        id: "effect-1",
        type: "Low Pass",
        parameters: {
          frequency: 2828.42712474619,
          resonance: Math.SQRT2,
        },
      },
      {
        type: "Reverb",
      },
    ],
    envelopes: [
      {
        target: "effect:effect-1:frequency",
        type: "Twang",
        speed: 4,
      },
    ],
    spectrum: [
      0, 0.14, 0.29, 0.43, 0.43, 0.57, 0.86, 0.86, 0.71, 0.57, 0.57, 0.43, 0.43, 0.57, 0.86, 0.86,
      0.43, 0.43, 0.71, 0.57, 0.57, 0.57, 0.57, 0.57, 0.86, 0.86, 0.71, 0.71, 0.71, 0.71,
    ],
  },
  "taiko drum": {
    type: "spectrum",
    attack: 0,
    release: 1,
    chords: "strum",
    effects: [
      {
        id: "effect-1",
        type: "Low Pass",
        parameters: {
          frequency: 2828.42712474619,
          resonance: 2.121320343559643,
        },
      },
      {
        type: "Reverb",
      },
    ],
    envelopes: [
      {
        target: "effect:effect-1:frequency",
        type: "Twang",
        speed: 4,
      },
    ],
    spectrum: [
      0.71, 1, 1, 0.43, 0.43, 0.71, 0.71, 0.43, 0.43, 0.43, 0.43, 0.43, 0.43, 0.57, 0.29, 0.57,
      0.43, 0.57, 0.43, 0.43, 0.57, 0.43, 0.43, 0.43, 0.43, 0.43, 0.43, 0.43, 0.43, 0.43,
    ],
  },
  "melodic drum": {
    type: "spectrum",
    attack: 0,
    release: 1,
    chords: "strum",
    effects: [
      {
        id: "effect-1",
        type: "Low Pass",
        parameters: {
          frequency: 2828.42712474619,
          resonance: 2.8284271247461903,
        },
      },
      {
        type: "Reverb",
      },
    ],
    envelopes: [
      {
        target: "effect:effect-1:frequency",
        type: "Twang",
        speed: 4,
      },
    ],
    spectrum: [
      1, 0.71, 0.71, 0.57, 0.57, 0.43, 0.43, 0.71, 0.43, 0.43, 0.43, 0.57, 0.43, 0.43, 0.57, 0.43,
      0.43, 0.43, 0.43, 0.29, 0.29, 0.29, 0.29, 0.29, 0.29, 0.29, 0.29, 0.29, 0.29, 0.29,
    ],
  },
  "drum synth": {
    type: "spectrum",
    attack: 0,
    release: 1,
    effects: [
      {
        id: "effect-1",
        type: "Low Pass",
        parameters: {
          frequency: 4000,
          resonance: 2.8284271247461903,
        },
      },
      {
        type: "Reverb",
      },
    ],
    envelopes: [
      {
        target: "effect:effect-1:frequency",
        type: "Decay",
        speed: 2.5,
      },
    ],
    spectrum: [
      1, 0.86, 0.71, 0.57, 0.43, 0.29, 0.29, 0.29, 0.29, 0.29, 0.29, 0.29, 0.29, 0.29, 0.29, 0.29,
      0.29, 0.29, 0.29, 0.29, 0.29, 0.29, 0.29, 0.29, 0.29, 0.29, 0.29, 0.29, 0.29, 0.29,
    ],
  },
  "tom-tom": {
    type: "spectrum",
    attack: 0,
    release: 1,
    chords: "strum",
    effects: [
      {
        id: "effect-1",
        type: "Low Pass",
        parameters: {
          frequency: 2000,
          resonance: Math.SQRT2,
        },
      },
      {
        type: "Reverb",
      },
    ],
    envelopes: [
      {
        target: "effect:effect-1:frequency",
        type: "Twang",
        speed: 4,
      },
    ],
    spectrum: [
      1, 0.29, 0.14, 0, 0, 0.86, 0.14, 0.43, 0.29, 0.86, 0.29, 0.14, 0.29, 0.57, 0.43, 0.43, 0.43,
      0.43, 0.57, 0.43, 0.43, 0.43, 0.29, 0.57, 0.43, 0.43, 0.43, 0.43, 0.43, 0.43,
    ],
  },
  "metal pipe": {
    type: "spectrum",
    attack: 0,
    release: 1,
    chords: "strum",
    effects: [
      {
        id: "effect-1",
        type: "Low Pass",
        parameters: {
          frequency: 8000,
          resonance: Math.SQRT2,
        },
      },
      {
        type: "Reverb",
      },
    ],
    envelopes: [
      {
        target: "effect:effect-1:frequency",
        type: "Twang",
      },
    ],
    spectrum: [
      0.29, 0.43, 0.86, 0.43, 0.43, 0.43, 0.43, 0.43, 1, 0.29, 0.14, 0.14, 1, 0.14, 0.14, 0, 0, 0,
      0, 0, 0.14, 0.29, 0.29, 0.14, 0, 0, 0.14, 0.29, 0, 0,
    ],
  },
  "synth kick": {
    type: "FM (n-op)",
    attack: 0,
    release: -0.125,
    effects: [
      {
        type: "Gain",
        parameters: {
          gain: 2.089,
        },
      },
    ],
    envelopes: [
      {
        target: "operator:operator-1:ratio",
        type: "Twang",
        speed: 4,
      },
      {
        type: "Twang",
      },
    ],
    operators: [
      {
        ratio: 8,
        amplitude: 1,
        carrier: true,
      },
      {},
      {},
      {},
    ],
    connections: [
      {
        from: "operator-2",
        to: "operator-1",
      },
      {
        from: "operator-3",
        to: "operator-1",
      },
      {
        from: "operator-4",
        to: "operator-1",
      },
    ],
    feedback: [
      {
        from: "operator-1",
        to: "operator-1",
      },
    ],
  },
  "guitar fret noise": {
    type: "spectrum",
    attack: 0.0125,
    release: -0.0625,
    effects: [
      {
        type: "EQ",
        parameters: {
          bandCount: 1,
          filterType: "highpass",
          frequency: 1000,
          gain: -15.050354786458913,
        },
      },
      {
        id: "effect-2",
        type: "Low Pass",
        parameters: {
          frequency: 6727.17,
          resonance: Math.SQRT1_2,
        },
      },
    ],
    envelopes: [
      {
        target: "effect:effect-2:frequency",
        type: "Flare",
        speed: 32,
        a: 0,
        b: 1,
      },
      {
        type: "Twang",
      },
    ],
    spectrum: [
      0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0.14, 0, 0, 0, 0.29, 0.14, 0, 0, 0.43, 0, 0.43, 0,
      0.71, 0.43, 0, 0.57, 0,
    ],
  },
  "fifth saw lead": {
    type: "chip wave",
    wave: "sawtooth",
    attack: 0,
    release: 1,
    effects: [
      {
        id: "effect-1",
        type: "Low Pass",
        parameters: {
          frequency: 2828.43,
          resonance: Math.SQRT1_2,
        },
      },
      {
        type: "Chorus",
        parameters: {
          amount: 67,
        },
      },
      {
        type: "Unison",
        parameters: {
          cents: 0,
          interval: 7,
          spread: 50,
        },
      },
    ],
    envelopes: [
      {
        target: "effect:effect-1:frequency",
        type: "Twang",
        speed: 0.25,
      },
    ],
  },
  "fifth swell": {
    type: "chip wave",
    wave: "sawtooth",
    attack: 0.0125,
    release: 1.5,
    effects: [
      {
        id: "effect-1",
        type: "Low Pass",
        parameters: {
          frequency: 2000,
          resonance: Math.SQRT1_2,
        },
      },
      {
        type: "Chorus",
      },
      {
        type: "Unison",
        parameters: {
          cents: 0,
          interval: 7,
          spread: 50,
        },
      },
    ],
    envelopes: [
      {
        target: "effect:effect-1:frequency",
        type: "Swell",
        speed: 2,
        a: 0,
        b: 1,
      },
    ],
  },
  soundtrack: {
    type: "chip wave",
    wave: "sawtooth",
    attack: 0.0413,
    release: 1.5,
    effects: [
      {
        id: "effect-1",
        type: "Low Pass",
        parameters: {
          frequency: 2378.41,
          resonance: Math.SQRT1_2,
        },
      },
      {
        type: "Chorus",
        parameters: {
          amount: 67,
        },
      },
      {
        type: "Unison",
        parameters: {
          cents: 0,
          interval: 7,
          spread: 50,
        },
      },
    ],
    envelopes: [
      {
        target: "effect:effect-1:frequency",
        type: "Flare",
        speed: 2,
        a: 0,
        b: 1,
      },
    ],
  },
  "reverse cymbal": {
    type: "spectrum",
    attack: 0.0263,
    release: -0.0625,
    effects: [
      {
        id: "effect-1",
        type: "Low Pass",
        parameters: {
          frequency: 4000,
          resonance: Math.SQRT2,
        },
      },
    ],
    envelopes: [
      {
        target: "effect:effect-1:frequency",
        type: "Swell",
        speed: 2,
        a: 0,
        b: 1,
      },
    ],
    spectrum: [
      0.29, 0.57, 0.57, 0.29, 0.57, 0.57, 0.29, 0.29, 0.43, 0.29, 0.29, 0.43, 0.29, 0.29, 0.57,
      0.57, 0.14, 0.57, 0.14, 0.57, 0.71, 0.71, 0.57, 0.86, 0.57, 1, 0.86, 0.86, 0.86, 0.86,
    ],
  },
  seashore: {
    type: "spectrum",
    attack: 0.0575,
    release: 2,
    effects: [
      {
        id: "effect-1",
        type: "Low Pass",
        parameters: {
          frequency: 2828.42712474619,
          resonance: Math.SQRT1_2,
        },
      },
      {
        type: "Reverb",
      },
    ],
    envelopes: [
      {
        target: "effect:effect-1:frequency",
        type: "Swell",
        speed: 2,
        a: 0,
        b: 1,
      },
    ],
    spectrum: [
      0.14, 0.14, 0.29, 0.29, 0.43, 0.43, 0.43, 0.57, 0.57, 0.57, 0.57, 0.57, 0.57, 0.71, 0.71,
      0.71, 0.71, 0.71, 0.71, 0.71, 0.71, 0.71, 0.71, 0.71, 0.71, 0.71, 0.71, 0.71, 0.71, 0.57,
    ],
  },
  "bird tweet": {
    type: "harmonics",
    attack: 0.0575,
    release: -0.125,
    chords: "strum",
    effects: [
      {
        type: "Reverb",
      },
      {
        type: "Vibrato",
        parameters: {
          cents: 50,
          rate: 6,
        },
      },
      {
        type: "Unison",
        parameters: {
          cents: 4.5,
          spread: 50,
        },
      },
    ],
    envelopes: [
      {
        type: "Decay",
        speed: 2.5,
      },
    ],
    harmonics: [0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  },
  "telephone ring": {
    type: "FM (n-op)",
    attack: 0.0125,
    release: -0.0625,
    effects: [
      {
        id: "effect-1",
        type: "Low Pass",
        parameters: {
          frequency: 5656.85,
          resonance: Math.SQRT1_2,
        },
      },
      {
        type: "Gain",
        parameters: {
          gain: 2.795,
        },
      },
    ],
    envelopes: [
      {
        target: "effect:effect-1:frequency",
        type: "Sine",
        speed: 4,
        a: 0,
        b: 1,
      },
      {
        target: "operator:operator-2:amplitude",
        type: "Sine",
        speed: 4,
        a: 0,
        b: 1,
      },
    ],
    operators: [
      {
        ratio: 2,
        amplitude: 0.529849,
        carrier: true,
      },
      {
        amplitude: 0.266667,
      },
      {
        ratio: 20,
        amplitude: 0.066667,
      },
      {},
    ],
    connections: [
      {
        from: "operator-2",
        to: "operator-1",
      },
      {
        from: "operator-3",
        to: "operator-1",
      },
      {
        from: "operator-4",
        to: "operator-1",
      },
    ],
    feedback: [
      {
        from: "operator-1",
        to: "operator-1",
      },
    ],
  },
  helicopter: {
    type: "spectrum",
    attack: 0,
    release: -0.020833333333333332,
    transition: "interrupt",
    chords: "arpeggio",
    effects: [
      {
        id: "effect-1",
        type: "Low Pass",
        parameters: {
          frequency: 1414.213562373095,
          resonance: Math.SQRT2,
        },
      },
      {
        type: "Reverb",
      },
    ],
    envelopes: [
      {
        target: "effect:effect-1:frequency",
        type: "Sine",
        speed: 4,
        a: 0,
        b: 1,
      },
    ],
    spectrum: [
      0.14, 0.43, 0.43, 0.57, 0.57, 0.57, 0.71, 0.71, 0.71, 0.71, 0.86, 0.86, 0.86, 0.86, 0.86,
      0.86, 0.86, 0.86, 0.86, 0.86, 0.86, 0.71, 0.71, 0.71, 0.71, 0.71, 0.71, 0.71, 0.57, 0.57,
    ],
  },
  applause: {
    type: "spectrum",
    attack: 0.0575,
    release: 2,
    effects: [
      {
        id: "effect-1",
        type: "Low Pass",
        parameters: {
          frequency: 2000,
          resonance: Math.SQRT2,
        },
      },
      {
        type: "Reverb",
      },
    ],
    envelopes: [
      {
        target: "effect:effect-1:frequency",
        type: "Swell",
        speed: 2,
        a: 0,
        b: 1,
      },
    ],
    spectrum: [
      0.14, 0.14, 0.29, 0.29, 0.29, 0.43, 0.43, 0.57, 0.71, 0.71, 0.86, 0.86, 0.86, 0.71, 0.71,
      0.57, 0.57, 0.57, 0.71, 0.86, 0.86, 0.86, 0.86, 0.86, 0.71, 0.71, 0.57, 0.57, 0.57, 0.57,
    ],
  },
  gunshot: {
    type: "spectrum",
    attack: 0,
    release: 1,
    chords: "strum",
    effects: [
      {
        id: "effect-1",
        type: "Low Pass",
        parameters: {
          frequency: 1414.213562373095,
          resonance: 2.121320343559643,
        },
      },
      {
        type: "Reverb",
      },
    ],
    envelopes: [
      {
        target: "effect:effect-1:frequency",
        type: "Twang",
        speed: 4,
      },
    ],
    spectrum: [
      0.14, 0.29, 0.43, 0.43, 0.57, 0.57, 0.57, 0.71, 0.71, 0.71, 0.86, 0.86, 0.86, 0.86, 0.86,
      0.86, 0.86, 0.86, 0.86, 0.86, 0.86, 0.71, 0.71, 0.71, 0.71, 0.57, 0.57, 0.57, 0.57, 0.43,
    ],
  },
  scoot: {
    type: "chip wave",
    wave: "double saw",
    attack: 0.0125,
    release: -0.0625,
    effects: [
      {
        id: "effect-1",
        type: "Low Pass",
        parameters: {
          frequency: 707.11,
          resonance: Math.SQRT1_2,
        },
      },
      {
        type: "Unison",
        parameters: {
          cents: 1.7999999999999998,
          spread: 50,
        },
      },
    ],
    envelopes: [
      {
        target: "effect:effect-1:frequency",
        type: "Flare",
        speed: 32,
        a: 0,
        b: 1,
      },
    ],
  },
  "buzz saw": {
    type: "FM (n-op)",
    attack: 0.0263,
    release: -0.0625,
    effects: [
      {
        type: "EQ",
        parameters: {
          bandCount: 1,
          filterType: "lowpass",
          frequency: 9513.66,
          gain: -6.020599913279624,
        },
      },
      {
        type: "Gain",
        parameters: {
          gain: 1.289,
        },
      },
    ],
    operators: [
      {
        ratio: 5,
        amplitude: 0.230859,
        carrier: true,
      },
      {
        amplitude: 0.666667,
      },
      {
        offset: 1.5,
        amplitude: 0.4,
        invert: true,
      },
      {
        ratio: 11,
        amplitude: 0.8,
      },
    ],
    connections: [
      {
        from: "operator-2",
        to: "operator-1",
      },
      {
        from: "operator-3",
        to: "operator-2",
      },
      {
        from: "operator-4",
        to: "operator-3",
      },
    ],
    feedback: [
      {
        from: "operator-1",
        to: "operator-1",
      },
    ],
    feedbackVolume: 0.26666666666666666,
  },
  mosquito: {
    type: "pulse width",
    attack: 0.0575,
    release: -0.125,
    effects: [
      {
        type: "EQ",
        parameters: {
          bandCount: 1,
          filterType: "lowpass",
          frequency: 2828.43,
          gain: 6.020599913279624,
        },
      },
      {
        type: "Vibrato",
        parameters: {
          rate: 6,
        },
      },
    ],
    envelopes: [
      {
        target: "pulseWidth",
        type: "Sine",
        a: 0,
        b: 1,
      },
    ],
    pulseWidth: 0.04,
  },
  breathing: {
    type: "spectrum",
    attack: 0,
    release: 1,
    effects: [
      {
        id: "effect-1",
        type: "Low Pass",
        parameters: {
          frequency: 2000,
          resonance: Math.SQRT2,
        },
      },
      {
        type: "Reverb",
      },
    ],
    envelopes: [
      {
        target: "effect:effect-1:frequency",
        type: "Swell",
        speed: 8,
        a: 0,
        b: 1,
      },
    ],
    spectrum: [
      0.14, 0.14, 0.14, 0.29, 0.29, 0.29, 0.29, 0.29, 0.43, 0.29, 0.29, 0.43, 0.43, 0.43, 0.29,
      0.29, 0.71, 0.43, 0.86, 0.86, 0.57, 1, 0.86, 0.86, 0.86, 0.86, 0.71, 0.86, 0.71, 0.57,
    ],
  },
  "klaxon synth": {
    type: "basic noise",
    noise: "buzz",
    attack: 0.0263,
    release: -0.0625,
    transition: "slide in pattern",
    effects: [
      {
        type: "EQ",
        parameters: {
          bandCount: 1,
          filterType: "lowpass",
          frequency: 2000,
          gain: 0,
        },
      },
      {
        type: "Reverb",
      },
    ],
  },
  theremin: {
    type: "harmonics",
    attack: 0.0263,
    release: -0.125,
    transition: "slide in pattern",
    effects: [
      {
        type: "EQ",
        parameters: {
          bandCount: 1,
          filterType: "lowpass",
          frequency: 8000,
          gain: -3.010383255120277,
        },
      },
      {
        type: "Reverb",
      },
      {
        type: "Vibrato",
        parameters: {
          cents: 50,
          rate: 6,
        },
      },
    ],
    harmonics: [
      1, 0.71, 0.57, 0.43, 0.29, 0.29, 0.14, 0.14, 0.14, 0.14, 0.14, 0.14, 0.14, 0, 0, 0, 0, 0, 0,
      0, 0, 0, 0, 0, 0, 0, 0, 0,
    ],
  },
  "sonar ping": {
    type: "spectrum",
    attack: 0.0125,
    release: 1.5,
    effects: [
      {
        id: "effect-1",
        type: "Low Pass",
        parameters: {
          frequency: 1681.79,
          resonance: Math.SQRT1_2,
        },
      },
      {
        type: "Reverb",
      },
    ],
    envelopes: [
      {
        target: "effect:effect-1:frequency",
        type: "Twang",
      },
    ],
    spectrum: [
      1, 0.43, 0.29, 0.29, 0.14, 0.14, 0.14, 0.14, 0.14, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0,
      0, 0, 0, 0, 0, 0, 0,
    ],
  },
};

export const PRESET_GROUPS: Record<string, string[]> = {
  Retro: [
    "square wave",
    "triangle wave",
    "square lead",
    "sawtooth lead 1",
    "sawtooth lead 2",
    "chip noise",
    "FM twang",
    "FM bass",
    "FM flute",
    "FM organ",
    "supersaw lead",
  ],
  Keyboard: [
    "grand piano",
    "bright piano",
    "electric grand",
    "honky-tonk piano",
    "electric piano 1",
    "electric piano 2",
    "harpsichord",
    "clavinet",
    "dulcimer",
  ],
  Idiophone: [
    "celesta",
    "glockenspiel",
    "music box 1",
    "music box 2",
    "vibraphone",
    "marimba",
    "kalimba",
    "xylophone",
    "tubular bell",
    "bell synth",
    "rain drop",
    "crystal",
    "tinkle bell",
    "agogo",
  ],
  Guitar: ["nylon guitar", "steel guitar", "jazz guitar", "clean guitar", "muted guitar"],
  "Picked Bass": [
    "acoustic bass",
    "fingered bass",
    "picked bass",
    "fretless bass",
    "slap bass 1",
    "slap bass 2",
    "bass synth 1",
    "bass synth 2",
    "bass & lead",
    "dubstep yoi yoi",
  ],
  "Picked String": ["pizzicato strings", "harp", "sitar", "banjo", "ukulele", "shamisen", "koto"],
  Distortion: [
    "overdrive guitar",
    "distortion guitar",
    "charango synth",
    "guitar harmonics",
    "PWM overdrive",
    "PWM distortion",
    "FM overdrive",
    "FM distortion",
  ],
  Bellows: [
    "drawbar organ 1",
    "drawbar organ 2",
    "percussive organ",
    "rock organ",
    "pipe organ",
    "reed organ",
    "accordion",
    "bandoneon",
    "bagpipe",
  ],
  String: [
    "violin",
    "viola",
    "cello",
    "contrabass",
    "fiddle",
    "tremolo strings",
    "strings",
    "slow strings",
    "strings synth 1",
    "strings synth 2",
    "orchestra hit 1",
    "orchestra hit 2",
    "supersaw string",
  ],
  Vocal: [
    "choir soprano",
    "choir tenor",
    "choir bass",
    "solo soprano",
    "solo tenor",
    "solo bass",
    "voice ooh",
    "voice synth",
    "vox synth lead",
    "tiny robot",
    "yowie",
    "mouse",
    "gumdrop",
    "echo drop",
    "dark choir",
  ],
  Brass: [
    "trumpet",
    "trombone",
    "tuba",
    "muted trumpet",
    "french horn",
    "brass section",
    "brass synth 1",
    "brass synth 2",
    "pulse brass",
  ],
  Reed: [
    "soprano sax",
    "alto sax",
    "tenor sax",
    "baritone sax",
    "sax synth",
    "shehnai",
    "oboe",
    "english horn",
    "bassoon",
    "clarinet",
    "harmonica",
  ],
  Flute: [
    "flute",
    "recorder",
    "whistle",
    "ocarina",
    "piccolo",
    "shakuhachi",
    "pan flute",
    "blown bottle",
    "calliope",
    "chiffer",
    "breath noise",
  ],
  Pad: [
    "new age pad",
    "warm pad",
    "polysynth pad",
    "space voice pad",
    "bowed glass pad",
    "metallic pad",
    "sweep pad",
    "atmosphere",
    "brightness",
    "goblins",
    "sci-fi",
    "flutter pad",
    "feedback pad",
    "supersaw pad",
  ],
  Drum: [
    "standard drumset",
    "steel pan",
    "steel pan synth",
    "timpani",
    "dark strike",
    "woodblock",
    "taiko drum",
    "melodic drum",
    "drum synth",
    "tom-tom",
    "metal pipe",
    "synth kick",
  ],
  Novelty: [
    "guitar fret noise",
    "fifth saw lead",
    "fifth swell",
    "soundtrack",
    "reverse cymbal",
    "seashore",
    "bird tweet",
    "telephone ring",
    "helicopter",
    "applause",
    "gunshot",
    "scoot",
    "buzz saw",
    "mosquito",
    "breathing",
    "klaxon synth",
    "theremin",
    "sonar ping",
  ],
};

const required = <T>(value: T | null | undefined): T => {
  if (value === undefined || value === null) {
    throw new Error("Missing instrument configuration.");
  }
  return value;
};
const hydrateEnvelope = (envelope: PresetEnvelope, ids: Map<string, string>): Envelope => {
  const hydrated: Envelope = { ...createEnvelope(), ...envelope };
  const [kind, id, field] = hydrated.target.split(":");
  if (kind === "effect" || kind === "operator") {
    hydrated.target = `${kind}:${required(ids.get(required(id)))}:${required(field)}`;
  }
  return hydrated;
};

const instantiatePreset = (definition: PresetDefinition, name: string): Instrument => {
  const result = createInstrument(definition.type, name);
  const ids = new Map<string, string>();
  const { effects, operators, envelopes, drums, connections, feedback, ...fields } = definition;
  Object.assign(result, fields);
  if (definition.harmonics) {
    result.harmonics = [...definition.harmonics];
  }
  if (definition.spectrum) {
    result.spectrum = [...definition.spectrum];
  }
  if (definition.customWave) {
    result.customWave = [...definition.customWave];
  }
  if (effects) {
    result.effects = effects.map((effect): Effect => {
      const created = createEffect(effect.type);
      if (effect.id !== undefined) {
        ids.set(effect.id, created.id);
      }
      if (effect.enabled !== undefined) {
        created.enabled = effect.enabled;
      }
      if (effect.parameters !== undefined) {
        Object.assign(created.parameters, effect.parameters);
      }
      if (created.type === "EQ") {
        const points = effectFilterPoints(created);
        for (const point of points) {
          point.id = crypto.randomUUID();
        }
        setEffectFilterPoints(created, points);
      }
      return created;
    });
  }
  if (operators) {
    result.operators = operators.map((operator, index): FMOperator => {
      const created = createFMOperator(index);
      ids.set(operator.id ?? `operator-${index + 1}`, created.id);
      return {
        ...created,
        ratio: 1,
        amplitude: 0,
        carrier: false,
        ...operator,
        id: created.id,
        customWave: operator.customWave ? [...operator.customWave] : created.customWave,
      };
    });
  }
  const hydrateEdges = (edges: FMConnection[]): FMConnection[] =>
    edges.map((edge) => ({
      from: required(ids.get(edge.from)),
      to: required(ids.get(edge.to)),
    }));
  if (connections) {
    result.connections = hydrateEdges(connections);
  }
  if (feedback) {
    result.feedback = hydrateEdges(feedback);
  }
  if (envelopes) {
    result.envelopes = envelopes.map((envelope) => hydrateEnvelope(envelope, ids));
  }
  if (drums) {
    result.drums = drums.map((drum) => ({
      spectrum: [...drum.spectrum],
      envelope: hydrateEnvelope(drum.envelope, ids),
    }));
  }
  return result;
};

export const presetInstrument = (name: string, previous?: Instrument): Instrument => {
  const result = Object.hasOwn(PRESET_DEFINITIONS, name)
    ? instantiatePreset(required(PRESET_DEFINITIONS[name]), name)
    : createInstrument("chip wave", name);
  if (previous) {
    result.id = previous.id;
    result.volume = previous.volume;
    result.presetEffects = previous.presetEffects;
  }
  return result;
};

export const randomFactoryPreset = (random: () => number = Math.random): Instrument => {
  const presets = Object.values(PRESET_GROUPS).flat();
  return presetInstrument(presets[Math.floor(random() * presets.length)] ?? "square wave");
};
