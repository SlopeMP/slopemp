/*!
 * Adapted from UltraBox 91b4bc1988e605ba5f5009f557e52ccb33975754.
 * Copyright (c) 2012-2022 John Nesky and contributing authors.
 * SPDX-License-Identifier: MIT
 * See ../../license/ultrabox-MIT.txt for the full license.
 */
import { required } from "../model";
import { type Chord, Config, InstrumentType } from "./config";
import { HarmonicsWaveState, SpectrumWaveState } from "./custom-waves";
import { EnvelopeComputer } from "./envelopes";
import type { DynamicBiquadFilter } from "./filtering";
import { getDrumWave } from "./noise";
import { PickedString } from "./picked-string";
import { Instrument, instrumentVolumeToVolumeMult, type Note } from "./score";

export class Tone {
  public readonly pitches: number[] = [];

  public pitchCount: number = 0;

  public chordSize: number = 0;

  public drumsetPitch: number | null = null;

  public note: Note | null = null;

  public prevNote: Note | null = null;

  public nextNote: Note | null = null;

  public prevNotePitchIndex: number = 0;

  public nextNotePitchIndex: number = 0;

  public freshlyAllocated: boolean = true;

  public atNoteStart: boolean = false;

  public isOnLastTick: boolean = false;

  public passedEndOfNote: boolean = false;

  public forceContinueAtStart: boolean = false;

  public forceContinueAtEnd: boolean = false;

  public noteStartPart: number = 0;

  public noteEndPart: number = 0;

  public ticksSinceReleased: number = 0;

  public lastInterval: number = 0;

  public noiseSampleA: number = 0;

  public noiseSampleB: number = 0;

  public readonly phases = new Float64Array(Config.supersawVoiceCount);

  public readonly phaseDeltas: number[] = [];

  public readonly phaseDeltaScales: number[] = [];

  public expression: number = 0;

  public expressionDelta: number = 0;

  public prevPitchExpression: number | null = null;

  public prevStringDecay: number | null = null;

  public pulseWidth: number = 0;

  public pulseWidthDelta: number = 0;

  public supersawDynamism: number = 0;

  public supersawDynamismDelta: number = 0;

  public readonly supersawUnisonDetunes = new Float64Array(Config.supersawVoiceCount);

  public supersawShape: number = 0;

  public supersawShapeDelta: number = 0;

  public supersawDelayLength: number = 0;

  public supersawDelayLengthDelta: number = 0;

  public supersawDelayLine: Float32Array | null = null;

  public supersawDelayIndex: number = -1;

  public supersawPrevPhaseDelta: number | null = null;

  public readonly pickedString = new PickedString();

  public readonly drumFilters: DynamicBiquadFilter[] = [];

  public drumFilterCount: number = 0;

  public drumFilterInput1: number = 0;

  public drumFilterInput2: number = 0;

  public specialIntervalExpressionMult: number = 1;

  public readonly envelopeComputer: EnvelopeComputer = new EnvelopeComputer();

  public constructor() {
    this.reset();
  }

  public reset(): void {
    this.prevPitchExpression = null;
    this.noiseSampleA = 0;
    this.noiseSampleB = 0;
    for (let i: number = 0; i < this.phases.length; i++) {
      this.phases[i] = 0;
    }
    for (let i: number = 0; i < this.drumFilterCount; i++) {
      required(this.drumFilters[i]).resetOutput();
    }
    this.drumFilterCount = 0;
    this.drumFilterInput1 = 0;
    this.drumFilterInput2 = 0;
    this.supersawDelayIndex = -1;
    this.pickedString.reset();
    this.envelopeComputer.reset();
    this.prevStringDecay = null;
    this.supersawPrevPhaseDelta = null;
    this.drumsetPitch = null;
  }
}
export class InstrumentState {
  public awake: boolean = false;

  public computed: boolean = false;

  public tonesAddedInThisTick: boolean = false;

  public deactivateAfterThisTick: boolean = false;

