/*!
 * Adapted from UltraBox 91b4bc1988e605ba5f5009f557e52ccb33975754.
 * Copyright (c) 2012-2022 John Nesky and contributing authors.
 * SPDX-License-Identifier: MIT
 * See ../../license/ultrabox-MIT.txt for the full license.
 */
import { required } from "../model";
import {
  type Chord,
  Config,
  type Envelope,
  EnvelopeComputeIndex,
  getArpeggioPitchIndex,
  getPulseWidthRatio,
  InstrumentType,
  type Transition,
} from "./config";
import { fittingPowerOfTwo } from "./custom-waves";
import { EnvelopeComputer, type SongEnvelopeClock } from "./envelopes";
import { DynamicBiquadFilter, FilterCoefficients } from "./filtering";
import { computeChordExpression, Instrument, noteSizeToVolumeMult } from "./score";
import type { Note, NotePin, Song } from "./score";
import type { InstrumentState, Tone } from "./tone";
import { getInstrumentSynthFunction } from "./voices";
const tempDrumFilterStartCoefficients: FilterCoefficients = new FilterCoefficients();

const tempDrumFilterEndCoefficients: FilterCoefficients = new FilterCoefficients();
const configureDrumFilter = (
  filter: FilterCoefficients,
  sampleRate: number,
  frequencyMultiplier: number,
): void => {
  const frequency = Math.max(
    8,
    Math.min(8000 * 2 ** 1.25, sampleRate * 0.49, frequencyMultiplier * 8000),
  );
  filter.lowPass2ndOrderButterworth((2 * Math.PI * frequency) / sampleRate, 0.5);
};
const instrumentExpressionProfile = (
  instrument: Instrument,
  song: Song,
): {
  basePitch: number;
  baseExpression: number;
  expressionReferencePitch: number;
  pitchDamping: number;
} => {
  let expressionReferencePitch: number = 16;
  let basePitch: number = Config.pitchesPerOctave + song.key;
  let baseExpression = Config.chipBaseExpression;
  let pitchDamping: number = 48;
  if (instrument.type === InstrumentType.spectrum) {
    baseExpression = Config.spectrumBaseExpression;
    expressionReferencePitch = Config.spectrumBasePitch;
    pitchDamping = 28;
  } else if (instrument.type === InstrumentType.drumset) {
    basePitch = Config.spectrumBasePitch;
    baseExpression = Config.drumsetBaseExpression;
    expressionReferencePitch = basePitch;
  } else if (instrument.type === InstrumentType.noise) {
    basePitch += required(Config.chipNoises[instrument.chipNoise]).basePitch - 12;
    baseExpression = Config.noiseBaseExpression;
    expressionReferencePitch = basePitch;
    pitchDamping = required(Config.chipNoises[instrument.chipNoise]).isSoft ? 24 : 60;
  } else if (instrument.type === InstrumentType.harmonics) {
    baseExpression = Config.harmonicsBaseExpression;
  } else if (instrument.type === InstrumentType.pwm) {
    baseExpression = Config.pwmBaseExpression;
  } else if (instrument.type === InstrumentType.supersaw) {
    baseExpression = Config.supersawBaseExpression;
  } else if (instrument.type === InstrumentType.pickedString) {
    baseExpression = Config.pickedStringBaseExpression;
  } else if (instrument.type !== InstrumentType.chip) {
    throw new Error("Unknown instrument type in computeTone.");
  }
  return { basePitch, baseExpression, expressionReferencePitch, pitchDamping };
};

