/*!
 * Adapted from UltraBox 91b4bc1988e605ba5f5009f557e52ccb33975754.
 * Copyright (c) 2012-2022 John Nesky and contributing authors.
 * SPDX-License-Identifier: MIT
 * See ../../license/ultrabox-MIT.txt for the full license.
 */
import { clamp, required } from "../model";
import {
  type AutomationTarget,
  type Chord,
  Config,
  type Envelope,
  InstrumentType,
  type Transition,
} from "./config";
import { HarmonicsWave, SpectrumWave } from "./custom-waves";

// Invalid tempo uses the slowest supported rate; all synthesis clocks share this bound.
export const normalizeTempo = (tempo: number): number => {
  if (!Number.isFinite(tempo)) {
    return Config.tempoMin;
  }
  return Math.max(Config.tempoMin, Math.min(Config.tempoMax, tempo));
};

export const fadeInSettingToSeconds = (setting: number): number => {
  return 0.0125 * (0.95 * setting + 0.05 * setting * setting);
};

export const fadeOutSettingToTicks = (setting: number): number => {
  return required(Config.fadeOutTicks[setting]);
};

export const noteSizeToVolumeMult = (size: number): number => {
  return (Math.max(0, size) / Config.noteSizeMax) ** 1.5;
};

export const instrumentVolumeToVolumeMult = (instrumentVolume: number): number => {
  return instrumentVolume === -Config.volumeRange / 2
    ? 0
    : 2 ** (Config.volumeLogScale * instrumentVolume);
};

export type NotePin = {
  interval: number;
  time: number;
  size: number;
};
export const makeNotePin = (interval: number, time: number, size: number): NotePin => {
  return { interval, time, size };
};
export class Note {
  public pitches: number[];

  public pins: NotePin[];

  public start: number;

  public end: number;

  public continuesLastPattern: boolean;

  public constructor(
    pitch: number,
    start: number,
    end: number,
    size: number,
    fadeout: boolean = false,
  ) {
    this.pitches = [pitch];
    this.pins = [makeNotePin(0, 0, size), makeNotePin(0, end - start, fadeout ? 0 : size)];
    this.start = start;
    this.end = end;
    this.continuesLastPattern = false;
  }

  public pickMainInterval(): number {
    let longestFlatIntervalDuration: number = 0;
    let mainInterval: number = 0;
    for (let pinIndex: number = 1; pinIndex < this.pins.length; pinIndex++) {
      const pinA: NotePin = required(this.pins[pinIndex - 1]);
      const pinB: NotePin = required(this.pins[pinIndex]);
      if (pinA.interval === pinB.interval) {
        const duration: number = pinB.time - pinA.time;
        if (longestFlatIntervalDuration < duration) {
          longestFlatIntervalDuration = duration;
          mainInterval = pinA.interval;
        }
      }
    }
    if (longestFlatIntervalDuration === 0) {
      let loudestSize: number = 0;
      for (const element of this.pins) {
        const pin: NotePin = required(element);
        if (loudestSize < pin.size) {
          loudestSize = pin.size;
          mainInterval = pin.interval;
        }
      }
    }
    return mainInterval;
  }

  public getEndPinIndex(part: number): number {
    let endPinIndex = 1;
    for (; endPinIndex < this.pins.length - 1; endPinIndex++) {
      if (required(this.pins[endPinIndex]).time + this.start > part) {
        break;
      }
    }
    return endPinIndex;
  }
}
export class Pattern {
  public notes: Note[] = [];
}
export type EnvelopeSettings = { target: AutomationTarget; index: number; envelope: Envelope };
export const noteSizeEnvelope: Envelope = {
  type: "Note Size",
  speed: 0,
  evaluate: (_seconds, _beats, size) => noteSizeToVolumeMult(size),
};
export class Instrument {
  public type: number = InstrumentType.chip;

  public chipWave: number = 2;

  public chipNoise: number = 1;

  public envelopes: EnvelopeSettings[] = [];

  public fadeIn: number = 0;

  public fadeOut: number = Config.fadeOutNeutral;

  public transition: number = required(Config.transitions.dictionary["normal"]).index;

  public chord: number = 1;

  public volume: number = 0;

  public arpeggioSpeed: number = 1;

  public fastTwoNoteArp: boolean = false;

  public pulseWidth: number = Config.pulseWidthRange;

  public supersawDynamism: number = Config.supersawDynamismMax;

  public supersawSpread: number = Math.ceil(Config.supersawSpreadMax / 2);

  public supersawShape: number = 0;

  public stringSustain: number = 10;