  public readonly activeTones: Tone[] = [];

  public readonly releasedTones: Tone[] = [];

  public readonly liveInputTones: Tone[] = [];

  public type: number = InstrumentType.chip;

  public synthesizer: SynthFunction | null = null;

  public wave: Float32Array | null = null;

  public noisePitchFilterMult: number = 1;

  public chord: Chord | null = null;

  public arpTime: number = 0;

  public envelopeTime: number = 0;

  public inputFadeVolume: number = 1;

  public inputFadeVolumeDelta: number = 0;

  public mixVolume: number = 1;

  public readonly spectrumWave: SpectrumWaveState = new SpectrumWaveState();

  public readonly harmonicsWave: HarmonicsWaveState = new HarmonicsWaveState();

  public readonly drumsetSpectrumWaves: SpectrumWaveState[] = [];

  public constructor() {
    for (let i: number = 0; i < Config.drumCount; i++) {
      this.drumsetSpectrumWaves[i] = new SpectrumWaveState();
    }
  }

  public static drumsetIndexReferenceDelta(this: void, index: number): number {
    return Instrument.frequencyFromPitch(Config.spectrumBasePitch + index * 6) / 44_100;
  }

  private static _drumsetIndexToSpectrumOctave(this: void, index: number): number {
    return 15 + Math.log2(InstrumentState.drumsetIndexReferenceDelta(index));
  }

  public deactivate(): void {
    this.awake = false;
    this.deactivateAfterThisTick = false;
  }

  public reset(): void {
    this.deactivate();
    this.arpTime = 0;
    this.envelopeTime = 0;
  }

  public compute(
    instrument: Instrument,
    roundedSamplesPerTick: number,
    synthesizer: SynthFunction,
  ): void {
    this.computed = true;
    this.type = instrument.type;
    this.synthesizer = synthesizer;
    this.chord = instrument.getChord();
    this.noisePitchFilterMult = required(Config.chipNoises[instrument.chipNoise]).pitchFilterMult;
    this.updateWaves(instrument);
    const volume = instrumentVolumeToVolumeMult(instrument.volume);
    this.mixVolume = volume;
    this.inputFadeVolume = 1;
    this.inputFadeVolumeDelta = this.tonesAddedInThisTick ? 0 : -1 / roundedSamplesPerTick;
    this.deactivateAfterThisTick = !this.tonesAddedInThisTick;
  }

  public updateWaves(instrument: Instrument): void {
    if (instrument.type === InstrumentType.chip) {
      this.wave = required(Config.chipWaves[instrument.chipWave]).samples;
    } else if (instrument.type === InstrumentType.noise) {
      this.wave = getDrumWave(instrument.chipNoise);
    } else if (
      instrument.type === InstrumentType.harmonics ||
      instrument.type === InstrumentType.pickedString
    ) {
      this.wave = this.harmonicsWave.getCustomWave(instrument.harmonicsWave, instrument.type);
    } else if (instrument.type === InstrumentType.spectrum) {
      this.wave = this.spectrumWave.getCustomWave(instrument.spectrumWave, 8);
    } else if (instrument.type === InstrumentType.drumset) {
      for (let i: number = 0; i < Config.drumCount; i++) {
        required(this.drumsetSpectrumWaves[i]).getCustomWave(
          required(instrument.drumsetSpectrumWaves[i]),
          InstrumentState._drumsetIndexToSpectrumOctave(i),
        );
      }
      this.wave = null;
    } else {
      this.wave = null;
    }
  }

  public getDrumsetWave(pitch: number): Float32Array {
    if (this.type === InstrumentType.drumset) {
      return required(required(this.drumsetSpectrumWaves[pitch]).wave);
    } else {
      throw new Error("Unhandled instrument type in getDrumsetWave");
    }
  }
}
export type SynthFunction = (
  monoBuffer: Float32Array,
  bufferIndex: number,
  runLength: number,
  tone: Tone,
  instrumentState: InstrumentState,
) => void;