const computeDrumsetFilter = (
  instrument: Instrument,
  tone: Tone,
  beatsPerPart: number,
  partTimeStart: number,
  partTimeEnd: number,
  songClockStart: SongEnvelopeClock,
  songClockEnd: SongEnvelopeClock,
  samplesPerSecond: number,
  roundedSamplesPerTick: number,
): number => {
  const { envelopeComputer } = tone;

  const drumsetFilterEnvelope: Envelope = instrument.getDrumsetEnvelope(
    required(tone.drumsetPitch),
  );
  const drumFilterExpression =
    EnvelopeComputer.getLowpassCutoffDecayVolumeCompensation(drumsetFilterEnvelope);
  const [drumsetFilterEnvelopeStart, drumsetFilterEnvelopeEnd] = envelopeComputer.evaluateWithSlide(
    drumsetFilterEnvelope,
    beatsPerPart * partTimeStart,
    beatsPerPart * partTimeEnd,
    songClockStart,
    songClockEnd,
  );
  configureDrumFilter(
    tempDrumFilterStartCoefficients,
    samplesPerSecond,
    drumsetFilterEnvelopeStart * (1 + drumsetFilterEnvelopeStart),
  );
  configureDrumFilter(
    tempDrumFilterEndCoefficients,
    samplesPerSecond,
    drumsetFilterEnvelopeEnd * (1 + drumsetFilterEnvelopeEnd),
  );
  if (tone.drumFilters.length === tone.drumFilterCount) {
    tone.drumFilters[tone.drumFilterCount] = new DynamicBiquadFilter();
  }
  required(tone.drumFilters[tone.drumFilterCount]).loadCoefficientsWithGradient(
    tempDrumFilterStartCoefficients,
    tempDrumFilterEndCoefficients,
    1 / roundedSamplesPerTick,
  );
  tone.drumFilterCount++;

  return drumFilterExpression;
};

