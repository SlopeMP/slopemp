/*!
 * Adapted from UltraBox 91b4bc1988e605ba5f5009f557e52ccb33975754.
 * Copyright (c) 2012-2022 John Nesky and contributing authors.
 * SPDX-License-Identifier: MIT
 * See ../../license/ultrabox-MIT.txt for the full license.
 */
import { required } from "../model";
import {
  Config,
  type Envelope,
  EnvelopeComputeIndex,
  type EnvelopeTiming,
  type Transition,
} from "./config";
import {
  type EnvelopeSettings,
  type Instrument,
  type Note,
  type NotePin,
  noteSizeEnvelope,
} from "./score";

export type SongEnvelopeClock = Omit<EnvelopeTiming, "noteBeats">;
export type EnvelopeToneContext = {
  readonly atNoteStart: boolean;
  readonly forceContinueAtStart: boolean;
  readonly forceContinueAtEnd: boolean;
  readonly note: Note | null;
  readonly passedEndOfNote: boolean;
  readonly noteStartPart: number;
  readonly noteEndPart: number;
  readonly prevNote: Note | null;
  readonly nextNote: Note | null;
};
export const envelopeTiming = (noteBeats: number, clock: SongEnvelopeClock): EnvelopeTiming => ({
  ...clock,
  noteBeats,
});

export class EnvelopeComputer {
  public noteSecondsStart: number = 0;

  public noteSecondsEnd: number = 0;

  public noteTicksStart: number = 0;

  public noteTicksEnd: number = 0;

  public noteSizeStart: number = Config.noteSizeMax;

  public noteSizeEnd: number = Config.noteSizeMax;

  public prevNoteSize: number = Config.noteSizeMax;

  public nextNoteSize: number = Config.noteSizeMax;

  public prevNoteSecondsStart: number = 0;

  public prevNoteSecondsEnd: number = 0;

  public prevNoteTicksStart: number = 0;

  public prevNoteTicksEnd: number = 0;

  public prevSlideStart: boolean = false;

  public prevSlideEnd: boolean = false;

  public nextSlideStart: boolean = false;

  public nextSlideEnd: boolean = false;

  public prevSlideRatioStart: number = 0;

  public prevSlideRatioEnd: number = 0;

  public nextSlideRatioStart: number = 0;

  public nextSlideRatioEnd: number = 0;

  public readonly envelopeStarts: number[] = [];

  public readonly envelopeEnds: number[] = [];

  private _noteSizeFinal: number = Config.noteSizeMax;

  private _prevNoteSizeFinal: number = Config.noteSizeMax;

  private readonly _modifiedEnvelopeIndices: number[] = [];

  private _modifiedEnvelopeCount: number = 0;

  public constructor() {
    const length: number = EnvelopeComputeIndex.length;
    for (let i: number = 0; i < length; i++) {
      this.envelopeStarts[i] = 1;
      this.envelopeEnds[i] = 1;
    }
    this.reset();
  }

  public static getLowpassCutoffDecayVolumeCompensation(this: void, envelope: Envelope): number {
    if (envelope.type === "Decay") {
      return 1.25 + 0.025 * envelope.speed;
    }
    if (envelope.type === "Twang") {
      return 1 + 0.02 * envelope.speed;
    }
    return 1;
  }

  public reset(): void {
    this.noteSecondsEnd = 0;
    this.noteTicksEnd = 0;
    this._noteSizeFinal = Config.noteSizeMax;
    this.prevNoteSecondsEnd = 0;
    this.prevNoteTicksEnd = 0;
    this._prevNoteSizeFinal = Config.noteSizeMax;
    this._modifiedEnvelopeCount = 0;
  }