  public readonly spectrumWave: SpectrumWave;

  public readonly harmonicsWave: HarmonicsWave = new HarmonicsWave();

  public drumsetEnvelopes: Envelope[] = [];

  public readonly drumsetSpectrumWaves: SpectrumWave[] = [];

  public constructor() {
    this.spectrumWave = new SpectrumWave(false);
    for (let i: number = 0; i < Config.drumCount; i++) {
      this.drumsetSpectrumWaves[i] = new SpectrumWave(true);
    }
  }

  public static frequencyFromPitch(this: void, pitch: number): number {
    return 440 * 2 ** ((pitch - 69) / 12);
  }

  public addEnvelope(target: AutomationTarget, index: number, envelope: Envelope): void {
    this.envelopes.push(
      this.supportsEnvelopeTarget(target, index)
        ? { target, index, envelope }
        : {
            target: required(Config.instrumentAutomationTargets.dictionary["none"]),
            index: 0,
            envelope,
          },
    );
  }

  public getTransition(): Transition {
    return required(Config.transitions[this.transition]);
  }

  public getFadeInSeconds(): number {
    return this.type === InstrumentType.drumset ? 0 : fadeInSettingToSeconds(this.fadeIn);
  }

  public getFadeOutTicks(): number {
    return this.type === InstrumentType.drumset
      ? Config.drumsetFadeOutTicks
      : fadeOutSettingToTicks(this.fadeOut);
  }

  public getChord(): Chord {
    return required(Config.chords[this.chord]);
  }

  public getDrumsetEnvelope(pitch: number): Envelope {
    if (this.type !== InstrumentType.drumset) {
      throw new Error("Can't getDrumsetEnvelope() for non-drumset.");
    }
    return required(this.drumsetEnvelopes[pitch]);
  }

  private supportsEnvelopeTarget(automationTarget: AutomationTarget, index: number): boolean {
    if (index >= automationTarget.maxCount) {
      return false;
    }
    if (automationTarget.compatibleInstruments?.includes(this.type) === false) {
      return false;
    }
    return true;
  }
}
export class Song {
  public key: number = 0;

  public tempo: number = 0;

  public beatsPerBar: number = 0;

  public barCount: number = 0;

  public loopStart: number = 0;

  public loopLength: number = 0;

  public readonly patterns: Pattern[] = [];

  public readonly instrument: Instrument;
  public readonly bars: number[];

  public constructor(instrument: Instrument, bars: number[]) {
    this.instrument = instrument;
    this.bars = bars;
  }

  public get partsPerPattern(): number {
    return this.beatsPerBar * Config.partsPerBeat;
  }

  public getPattern(bar: number): Pattern | null {
    if (bar < 0 || bar >= this.barCount) {
      return null;
    }
    const patternIndex: number = required(this.bars[bar]);
    if (patternIndex === 0) {
      return null;
    }
    return required(this.patterns[patternIndex - 1]);
  }
}
export const adjacentNotesHaveMatchingPitches = (firstNote: Note, secondNote: Note): boolean => {
  if (firstNote.pitches.length !== secondNote.pitches.length) {
    return false;
  }
  const firstNoteInterval: number = required(firstNote.pins.at(-1)).interval;
  for (const pitch of firstNote.pitches) {
    if (!secondNote.pitches.includes(pitch + firstNoteInterval)) {
      return false;
    }
  }
  return true;
};

export const volumeMultToInstrumentVolume = (volumeMult: number): number => {
  if (volumeMult <= 0) {
    return -Config.volumeRange / 2;
  }
  const exponent = Math.log2(volumeMult);
  return Math.min(Config.volumeRange, exponent / Config.volumeLogScale);
};

export const secondsToFadeInSetting = (seconds: number): number => {
  return clamp(
    Math.round((-0.95 + Math.sqrt(0.9025 + (0.2 * seconds) / 0.0125)) / 0.1),
    0,
    Config.fadeInRange - 1,
  );
};

export const ticksToFadeOutSetting = (ticks: number): number => {
  let lower: number = required(Config.fadeOutTicks[0]);
  if (ticks <= lower) {
    return 0;
  }
  for (let i: number = 1; i < Config.fadeOutTicks.length; i++) {
    const upper: number = required(Config.fadeOutTicks[i]);
    if (ticks <= upper) {
      return ticks < (lower + upper) / 2 ? i - 1 : i;
    }
    lower = upper;
  }
  return Config.fadeOutTicks.length - 1;
};

export const computeChordExpression = (chordSize: number): number => {
  return 1 / ((chordSize - 1) * 0.25 + 1);
};