const computeSupersawTone = (
  instrument: Instrument,
  tone: Tone,
  envelopeStarts: number[],
  envelopeEnds: number[],
  roundedSamplesPerTick: number,
  startFreq: number,
  sampleTime: number,
  freqEndRatio: number,
  samplesPerSecond: number,
): [number, number] => {
  let supersawExpressionStart = 1;
  let supersawExpressionEnd = 1;

  const minFirstVoiceAmplitude: number = 1 / Math.sqrt(Config.supersawVoiceCount);
  const curvedDynamismStart: number =
    1 -
    Math.max(
      0,
      1 -
        (instrument.supersawDynamism / Config.supersawDynamismMax) *
          required(envelopeStarts[EnvelopeComputeIndex.supersawDynamism]),
    ) **
      0.2;
  const curvedDynamismEnd: number =
    1 -
    Math.max(
      0,
      1 -
        (instrument.supersawDynamism / Config.supersawDynamismMax) *
          required(envelopeEnds[EnvelopeComputeIndex.supersawDynamism]),
    ) **
      0.2;
  const firstVoiceAmplitudeStart: number =
    2 ** (Math.log2(minFirstVoiceAmplitude) * curvedDynamismStart);
  const firstVoiceAmplitudeEnd: number =
    2 ** (Math.log2(minFirstVoiceAmplitude) * curvedDynamismEnd);
  const dynamismStart: number = Math.sqrt(
    (1 / firstVoiceAmplitudeStart ** 2 - 1) / (Config.supersawVoiceCount - 1),
  );
  const dynamismEnd: number = Math.sqrt(
    (1 / firstVoiceAmplitudeEnd ** 2 - 1) / (Config.supersawVoiceCount - 1),
  );
  tone.supersawDynamism = dynamismStart;
  tone.supersawDynamismDelta = (dynamismEnd - dynamismStart) / roundedSamplesPerTick;
  const initializeSupersaw: boolean = tone.supersawDelayIndex === -1;
  if (initializeSupersaw) {
    let accumulator: number = 0;
    for (let i: number = 0; i < Config.supersawVoiceCount; i++) {
      tone.phases[i] = accumulator;
      accumulator += -Math.log(Math.random());
    }
    const amplitudeSum: number = 1 + (Config.supersawVoiceCount - 1) * dynamismStart;
    const slope: number = amplitudeSum;
    let sample: number = 0;
    for (let i: number = 0; i < Config.supersawVoiceCount; i++) {
      const amplitude: number = i === 0 ? 1 : dynamismStart;
      const normalizedPhase: number = required(tone.phases[i]) / accumulator;
      tone.phases[i] = normalizedPhase;
      sample += (normalizedPhase - 0.5) * amplitude;
    }
    let zeroCrossingPhase: number = 1;
    let prevDrop: number = 0;
    for (let i: number = Config.supersawVoiceCount - 1; i >= 0; i--) {
      const nextDrop: number = 1 - required(tone.phases[i]);
      const phaseDelta: number = nextDrop - prevDrop;
      if (sample < 0) {
        const distanceToZeroCrossing: number = -sample / slope;
        if (distanceToZeroCrossing < phaseDelta) {
          zeroCrossingPhase = prevDrop + distanceToZeroCrossing;
          break;
        }
      }
      const amplitude: number = i === 0 ? 1 : dynamismStart;
      sample += phaseDelta * slope - amplitude;
      prevDrop = nextDrop;
    }
    for (let i: number = 0; i < Config.supersawVoiceCount; i++) {
      tone.phases[i] = required(tone.phases[i]) + zeroCrossingPhase;
    }
    for (let i: number = 1; i < Config.supersawVoiceCount - 1; i++) {
      const swappedIndex: number = i + Math.floor(Math.random() * (Config.supersawVoiceCount - i));
      const temp: number = required(tone.phases[i]);
      tone.phases[i] = required(tone.phases[swappedIndex]);
      tone.phases[swappedIndex] = temp;
    }
  }
  const baseSpreadSlider: number = instrument.supersawSpread / Config.supersawSpreadMax;
  const spreadSliderStart: number =
    Math.max(0, baseSpreadSlider) * required(envelopeStarts[EnvelopeComputeIndex.supersawSpread]);
  const spreadSliderEnd: number =
    Math.max(0, baseSpreadSlider) * required(envelopeEnds[EnvelopeComputeIndex.supersawSpread]);
  const averageSpreadSlider: number = (spreadSliderStart + spreadSliderEnd) * 0.5;
  const curvedSpread: number = (1 - Math.sqrt(Math.max(0, 1 - averageSpreadSlider))) ** 1.75;
  for (let i = 0; i < Config.supersawVoiceCount; i++) {
    const offset: number =
      i === 0
        ? 0
        : ((((i + 1) >> 1) - 0.5 + 0.025 * ((i & 2) - 1)) / (Config.supersawVoiceCount >> 1)) **
            1.1 *
          ((i & 1) * 2 - 1);
    tone.supersawUnisonDetunes[i] = 2 ** ((curvedSpread * offset) / 12);
  }
  const baseShape: number = instrument.supersawShape / Config.supersawShapeMax;
  const shapeStart: number =
    baseShape * required(envelopeStarts[EnvelopeComputeIndex.supersawShape]);
  const shapeEnd: number = baseShape * required(envelopeEnds[EnvelopeComputeIndex.supersawShape]);
  tone.supersawShape = shapeStart;
  tone.supersawShapeDelta = (shapeEnd - shapeStart) / roundedSamplesPerTick;
  const basePulseWidth: number = getPulseWidthRatio(instrument.pulseWidth);
  const pulseWidthStart: number =
    basePulseWidth * required(envelopeStarts[EnvelopeComputeIndex.pulseWidth]);
  const pulseWidthEnd: number =
    basePulseWidth * required(envelopeEnds[EnvelopeComputeIndex.pulseWidth]);
  const phaseDeltaStart: number = tone.supersawPrevPhaseDelta ?? startFreq * sampleTime;
  const phaseDeltaEnd: number = startFreq * sampleTime * freqEndRatio;
  tone.supersawPrevPhaseDelta = phaseDeltaEnd;
  const delayLengthStart = pulseWidthStart / phaseDeltaStart;
  const delayLengthEnd = pulseWidthEnd / phaseDeltaEnd;
  tone.supersawDelayLength = delayLengthStart;
  tone.supersawDelayLengthDelta = (delayLengthEnd - delayLengthStart) / roundedSamplesPerTick;
  const minBufferLength: number = Math.ceil(Math.max(delayLengthStart, delayLengthEnd)) + 2;
  if (tone.supersawDelayLine === null || tone.supersawDelayLine.length <= minBufferLength) {
    const likelyMaximumLength: number = Math.ceil(
      (0.5 * samplesPerSecond) / Instrument.frequencyFromPitch(24),
    );
    const newDelayLine: Float32Array = new Float32Array(
      fittingPowerOfTwo(Math.max(likelyMaximumLength, minBufferLength)),
    );
    if (!initializeSupersaw && tone.supersawDelayLine !== null) {
      const oldDelayBufferMask: number = Math.trunc(tone.supersawDelayLine.length - 1);
      const startCopyingFromIndex: number = tone.supersawDelayIndex;
      for (let i: number = 0; i < tone.supersawDelayLine.length; i++) {
        newDelayLine[i] = required(
          tone.supersawDelayLine[(startCopyingFromIndex + i) & oldDelayBufferMask],
        );
      }
    }
    tone.supersawDelayLine = newDelayLine;
    tone.supersawDelayIndex = tone.supersawDelayLine.length;
  } else if (initializeSupersaw) {
    tone.supersawDelayLine.fill(0);
    tone.supersawDelayIndex = tone.supersawDelayLine.length;
  }
  const pulseExpressionRatio: number = Config.pwmBaseExpression / Config.supersawBaseExpression;
  supersawExpressionStart *=
    (1 + (pulseExpressionRatio - 1) * shapeStart) /
    Math.sqrt(1 + (Config.supersawVoiceCount - 1) * dynamismStart * dynamismStart);
  supersawExpressionEnd *=
    (1 + (pulseExpressionRatio - 1) * shapeEnd) /
    Math.sqrt(1 + (Config.supersawVoiceCount - 1) * dynamismEnd * dynamismEnd);

  return [supersawExpressionStart, supersawExpressionEnd];
};