  public computeEnvelopes(
    instrument: Instrument,
    currentPart: number,
    tickTimeStart: number,
    tickTimeStartReal: number,
    secondsPerTick: number,
    tone: EnvelopeToneContext | null,
    songClockStart: SongEnvelopeClock,
    songClockEnd: SongEnvelopeClock,
  ): void {
    const transition: Transition = instrument.getTransition();
    if (tone !== null && tone.atNoteStart && !transition.continues && !tone.forceContinueAtStart) {
      this.prevNoteSecondsEnd = this.noteSecondsEnd;
      this.prevNoteTicksEnd = this.noteTicksEnd;
      this._prevNoteSizeFinal = this._noteSizeFinal;
      this.noteSecondsEnd = 0;
      this.noteTicksEnd = 0;
    }
    if (tone !== null) {
      if (tone.note !== null) {
        this._noteSizeFinal = required(tone.note.pins.at(-1)).size;
      } else {
        this._noteSizeFinal = Config.noteSizeMax;
      }
    }
    const tickTimeEnd: number = tickTimeStart + 1;
    const tickTimeEndReal: number = tickTimeStartReal + 1;
    const noteSecondsStart: number = this.noteSecondsEnd;
    const noteSecondsEnd: number = noteSecondsStart + secondsPerTick;
    const noteTicksStart: number = this.noteTicksEnd;
    const noteTicksEnd: number = noteTicksStart + 1;
    const prevNoteSecondsStart: number = this.prevNoteSecondsEnd;
    const prevNoteSecondsEnd: number = prevNoteSecondsStart + secondsPerTick;
    const prevNoteTicksStart: number = this.prevNoteTicksEnd;
    const prevNoteTicksEnd: number = prevNoteTicksStart + 1;
    const beatsPerTick: number = 1 / (Config.ticksPerPart * Config.partsPerBeat);
    const beatTimeStart: number = beatsPerTick * tickTimeStart;
    const beatTimeEnd: number = beatsPerTick * tickTimeEnd;
    let noteSizeStart: number = this._noteSizeFinal;
    let noteSizeEnd: number = this._noteSizeFinal;
    const prevNoteSize: number = this._prevNoteSizeFinal;
    let nextNoteSize: number = 0;
    let prevSlideStart: boolean = false;
    let prevSlideEnd: boolean = false;
    let nextSlideStart: boolean = false;
    let nextSlideEnd: boolean = false;
    let prevSlideRatioStart: number = 0;
    let prevSlideRatioEnd: number = 0;
    let nextSlideRatioStart: number = 0;
    let nextSlideRatioEnd: number = 0;
    if (tone?.note && !tone.passedEndOfNote) {
      const endPinIndex: number = tone.note.getEndPinIndex(currentPart);
      const startPin: NotePin = required(tone.note.pins[endPinIndex - 1]);
      const endPin: NotePin = required(tone.note.pins[endPinIndex]);
      const startPinTick: number = (tone.note.start + startPin.time) * Config.ticksPerPart;
      const endPinTick: number = (tone.note.start + endPin.time) * Config.ticksPerPart;
      const ratioStart: number =
        endPinTick > startPinTick
          ? (tickTimeStartReal - startPinTick) / (endPinTick - startPinTick)
          : 1;
      const ratioEnd: number =
        endPinTick > startPinTick
          ? (tickTimeEndReal - startPinTick) / (endPinTick - startPinTick)
          : 1;
      noteSizeStart = startPin.size + (endPin.size - startPin.size) * ratioStart;
      noteSizeEnd = startPin.size + (endPin.size - startPin.size) * ratioEnd;
      if (transition.slides) {
        const noteStartTick: number = tone.noteStartPart * Config.ticksPerPart;
        const noteEndTick: number = tone.noteEndPart * Config.ticksPerPart;
        const noteLengthTicks: number = noteEndTick - noteStartTick;
        const maximumSlideTicks: number = noteLengthTicks * 0.5;
        const slideTicks: number = Math.min(maximumSlideTicks, transition.slideTicks);
        if (tone.prevNote !== null && !tone.forceContinueAtStart) {
          if (tickTimeStartReal - noteStartTick < slideTicks) {
            prevSlideStart = true;
            prevSlideRatioStart = 0.5 * (1 - (tickTimeStartReal - noteStartTick) / slideTicks);
          }
          if (tickTimeEndReal - noteStartTick < slideTicks) {
            prevSlideEnd = true;
            prevSlideRatioEnd = 0.5 * (1 - (tickTimeEndReal - noteStartTick) / slideTicks);
          }
        }
        if (tone.nextNote !== null && !tone.forceContinueAtEnd) {
          nextNoteSize = required(tone.nextNote.pins[0]).size;
          if (noteEndTick - tickTimeStartReal < slideTicks) {
            nextSlideStart = true;
            nextSlideRatioStart = 0.5 * (1 - (noteEndTick - tickTimeStartReal) / slideTicks);
          }
          if (noteEndTick - tickTimeEndReal < slideTicks) {
            nextSlideEnd = true;
            nextSlideRatioEnd = 0.5 * (1 - (noteEndTick - tickTimeEndReal) / slideTicks);
          }
        }
      }
    }
    this.noteSecondsStart = noteSecondsStart;
    this.noteSecondsEnd = noteSecondsEnd;
    this.noteTicksStart = noteTicksStart;
    this.noteTicksEnd = noteTicksEnd;
    this.prevNoteSecondsStart = prevNoteSecondsStart;
    this.prevNoteSecondsEnd = prevNoteSecondsEnd;
    this.prevNoteTicksStart = prevNoteTicksStart;
    this.prevNoteTicksEnd = prevNoteTicksEnd;
    this.prevNoteSize = prevNoteSize;
    this.nextNoteSize = nextNoteSize;
    this.noteSizeStart = noteSizeStart;
    this.noteSizeEnd = noteSizeEnd;
    this.prevSlideStart = prevSlideStart;
    this.prevSlideEnd = prevSlideEnd;
    this.nextSlideStart = nextSlideStart;
    this.nextSlideEnd = nextSlideEnd;
    this.prevSlideRatioStart = prevSlideRatioStart;
    this.prevSlideRatioEnd = prevSlideRatioEnd;
    this.nextSlideRatioStart = nextSlideRatioStart;
    this.nextSlideRatioEnd = nextSlideRatioEnd;
    let usedNoteSize: boolean = false;
    for (
      let envelopeIndex: number = 0;
      envelopeIndex <= instrument.envelopes.length;
      envelopeIndex++
    ) {
      let automationTarget = required(Config.instrumentAutomationTargets.dictionary["noteVolume"]);
      let targetIndex = 0;
      let envelope = noteSizeEnvelope;
      if (envelopeIndex === instrument.envelopes.length) {
        if (usedNoteSize) {
          break;
        }
      } else {
        const envelopeSettings: EnvelopeSettings = required(instrument.envelopes[envelopeIndex]);
        ({ target: automationTarget, index: targetIndex, envelope } = envelopeSettings);
        if (envelope.type === "Note Size") {
          usedNoteSize = true;
        }
      }
      if (automationTarget.computeIndex !== null) {
        const computeIndex: number = automationTarget.computeIndex + targetIndex;
        const [envelopeStart, envelopeEnd] = this.evaluateWithSlide(
          envelope,
          beatTimeStart,
          beatTimeEnd,
          songClockStart,
          songClockEnd,
        );
        this.envelopeStarts[computeIndex] =
          required(this.envelopeStarts[computeIndex]) * envelopeStart;
        this.envelopeEnds[computeIndex] = required(this.envelopeEnds[computeIndex]) * envelopeEnd;
        this._modifiedEnvelopeIndices[this._modifiedEnvelopeCount++] = computeIndex;
      }
    }
  }

  public evaluateWithSlide(
    envelope: Envelope,
    beatStart: number,
    beatEnd: number,
    songClockStart: SongEnvelopeClock,
    songClockEnd: SongEnvelopeClock,
  ): [number, number] {
    const beatsPerTick: number = 1 / (Config.ticksPerPart * Config.partsPerBeat);
    let envelopeStart: number = envelope.evaluate(
      this.noteSecondsStart,
      beatStart,
      this.noteSizeStart,
      envelopeTiming(this.noteTicksStart * beatsPerTick, songClockStart),
    );
    if (this.prevSlideStart) {
      const other: number = envelope.evaluate(
        this.prevNoteSecondsStart,
        beatStart,
        this.prevNoteSize,
        envelopeTiming(this.prevNoteTicksStart * beatsPerTick, songClockStart),
      );
      envelopeStart += (other - envelopeStart) * this.prevSlideRatioStart;
    }
    if (this.nextSlideStart) {
      const other: number = envelope.evaluate(
        0,
        beatStart,
        this.nextNoteSize,
        envelopeTiming(0, songClockStart),
      );
      envelopeStart += (other - envelopeStart) * this.nextSlideRatioStart;
    }
    let envelopeEnd = envelope.evaluate(
      this.noteSecondsEnd,
      beatEnd,
      this.noteSizeEnd,
      envelopeTiming(this.noteTicksEnd * beatsPerTick, songClockEnd),
    );
    if (this.prevSlideEnd) {
      const other: number = envelope.evaluate(
        this.prevNoteSecondsEnd,
        beatEnd,
        this.prevNoteSize,
        envelopeTiming(this.prevNoteTicksEnd * beatsPerTick, songClockEnd),
      );
      envelopeEnd += (other - envelopeEnd) * this.prevSlideRatioEnd;
    }
    if (this.nextSlideEnd) {
      const other: number = envelope.evaluate(
        0,
        beatEnd,
        this.nextNoteSize,
        envelopeTiming(0, songClockEnd),
      );
      envelopeEnd += (other - envelopeEnd) * this.nextSlideRatioEnd;
    }
    return [envelopeStart, envelopeEnd];
  }

  public clearEnvelopes(): void {
    for (
      let envelopeIndex: number = 0;
      envelopeIndex < this._modifiedEnvelopeCount;
      envelopeIndex++
    ) {
      const computeIndex: number = required(this._modifiedEnvelopeIndices[envelopeIndex]);
      this.envelopeStarts[computeIndex] = 1;
      this.envelopeEnds[computeIndex] = 1;
    }
    this._modifiedEnvelopeCount = 0;
  }
}