const computePickedStringTone = (
  instrument: Instrument,
  instrumentState: InstrumentState,
  tone: Tone,
  transition: Transition,
  samplesPerSecond: number,
  roundedSamplesPerTick: number,
): void => {
  let stringDecayStart = tone.prevStringDecay ?? 0;
  if (tone.prevStringDecay === null) {
    const sustainEnvelopeStart: number = required(
      tone.envelopeComputer.envelopeStarts[EnvelopeComputeIndex.stringSustain],
    );
    stringDecayStart =
      1 -
      Math.min(
        1,
        (sustainEnvelopeStart * instrument.stringSustain) / (Config.stringSustainRange - 1),
      );
  }
  const sustainEnvelopeEnd: number = required(
    tone.envelopeComputer.envelopeEnds[EnvelopeComputeIndex.stringSustain],
  );
  const stringDecayEnd: number =
    1 -
    Math.min(1, (sustainEnvelopeEnd * instrument.stringSustain) / (Config.stringSustainRange - 1));
  tone.prevStringDecay = stringDecayEnd;
  if (tone.atNoteStart && !transition.continues && !tone.forceContinueAtStart) {
    tone.pickedString.delayIndex = -1;
  }
  tone.pickedString.update(
    samplesPerSecond,
    required(instrumentState.wave),
    required(tone.phaseDeltas[0]),
    required(tone.phaseDeltaScales[0]),
    roundedSamplesPerTick,
    stringDecayStart,
    stringDecayEnd,
  );
};

export type ToneComputeContext = {
  song: Song;
  samplesPerTick: number;
  samplesPerSecond: number;
  instrumentState: InstrumentState;
  bar: number;
  tick: number;
  ticksIntoBar: number;
  currentPart: number;
};
export const computeTone = (
  context: ToneComputeContext,
  tone: Tone,
  released: boolean,
  shouldFadeOutFast: boolean,
): void => {
  if (tone.note && (tone.note.pins.length < 2 || tone.note.end <= tone.note.start)) {
    tone.expression = 0;
    tone.expressionDelta = 0;
    tone.isOnLastTick = true;
    tone.passedEndOfNote = true;
    return;
  }
  const {
    instrumentState,
    song,
    samplesPerTick,
    samplesPerSecond,
    bar,
    tick,
    ticksIntoBar,
    currentPart,
  } = context;
  const { instrument } = song;
  const roundedSamplesPerTick: number = Math.ceil(samplesPerTick);
  instrumentState.awake = true;
  instrumentState.tonesAddedInThisTick = true;
  if (!instrumentState.computed) {
    instrumentState.compute(
      instrument,
      roundedSamplesPerTick,
      getInstrumentSynthFunction(instrument),
    );
  }
  const transition: Transition = instrument.getTransition();
  const chord: Chord = instrument.getChord();
  const chordExpression: number = chord.singleTone ? 1 : computeChordExpression(tone.chordSize);
  const sampleTime: number = 1 / samplesPerSecond;
  const beatsPerPart: number = 1 / Config.partsPerBeat;
  const beatsPerTick: number = beatsPerPart / Config.ticksPerPart;
  const partTimeStart: number = ticksIntoBar / Config.ticksPerPart;
  const partTimeEnd: number = (ticksIntoBar + 1) / Config.ticksPerPart;
  const songClockStart: SongEnvelopeClock = {
    songBar: bar,
    songBeats: bar * song.beatsPerBar + ticksIntoBar * beatsPerTick,
    secondsPerBeat: 60 / song.tempo,
  };
  const songClockEnd: SongEnvelopeClock = {
    ...songClockStart,
    songBeats: songClockStart.songBeats + beatsPerTick,
  };
  let specialIntervalMult: number = 1;
  tone.specialIntervalExpressionMult = 1;
  let toneIsOnLastTick: boolean = shouldFadeOutFast;
  let intervalStart: number = 0;
  let intervalEnd: number = 0;
  let fadeExpressionStart = 1;
  let fadeExpressionEnd = 1;
  let chordExpressionStart: number = chordExpression;
  let chordExpressionEnd: number = chordExpression;
  const { basePitch, baseExpression, expressionReferencePitch, pitchDamping } =
    instrumentExpressionProfile(instrument, song);
  if (
    (tone.atNoteStart && !transition.isSeamless && !tone.forceContinueAtStart) ||
    tone.freshlyAllocated
  ) {
    tone.reset();
  }
  tone.freshlyAllocated = false;
  for (let i: number = 0; i < tone.phases.length; i++) {
    tone.phaseDeltas[i] = 0;
    tone.phaseDeltaScales[i] = 0;
  }
  tone.expression = 0;
  tone.expressionDelta = 0;
  if (released) {
    const startTicksSinceReleased: number = tone.ticksSinceReleased;
    const endTicksSinceReleased: number = tone.ticksSinceReleased + 1;
    intervalEnd = tone.lastInterval;
    intervalStart = tone.lastInterval;
    const fadeOutTicks: number = Math.abs(instrument.getFadeOutTicks());
    fadeExpressionStart = noteSizeToVolumeMult(
      (1 - startTicksSinceReleased / fadeOutTicks) * Config.noteSizeMax,
    );
    fadeExpressionEnd = noteSizeToVolumeMult(
      (1 - endTicksSinceReleased / fadeOutTicks) * Config.noteSizeMax,
    );
    if (shouldFadeOutFast) {
      fadeExpressionEnd = 0;
    }
    if (tone.ticksSinceReleased + 1 >= fadeOutTicks) {
      toneIsOnLastTick = true;
    }
  } else if (tone.note === null) {
    tone.lastInterval = 0;
    tone.ticksSinceReleased = 0;
  } else if (tone.passedEndOfNote) {
    intervalStart = tone.lastInterval;
    intervalEnd = tone.lastInterval;
  } else {
    const note: Note = tone.note;
    const nextNote: Note | null = tone.nextNote;
    const noteStartPart: number = tone.noteStartPart;
    const noteEndPart: number = tone.noteEndPart;
    const endPinIndex: number = note.getEndPinIndex(currentPart);
    const startPin: NotePin = required(note.pins[endPinIndex - 1]);
    const endPin: NotePin = required(note.pins[endPinIndex]);
    const noteStartTick: number = noteStartPart * Config.ticksPerPart;
    const noteEndTick: number = noteEndPart * Config.ticksPerPart;
    const pinStart: number = (note.start + startPin.time) * Config.ticksPerPart;
    const pinEnd: number = (note.start + endPin.time) * Config.ticksPerPart;
    tone.ticksSinceReleased = 0;
    const tickTimeStart: number = currentPart * Config.ticksPerPart + tick;
    const tickTimeEnd: number = tickTimeStart + 1;
    const noteTicksPassedTickStart: number = tickTimeStart - noteStartTick;
    const noteTicksPassedTickEnd: number = tickTimeEnd - noteStartTick;
    const pinRatioStart: number =
      pinEnd > pinStart ? Math.min(1, (tickTimeStart - pinStart) / (pinEnd - pinStart)) : 1;
    const pinRatioEnd: number =
      pinEnd > pinStart ? Math.min(1, (tickTimeEnd - pinStart) / (pinEnd - pinStart)) : 1;
    intervalStart = startPin.interval + (endPin.interval - startPin.interval) * pinRatioStart;
    intervalEnd = startPin.interval + (endPin.interval - startPin.interval) * pinRatioEnd;
    tone.lastInterval = intervalEnd;
    if ((!transition.isSeamless && !tone.forceContinueAtEnd) || nextNote === null) {
      const fadeOutTicks: number = -instrument.getFadeOutTicks();
      if (fadeOutTicks > 0) {
        const noteLengthTicks: number = noteEndTick - noteStartTick;
        fadeExpressionStart *= Math.min(
          1,
          (noteLengthTicks - noteTicksPassedTickStart) / fadeOutTicks,
        );
        fadeExpressionEnd *= Math.min(1, (noteLengthTicks - noteTicksPassedTickEnd) / fadeOutTicks);
        if (tickTimeEnd >= noteStartTick + noteLengthTicks) {
          toneIsOnLastTick = true;
        }
      }
    }
  }
  tone.isOnLastTick = toneIsOnLastTick;
  const envelopeComputer: EnvelopeComputer = tone.envelopeComputer;
  envelopeComputer.computeEnvelopes(
    instrument,
    currentPart,
    instrumentState.envelopeTime,
    Config.ticksPerPart * partTimeStart,
    samplesPerTick / samplesPerSecond,
    tone,
    songClockStart,
    songClockEnd,
  );
  const envelopeStarts: number[] = tone.envelopeComputer.envelopeStarts;
  const envelopeEnds: number[] = tone.envelopeComputer.envelopeEnds;
  if (tone.note !== null && transition.slides) {
    const prevNote: Note | null = tone.prevNote;
    const nextNote: Note | null = tone.nextNote;
    if (prevNote !== null) {
      const intervalDiff: number =
        required(prevNote.pitches[tone.prevNotePitchIndex]) +
        required(prevNote.pins.at(-1)).interval -
        required(tone.pitches[0]);
      if (envelopeComputer.prevSlideStart) {
        intervalStart += intervalDiff * envelopeComputer.prevSlideRatioStart;
      }
      if (envelopeComputer.prevSlideEnd) {
        intervalEnd += intervalDiff * envelopeComputer.prevSlideRatioEnd;
      }
      if (!chord.singleTone) {
        const chordSizeDiff: number = prevNote.pitches.length - tone.chordSize;
        if (envelopeComputer.prevSlideStart) {
          chordExpressionStart = computeChordExpression(
            tone.chordSize + chordSizeDiff * envelopeComputer.prevSlideRatioStart,
          );
        }
        if (envelopeComputer.prevSlideEnd) {
          chordExpressionEnd = computeChordExpression(
            tone.chordSize + chordSizeDiff * envelopeComputer.prevSlideRatioEnd,
          );
        }
      }
    }
    if (nextNote !== null) {
      const intervalDiff: number =
        required(nextNote.pitches[tone.nextNotePitchIndex]) -
        (required(tone.pitches[0]) + required(tone.note.pins.at(-1)).interval);
      if (envelopeComputer.nextSlideStart) {
        intervalStart += intervalDiff * envelopeComputer.nextSlideRatioStart;
      }
      if (envelopeComputer.nextSlideEnd) {
        intervalEnd += intervalDiff * envelopeComputer.nextSlideRatioEnd;
      }
      if (!chord.singleTone) {
        const chordSizeDiff: number = nextNote.pitches.length - tone.chordSize;
        if (envelopeComputer.nextSlideStart) {
          chordExpressionStart = computeChordExpression(
            tone.chordSize + chordSizeDiff * envelopeComputer.nextSlideRatioStart,
          );
        }
        if (envelopeComputer.nextSlideEnd) {
          chordExpressionEnd = computeChordExpression(
            tone.chordSize + chordSizeDiff * envelopeComputer.nextSlideRatioEnd,
          );
        }
      }
    }
  }
  if ((!transition.isSeamless && !tone.forceContinueAtStart) || tone.prevNote === null) {
    const fadeInSeconds: number = instrument.getFadeInSeconds();
    if (fadeInSeconds > 0) {
      fadeExpressionStart *= Math.min(1, envelopeComputer.noteSecondsStart / fadeInSeconds);
      fadeExpressionEnd *= Math.min(1, envelopeComputer.noteSecondsEnd / fadeInSeconds);
    }
  }
  if (instrument.type === InstrumentType.drumset && tone.drumsetPitch === null) {
    tone.drumsetPitch = required(tone.pitches[0]);
    if (tone.note !== null) {
      tone.drumsetPitch += tone.note.pickMainInterval();
    }
    tone.drumsetPitch = Math.max(0, Math.min(Config.drumCount - 1, required(tone.drumsetPitch)));
  }
  let drumFilterExpression = 1;
  tone.drumFilterCount = 0;
  if (instrument.type === InstrumentType.drumset) {
    drumFilterExpression *= computeDrumsetFilter(
      instrument,
      tone,
      beatsPerPart,
      partTimeStart,
      partTimeEnd,
      songClockStart,
      songClockEnd,
      samplesPerSecond,
      roundedSamplesPerTick,
    );
  }
  drumFilterExpression = Math.min(3, drumFilterExpression);
  const freqEndRatio: number = 2 ** ((intervalEnd - intervalStart) / 12);
  const basePhaseDeltaScale: number = freqEndRatio ** (1 / roundedSamplesPerTick);
  let pitch: number = required(tone.pitches[0]);
  if (tone.pitchCount > 1 && (chord.arpeggiates || chord.customInterval)) {
    const arpeggio: number = Math.floor(instrumentState.arpTime / Config.ticksPerArpeggio);
    if (chord.customInterval) {
      const intervalOffset: number =
        required(
          tone.pitches[
            1 + getArpeggioPitchIndex(tone.pitchCount - 1, instrument.fastTwoNoteArp, arpeggio)
          ],
        ) - required(tone.pitches[0]);
      specialIntervalMult = 2 ** (intervalOffset / 12);
      tone.specialIntervalExpressionMult = 2 ** (-intervalOffset / pitchDamping);
    } else {
      pitch = required(
        tone.pitches[getArpeggioPitchIndex(tone.pitchCount, instrument.fastTwoNoteArp, arpeggio)],
      );
    }
  }
  const startPitch: number = basePitch + (pitch + intervalStart);
  const endPitch: number = basePitch + (pitch + intervalEnd);
  const pitchExpressionStart =
    tone.prevPitchExpression ?? 2 ** (-(startPitch - expressionReferencePitch) / pitchDamping);
  const pitchExpressionEnd: number = 2 ** (-(endPitch - expressionReferencePitch) / pitchDamping);
  tone.prevPitchExpression = pitchExpressionEnd;
  let settingsExpressionMult: number = baseExpression * drumFilterExpression;
  if (instrument.type === InstrumentType.noise) {
    settingsExpressionMult *= required(Config.chipNoises[instrument.chipNoise]).expression;
  }
  if (instrument.type === InstrumentType.chip) {
    settingsExpressionMult *= required(Config.chipWaves[instrument.chipWave]).expression;
  }
  if (instrument.type === InstrumentType.pwm) {
    const basePulseWidth: number = getPulseWidthRatio(instrument.pulseWidth);
    const pulseWidthStart: number =
      basePulseWidth * required(envelopeStarts[EnvelopeComputeIndex.pulseWidth]);
    const pulseWidthEnd: number =
      basePulseWidth * required(envelopeEnds[EnvelopeComputeIndex.pulseWidth]);
    tone.pulseWidth = pulseWidthStart;
    tone.pulseWidthDelta = (pulseWidthEnd - pulseWidthStart) / roundedSamplesPerTick;
  }
  if (instrument.type === InstrumentType.pickedString) {
    settingsExpressionMult *=
      2 ** (0.7 * (1 - instrument.stringSustain / (Config.stringSustainRange - 1)));
  }
  const startFreq: number = Instrument.frequencyFromPitch(startPitch);
  if (
    instrument.type === InstrumentType.chip ||
    instrument.type === InstrumentType.harmonics ||
    instrument.type === InstrumentType.pickedString ||
    instrument.type === InstrumentType.spectrum ||
    instrument.type === InstrumentType.pwm ||
    instrument.type === InstrumentType.noise
  ) {
    settingsExpressionMult *= instrument.type === InstrumentType.pickedString ? 1.4 : 0.7;
    tone.phaseDeltas[0] = startFreq * sampleTime;
    tone.phaseDeltas[1] = startFreq * sampleTime * specialIntervalMult;
    tone.phaseDeltaScales[0] = basePhaseDeltaScale;
    tone.phaseDeltaScales[1] = basePhaseDeltaScale;
  } else {
    tone.phaseDeltas[0] = startFreq * sampleTime;
    tone.phaseDeltaScales[0] = basePhaseDeltaScale;
  }
  let supersawExpressionStart: number = 1;
  let supersawExpressionEnd: number = 1;
  if (instrument.type === InstrumentType.supersaw) {
    [supersawExpressionStart, supersawExpressionEnd] = computeSupersawTone(
      instrument,
      tone,
      envelopeStarts,
      envelopeEnds,
      roundedSamplesPerTick,
      startFreq,
      sampleTime,
      freqEndRatio,
      samplesPerSecond,
    );
  }
  const expressionStart: number =
    settingsExpressionMult *
    fadeExpressionStart *
    chordExpressionStart *
    pitchExpressionStart *
    required(envelopeStarts[EnvelopeComputeIndex.noteVolume]) *
    supersawExpressionStart;
  const expressionEnd: number =
    settingsExpressionMult *
    fadeExpressionEnd *
    chordExpressionEnd *
    pitchExpressionEnd *
    required(envelopeEnds[EnvelopeComputeIndex.noteVolume]) *
    supersawExpressionEnd;
  tone.expression = expressionStart;
  tone.expressionDelta = (expressionEnd - expressionStart) / roundedSamplesPerTick;
  if (instrument.type === InstrumentType.pickedString) {
    computePickedStringTone(
      instrument,
      instrumentState,
      tone,
      transition,
      samplesPerSecond,
      roundedSamplesPerTick,
    );
  }
};
