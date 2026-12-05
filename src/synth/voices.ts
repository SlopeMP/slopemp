/*!
 * Adapted from UltraBox 91b4bc1988e605ba5f5009f557e52ccb33975754.
 * Copyright (c) 2012-2022 John Nesky and contributing authors.
 * SPDX-License-Identifier: MIT
 * See ../../license/ultrabox-MIT.txt for the full license.
 */
import { required } from "../model";
import { Config, InstrumentType } from "./config";
import type { DynamicBiquadFilter } from "./filtering";
import type { Instrument } from "./score";
import { InstrumentState, type SynthFunction, type Tone } from "./tone";
const epsilon = 1e-24;
const interpolateWaveIntegral = (
  wave: Float32Array,
  waveLength: number,
  waveMask: number,
  phase: number,
): number => {
  const whole = Math.trunc(phase);
  const index = waveMask !== 0 && whole >= 0 ? whole & waveMask : whole % waveLength;
  const start = required(wave[index]);
  return start + (required(wave[index + 1]) - start) * (phase - whole);
};

const wrapSawPhase = (phase: number): number => {
  // Supersaw phases start nonnegative and only advance by positive steps.
  if (phase < 1) {
    return phase;
  }
  return phase < 2 ? phase - 1 : phase % 1;
};

const samplePulse = (phase: number, width: number, step: number): number => {
  const start = phase % 1;
  const end = (phase + width) % 1;
  let sample = end - start;
  if (start < step) {
    const t = start / step;
    sample += (t + t - t * t - 1) * 0.5;
  } else if (start > 1 - step) {
    const t = (start - 1) / step;
    sample += (t + t + t * t + 1) * 0.5;
  }
  if (end < step) {
    const t = end / step;
    sample -= (t + t - t * t - 1) * 0.5;
  } else if (end > 1 - step) {
    const t = (end - 1) / step;
    sample -= (t + t + t * t + 1) * 0.5;
  }
  return sample;
};

const zeroIfSubnormal = (value: number): number =>
  !Number.isFinite(value) || Math.abs(value) < epsilon ? 0 : value;

const applyDrumFilter = (
  initialSample: number,
  initialInput1: number,
  initialInput2: number,
  filterCount: number,
  filters: DynamicBiquadFilter[],
): number => {
  let input1 = initialInput1;

  let input2 = initialInput2;

  let sample = initialSample;

  for (let i: number = 0; i < filterCount; i++) {
    const filter: DynamicBiquadFilter = required(filters[i]);
    const output1: number = filter.output1;
    const output2: number = filter.output2;
    const a1: number = filter.a1;
    const a2: number = filter.a2;
    const b0: number = filter.b0;
    const b1: number = filter.b1;
    const b2: number = filter.b2;
    sample = b0 * sample + b1 * input1 + b2 * input2 - a1 * output1 - a2 * output2;
    filter.a1 = a1 + filter.a1Delta;
    filter.a2 = a2 + filter.a2Delta;
    filter.b0 = b0 * filter.b0Delta;
    filter.b1 = b1 * filter.b1Delta;
    filter.b2 = b2 * filter.b2Delta;
    filter.output2 = output1;
    filter.output1 = sample;
    input2 = output2;
    input1 = output1;
  }
  return sample;
};

export const integratedWaveSynth = (
  monoBuffer: Float32Array,
  bufferIndex: number,
  runLength: number,
  tone: Tone,
  instrumentState: InstrumentState,
): void => {
  const data = monoBuffer;
  const wave = required(instrumentState.wave);
  const waveLength = wave.length - 1;
  const waveMask = (waveLength & (waveLength - 1)) === 0 ? waveLength - 1 : 0;
  const intervalExpression = tone.specialIntervalExpressionMult;
  if (!required(instrumentState.chord).customInterval) {
    tone.phases[1] = required(tone.phases[0]);
  }
  let phaseDeltaA = required(tone.phaseDeltas[0]) * waveLength;
  let phaseDeltaB = required(tone.phaseDeltas[1]) * waveLength;
  const phaseDeltaScaleA = required(tone.phaseDeltaScales[0]);
  const phaseDeltaScaleB = required(tone.phaseDeltaScales[1]);
  let phaseA = (required(tone.phases[0]) % 1) * waveLength;
  let phaseB = (required(tone.phases[1]) % 1) * waveLength;
  const sharedPhase =
    phaseA === phaseB && phaseDeltaA === phaseDeltaB && phaseDeltaScaleA === phaseDeltaScaleB;
  let previousA = interpolateWaveIntegral(wave, waveLength, waveMask, phaseA);
  let previousB = sharedPhase
    ? previousA
    : interpolateWaveIntegral(wave, waveLength, waveMask, phaseB);
  let { expression } = tone;
  const { expressionDelta } = tone;
  const stopIndex = bufferIndex + runLength;
  for (let sampleIndex = bufferIndex; sampleIndex < stopIndex; sampleIndex++) {
    phaseA += phaseDeltaA;
    const nextA = interpolateWaveIntegral(wave, waveLength, waveMask, phaseA);
    const waveA = (nextA - previousA) / phaseDeltaA;
    previousA = nextA;
    phaseDeltaA *= phaseDeltaScaleA;
    let waveB = waveA;
    if (!sharedPhase) {
      phaseB += phaseDeltaB;
      const nextB = interpolateWaveIntegral(wave, waveLength, waveMask, phaseB);
      waveB = (nextB - previousB) / phaseDeltaB;
      previousB = nextB;
      phaseDeltaB *= phaseDeltaScaleB;
    }
    const input = waveA + waveB * intervalExpression;
    const output = input * expression;
    expression += expressionDelta;
    data[sampleIndex] = required(data[sampleIndex]) + output;
  }
  tone.phases[0] = phaseA / waveLength;
  tone.phases[1] = (sharedPhase ? phaseA : phaseB) / waveLength;
  tone.phaseDeltas[0] = phaseDeltaA / waveLength;
  tone.phaseDeltas[1] = (sharedPhase ? phaseDeltaA : phaseDeltaB) / waveLength;
  tone.expression = expression;
};

export const pickedStringSynth = (
  monoBuffer: Float32Array,
  bufferIndex: number,
  runLength: number,
  tone: Tone,
  _instrumentState: InstrumentState,
): void => {
  const data = monoBuffer;
  let { expression } = tone;

  const { pickedString } = tone;
  const { length } = required(pickedString.delayLine);
  pickedString.delayIndex = (pickedString.delayIndex & (length - 1)) + length;

  for (let sampleIndex = bufferIndex; sampleIndex < bufferIndex + runLength; sampleIndex++) {
    const delayLine = required(pickedString.delayLine);
    const mask = Math.trunc(delayLine.length - 1);
    const safeDelay = Number.isFinite(pickedString.prevDelayLength)
      ? Math.max(1, Math.min(length - 2, pickedString.prevDelayLength))
      : 1;
    const targetSampleTime = pickedString.delayIndex - safeDelay;
    const lowerIndex = Math.trunc(targetSampleTime + 0.125);
    const upperIndex = lowerIndex + 1;
    const fractionalDelay = upperIndex - targetSampleTime;
    const fractionalDelayG = (1 - fractionalDelay) / (1 + fractionalDelay);
    let prevInput = required(delayLine[lowerIndex & mask]);
    let delayedInput = required(delayLine[upperIndex & mask]);
    if (!Number.isFinite(prevInput) || !Number.isFinite(delayedInput)) {
      pickedString.clearFeedback();
      prevInput = 0;
      delayedInput = 0;
    }
    pickedString.fractionalDelaySample =
      fractionalDelayG * delayedInput +
      prevInput -
      fractionalDelayG * pickedString.fractionalDelaySample;
    pickedString.allPassSample =
      pickedString.fractionalDelaySample * pickedString.allPassG +
      pickedString.allPassPrevInput -
      pickedString.allPassG * pickedString.allPassSample;
    pickedString.allPassPrevInput = pickedString.fractionalDelaySample;
    const sustainFilterPrevOutput1 = pickedString.sustainFilterSample;
    pickedString.sustainFilterSample =
      pickedString.sustainFilterB0 * pickedString.allPassSample +
      pickedString.sustainFilterB1 * pickedString.sustainFilterPrevInput1 +
      pickedString.sustainFilterB2 * pickedString.sustainFilterPrevInput2 -
      pickedString.sustainFilterA1 * pickedString.sustainFilterSample -
      pickedString.sustainFilterA2 * pickedString.sustainFilterPrevOutput2;
    pickedString.sustainFilterPrevOutput2 = sustainFilterPrevOutput1;
    pickedString.sustainFilterPrevInput2 = pickedString.sustainFilterPrevInput1;
    pickedString.sustainFilterPrevInput1 = pickedString.allPassSample;
    delayLine[pickedString.delayIndex & mask] =
      required(delayLine[pickedString.delayIndex & mask]) + pickedString.sustainFilterSample;
    // Float32 storage can overflow even when the double precision feedback is finite.
    if (
      !Number.isFinite(delayLine[pickedString.delayIndex & mask]) ||
      !Number.isFinite(pickedString.fractionalDelaySample)
    ) {
      pickedString.clearFeedback();
    }
    delayLine[(pickedString.delayIndex + pickedString.delayResetOffset) & mask] = 0;
    pickedString.delayIndex++;

    pickedString.prevDelayLength += pickedString.delayLengthDelta;
    pickedString.allPassG += pickedString.allPassGDelta;
    pickedString.sustainFilterA1 += pickedString.sustainFilterA1Delta;
    pickedString.sustainFilterA2 += pickedString.sustainFilterA2Delta;
    pickedString.sustainFilterB0 += pickedString.sustainFilterB0Delta;
    pickedString.sustainFilterB1 += pickedString.sustainFilterB1Delta;
    pickedString.sustainFilterB2 += pickedString.sustainFilterB2Delta;

    const input = tone.pickedString.fractionalDelaySample * expression;
    data[sampleIndex] = required(data[sampleIndex]) + input;
    expression += tone.expressionDelta;
  }

  pickedString.allPassSample = zeroIfSubnormal(pickedString.allPassSample);
  pickedString.allPassPrevInput = zeroIfSubnormal(pickedString.allPassPrevInput);
  pickedString.sustainFilterSample = zeroIfSubnormal(pickedString.sustainFilterSample);
  pickedString.sustainFilterPrevOutput2 = zeroIfSubnormal(pickedString.sustainFilterPrevOutput2);
  pickedString.sustainFilterPrevInput1 = zeroIfSubnormal(pickedString.sustainFilterPrevInput1);
  pickedString.sustainFilterPrevInput2 = zeroIfSubnormal(pickedString.sustainFilterPrevInput2);
  pickedString.fractionalDelaySample = zeroIfSubnormal(pickedString.fractionalDelaySample);

  tone.expression = expression;
};

export const mixInstrument = (
  monoBuffer: Float32Array,
  outputDataL: Float64Array,
  outputDataR: Float64Array,
  bufferIndex: number,
  runLength: number,
  instrumentState: InstrumentState,
): void => {
  const mono = monoBuffer;
  let { inputFadeVolume } = instrumentState;
  const { mixVolume, inputFadeVolumeDelta } = instrumentState;
  const stopIndex = bufferIndex + runLength;
  for (let sampleIndex = bufferIndex; sampleIndex < stopIndex; sampleIndex++) {
    const sample = required(mono[sampleIndex]) * inputFadeVolume * mixVolume;
    mono[sampleIndex] = 0;
    outputDataL[sampleIndex] = required(outputDataL[sampleIndex]) + sample;
    outputDataR[sampleIndex] = required(outputDataR[sampleIndex]) + sample;
    inputFadeVolume += inputFadeVolumeDelta;
  }
  instrumentState.inputFadeVolume = inputFadeVolume;
};

export const pulseWidthSynth = (
  monoBuffer: Float32Array,
  bufferIndex: number,
  roundedSamplesPerTick: number,
  tone: Tone,
  instrumentState: InstrumentState,
): void => {
  const data: Float32Array = monoBuffer;
  const intervalExpression: number = tone.specialIntervalExpressionMult;
  if (!required(instrumentState.chord).customInterval) {
    tone.phases[1] = required(tone.phases[0]);
  }
  let phaseDeltaA: number = required(tone.phaseDeltas[0]);
  let phaseDeltaB: number = required(tone.phaseDeltas[1]);
  const phaseDeltaScaleA: number = required(tone.phaseDeltaScales[0]);
  const phaseDeltaScaleB: number = required(tone.phaseDeltaScales[1]);
  let expression: number = tone.expression;
  const expressionDelta: number = tone.expressionDelta;
  let phaseA: number = required(tone.phases[0]) % 1;
  let phaseB: number = required(tone.phases[1]) % 1;
  const sharedPhase =
    Object.is(phaseA, phaseB) &&
    phaseDeltaA === phaseDeltaB &&
    phaseDeltaScaleA === phaseDeltaScaleB;
  let pulseWidth: number = tone.pulseWidth;
  const pulseWidthDelta: number = tone.pulseWidthDelta;
  const stopIndex: number = bufferIndex + roundedSamplesPerTick;
  for (let sampleIndex: number = bufferIndex; sampleIndex < stopIndex; sampleIndex++) {
    const pulseA = samplePulse(phaseA, pulseWidth, phaseDeltaA);
    const pulseB = sharedPhase ? pulseA : samplePulse(phaseB, pulseWidth, phaseDeltaB);
    const inputSample = pulseA + pulseB * intervalExpression;
    phaseA += phaseDeltaA;
    phaseDeltaA *= phaseDeltaScaleA;
    if (!sharedPhase) {
      phaseB += phaseDeltaB;
      phaseDeltaB *= phaseDeltaScaleB;
    }
    pulseWidth += pulseWidthDelta;
    const output: number = inputSample * expression;
    expression += expressionDelta;
    data[sampleIndex] = required(data[sampleIndex]) + output;
  }
  tone.phases[0] = phaseA;
  tone.phases[1] = sharedPhase ? phaseA : phaseB;
  tone.phaseDeltas[0] = phaseDeltaA;
  tone.phaseDeltas[1] = sharedPhase ? phaseDeltaA : phaseDeltaB;
  tone.expression = expression;
  tone.pulseWidth = pulseWidth;
};

export const supersawSynth = (
  monoBuffer: Float32Array,
  bufferIndex: number,
  runLength: number,
  tone: Tone,
): void => {
  const data: Float32Array = monoBuffer;
  const voiceCount = Config.supersawVoiceCount;
  let phaseDelta: number = required(tone.phaseDeltas[0]);
  const phaseDeltaScale: number = required(tone.phaseDeltaScales[0]);
  let expression: number = tone.expression;
  const expressionDelta: number = tone.expressionDelta;
  const { phases } = tone;
  let dynamism: number = tone.supersawDynamism;
  const dynamismDelta: number = tone.supersawDynamismDelta;
  const unisonDetunes = tone.supersawUnisonDetunes;
  let shape: number = tone.supersawShape;
  const shapeDelta: number = tone.supersawShapeDelta;
  const usesShape = shape !== 0 || shapeDelta !== 0;
  let delayLength: number = tone.supersawDelayLength;
  const delayLengthDelta: number = tone.supersawDelayLengthDelta;
  const delayLine: Float32Array = required(tone.supersawDelayLine);
  const delayBufferMask: number = Math.trunc(delayLine.length - 1);
  let delayIndex: number = Math.trunc(tone.supersawDelayIndex);
  delayIndex = (delayIndex & delayBufferMask) + delayLine.length;
  const stopIndex: number = bufferIndex + runLength;
  for (let sampleIndex: number = bufferIndex; sampleIndex < stopIndex; sampleIndex++) {
    const phase: number = wrapSawPhase(required(phases[0]) + phaseDelta);
    let supersawSample: number = phase - 0.5 * (1 + (voiceCount - 1) * dynamism);
    if (phase < phaseDelta) {
      const t: number = phase / phaseDelta;
      supersawSample -= (t + t - t * t - 1) * 0.5;
    } else if (phase > 1 - phaseDelta) {
      const t: number = (phase - 1) / phaseDelta;
      supersawSample -= (t + t + t * t + 1) * 0.5;
    }

    phases[0] = phase;
    for (let i: number = 1; i < voiceCount; i++) {
      const detunedStep = phaseDelta * required(unisonDetunes[i]);
      const detunedPhase = wrapSawPhase(required(phases[i]) + detunedStep);
      supersawSample += detunedPhase * dynamism;
      if (detunedPhase < detunedStep) {
        const t = detunedPhase / detunedStep;
        supersawSample -= (t + t - t * t - 1) * 0.5 * dynamism;
      } else if (detunedPhase > 1 - detunedStep) {
        const t = (detunedPhase - 1) / detunedStep;
        supersawSample -= (t + t + t * t + 1) * 0.5 * dynamism;
      }

      phases[i] = detunedPhase;
    }
    // Retain history so enabling shape during playback has samples to read.
    delayLine[delayIndex & delayBufferMask] = supersawSample;
    let inputSample = supersawSample;
    if (usesShape) {
      const delaySampleTime = delayIndex - delayLength;
      const lowerIndex = Math.trunc(delaySampleTime);
      const delayRatio = delaySampleTime - lowerIndex;
      const prevDelaySample = required(delayLine[lowerIndex & delayBufferMask]);
      const nextDelaySample = required(delayLine[(lowerIndex + 1) & delayBufferMask]);
      const delaySample = prevDelaySample + (nextDelaySample - prevDelaySample) * delayRatio;
      inputSample -= delaySample * shape;
      shape += shapeDelta;
    }
    delayIndex++;
    phaseDelta *= phaseDeltaScale;
    dynamism += dynamismDelta;
    delayLength += delayLengthDelta;
    const output: number = inputSample * expression;
    expression += expressionDelta;
    data[sampleIndex] = required(data[sampleIndex]) + output;
  }
  tone.phaseDeltas[0] = phaseDelta;
  tone.expression = expression;
  tone.supersawDynamism = dynamism;
  tone.supersawShape = shape;
  tone.supersawDelayLength = delayLength;
  tone.supersawDelayIndex = delayIndex;
};

export const noiseSynth = (
  monoBuffer: Float32Array,
  bufferIndex: number,
  runLength: number,
  tone: Tone,
  instrumentState: InstrumentState,
): void => {
  const data: Float32Array = monoBuffer;
  const wave: Float32Array = required(instrumentState.wave);
  const intervalExpression: number = tone.specialIntervalExpressionMult;
  if (!required(instrumentState.chord).customInterval) {
    tone.phases[1] = required(tone.phases[0]);
  }
  let phaseDeltaA: number = required(tone.phaseDeltas[0]);
  let phaseDeltaB: number = required(tone.phaseDeltas[1]);
  const phaseDeltaScaleA: number = required(tone.phaseDeltaScales[0]);
  const phaseDeltaScaleB: number = required(tone.phaseDeltaScales[1]);
  let expression: number = tone.expression;
  const expressionDelta: number = tone.expressionDelta;
  let phaseA: number = (required(tone.phases[0]) % 1) * Config.chipNoiseLength;
  let phaseB: number = (required(tone.phases[1]) % 1) * Config.chipNoiseLength;
  if (tone.phases[0] === 0) {
    phaseA = Math.random() * Config.chipNoiseLength;
    if (!required(instrumentState.chord).customInterval) {
      phaseB = phaseA;
    }
  }
  if (tone.phases[1] === 0 && required(instrumentState.chord).customInterval) {
    phaseB = Math.random() * Config.chipNoiseLength;
  }
  const phaseMask: number = Config.chipNoiseLength - 1;
  let noiseSampleA: number = tone.noiseSampleA;
  let noiseSampleB: number = tone.noiseSampleB;
  const pitchRelativefilterA: number = Math.min(
    1,
    phaseDeltaA * instrumentState.noisePitchFilterMult,
  );
  const pitchRelativefilterB: number = Math.min(
    1,
    phaseDeltaB * instrumentState.noisePitchFilterMult,
  );
  const stopIndex: number = bufferIndex + runLength;
  for (let sampleIndex: number = bufferIndex; sampleIndex < stopIndex; sampleIndex++) {
    const waveSampleA: number = required(wave[phaseA & phaseMask]);
    const waveSampleB: number = required(wave[phaseB & phaseMask]);
    noiseSampleA += (waveSampleA - noiseSampleA) * pitchRelativefilterA;
    noiseSampleB += (waveSampleB - noiseSampleB) * pitchRelativefilterB;
    const inputSample: number = noiseSampleA + noiseSampleB * intervalExpression;
    phaseA += phaseDeltaA;
    phaseB += phaseDeltaB;
    phaseDeltaA *= phaseDeltaScaleA;
    phaseDeltaB *= phaseDeltaScaleB;
    const output: number = inputSample * expression;
    expression += expressionDelta;
    data[sampleIndex] = required(data[sampleIndex]) + output;
  }
  tone.phases[0] = phaseA / Config.chipNoiseLength;
  tone.phases[1] = phaseB / Config.chipNoiseLength;
  tone.phaseDeltas[0] = phaseDeltaA;
  tone.phaseDeltas[1] = phaseDeltaB;
  tone.expression = expression;
  tone.noiseSampleA = noiseSampleA;
  tone.noiseSampleB = noiseSampleB;
};

const findRandomZeroCrossing = (wave: Float32Array, waveLength: number): number => {
  let phase: number = Math.random() * waveLength;
  const phaseMask: number = waveLength - 1;
  let indexPrev: number = phase & phaseMask;
  let wavePrev: number = required(wave[indexPrev]);
  const stride: number = 16;
  for (let attemptsRemaining: number = 128; attemptsRemaining > 0; attemptsRemaining--) {
    const indexNext: number = (indexPrev + stride) & phaseMask;
    const waveNext: number = required(wave[indexNext]);
    if (wavePrev * waveNext <= 0) {
      for (let i: number = 0; i < stride; i++) {
        const innerIndexNext: number = (indexPrev + 1) & phaseMask;
        const innerWaveNext: number = required(wave[innerIndexNext]);
        if (wavePrev * innerWaveNext <= 0) {
          const slope: number = innerWaveNext - wavePrev;
          phase = indexPrev;
          if (Math.abs(slope) > 0.00000001) {
            phase += -wavePrev / slope;
          }
          phase = Math.max(0, phase) % waveLength;
          break;
        } else {
          indexPrev = innerIndexNext;
          wavePrev = innerWaveNext;
        }
      }
      break;
    } else {
      indexPrev = indexNext;
      wavePrev = waveNext;
    }
  }
  return phase;
};

const sanitizeDrumFilters = (filters: DynamicBiquadFilter[]): void => {
  let reset: boolean = false;
  for (const filter of filters) {
    const output1: number = Math.abs(filter.output1);
    const output2: number = Math.abs(filter.output2);
    if (!(output1 < 100) || !(output2 < 100)) {
      reset = true;
      break;
    }
    if (output1 < epsilon) {
      filter.output1 = 0;
    }
    if (output2 < epsilon) {
      filter.output2 = 0;
    }
  }
  if (reset) {
    for (const filter of filters) {
      filter.output1 = 0;
      filter.output2 = 0;
    }
  }
};

export const spectrumSynth = (
  monoBuffer: Float32Array,
  bufferIndex: number,
  runLength: number,
  tone: Tone,
  instrumentState: InstrumentState,
): void => {
  const data: Float32Array = monoBuffer;
  const wave: Float32Array = required(instrumentState.wave);
  const samplesInPeriod: number = 1 << 7;
  const intervalExpression: number = tone.specialIntervalExpressionMult;
  if (!required(instrumentState.chord).customInterval) {
    tone.phases[1] = required(tone.phases[0]);
  }
  let phaseDeltaA: number = required(tone.phaseDeltas[0]) * samplesInPeriod;
  let phaseDeltaB: number = required(tone.phaseDeltas[1]) * samplesInPeriod;
  const phaseDeltaScaleA: number = required(tone.phaseDeltaScales[0]);
  const phaseDeltaScaleB: number = required(tone.phaseDeltaScales[1]);
  let expression: number = tone.expression;
  const expressionDelta: number = tone.expressionDelta;
  let noiseSampleA: number = tone.noiseSampleA;
  let noiseSampleB: number = tone.noiseSampleB;
  let phaseA: number = (required(tone.phases[0]) % 1) * Config.spectrumNoiseLength;
  let phaseB: number = (required(tone.phases[1]) % 1) * Config.spectrumNoiseLength;
  if (tone.phases[0] === 0) {
    phaseA = findRandomZeroCrossing(wave, Config.spectrumNoiseLength) + phaseDeltaA;
    if (!required(instrumentState.chord).customInterval) {
      phaseB = phaseA;
    }
  }
  if (tone.phases[1] === 0 && required(instrumentState.chord).customInterval) {
    phaseB = findRandomZeroCrossing(wave, Config.spectrumNoiseLength) + phaseDeltaB;
  }
  const phaseMask: number = Config.spectrumNoiseLength - 1;
  const pitchRelativefilterA: number = Math.min(1, phaseDeltaA);
  const pitchRelativefilterB: number = Math.min(1, phaseDeltaB);
  const stopIndex: number = bufferIndex + runLength;
  for (let sampleIndex: number = bufferIndex; sampleIndex < stopIndex; sampleIndex++) {
    const phaseAInt: number = Math.trunc(phaseA);
    const phaseBInt: number = Math.trunc(phaseB);
    const indexA: number = phaseAInt & phaseMask;
    const indexB: number = phaseBInt & phaseMask;
    let waveSampleA: number = required(wave[indexA]);
    let waveSampleB: number = required(wave[indexB]);
    const phaseRatioA: number = phaseA - phaseAInt;
    const phaseRatioB: number = phaseB - phaseBInt;
    waveSampleA += (required(wave[indexA + 1]) - waveSampleA) * phaseRatioA;
    waveSampleB += (required(wave[indexB + 1]) - waveSampleB) * phaseRatioB;
    noiseSampleA += (waveSampleA - noiseSampleA) * pitchRelativefilterA;
    noiseSampleB += (waveSampleB - noiseSampleB) * pitchRelativefilterB;
    const inputSample: number = noiseSampleA + noiseSampleB * intervalExpression;
    phaseA += phaseDeltaA;
    phaseB += phaseDeltaB;
    phaseDeltaA *= phaseDeltaScaleA;
    phaseDeltaB *= phaseDeltaScaleB;
    const output: number = inputSample * expression;
    expression += expressionDelta;
    data[sampleIndex] = required(data[sampleIndex]) + output;
  }
  tone.phases[0] = phaseA / Config.spectrumNoiseLength;
  tone.phases[1] = phaseB / Config.spectrumNoiseLength;
  tone.phaseDeltas[0] = phaseDeltaA / samplesInPeriod;
  tone.phaseDeltas[1] = phaseDeltaB / samplesInPeriod;
  tone.expression = expression;
  tone.noiseSampleA = noiseSampleA;
  tone.noiseSampleB = noiseSampleB;
};

export const drumsetSynth = (
  monoBuffer: Float32Array,
  bufferIndex: number,
  runLength: number,
  tone: Tone,
  instrumentState: InstrumentState,
): void => {
  const data: Float32Array = monoBuffer;
  const wave: Float32Array = instrumentState.getDrumsetWave(required(tone.drumsetPitch));
  const referenceDelta: number = InstrumentState.drumsetIndexReferenceDelta(
    required(tone.drumsetPitch),
  );
  let phaseDelta: number = required(tone.phaseDeltas[0]) / referenceDelta;
  const phaseDeltaScale: number = required(tone.phaseDeltaScales[0]);
  let expression: number = tone.expression;
  const expressionDelta: number = tone.expressionDelta;
  const filters: DynamicBiquadFilter[] = tone.drumFilters;
  const filterCount: number = Math.trunc(tone.drumFilterCount);
  let initialFilterInput1: number = tone.drumFilterInput1;
  let initialFilterInput2: number = tone.drumFilterInput2;
  let phase: number = (required(tone.phases[0]) % 1) * Config.spectrumNoiseLength;
  if (tone.phases[0] === 0) {
    phase = findRandomZeroCrossing(wave, Config.spectrumNoiseLength) + phaseDelta;
  }
  const phaseMask: number = Config.spectrumNoiseLength - 1;
  const stopIndex: number = bufferIndex + runLength;
  for (let sampleIndex: number = bufferIndex; sampleIndex < stopIndex; sampleIndex++) {
    const phaseInt: number = Math.trunc(phase);
    const index: number = phaseInt & phaseMask;
    let noiseSample: number = required(wave[index]);
    const phaseRatio: number = phase - phaseInt;
    noiseSample += (required(wave[index + 1]) - noiseSample) * phaseRatio;
    const inputSample: number = noiseSample;
    const sample: number = applyDrumFilter(
      inputSample,
      initialFilterInput1,
      initialFilterInput2,
      filterCount,
      filters,
    );
    initialFilterInput2 = initialFilterInput1;
    initialFilterInput1 = inputSample;
    phase += phaseDelta;
    phaseDelta *= phaseDeltaScale;
    const output: number = sample * expression;
    expression += expressionDelta;
    data[sampleIndex] = required(data[sampleIndex]) + output;
  }
  tone.phases[0] = phase / Config.spectrumNoiseLength;
  tone.phaseDeltas[0] = phaseDelta * referenceDelta;
  tone.expression = expression;
  sanitizeDrumFilters(filters);
  tone.drumFilterInput1 = initialFilterInput1;
  tone.drumFilterInput2 = initialFilterInput2;
};

export const getInstrumentSynthFunction = (instrument: Instrument): SynthFunction => {
  switch (instrument.type) {
    case InstrumentType.chip: {
      return integratedWaveSynth;
    }
    case InstrumentType.noise: {
      return noiseSynth;
    }
    case InstrumentType.spectrum: {
      return spectrumSynth;
    }
    case InstrumentType.drumset: {
      return drumsetSynth;
    }
    case InstrumentType.harmonics: {
      return integratedWaveSynth;
    }
    case InstrumentType.pwm: {
      return pulseWidthSynth;
    }
    case InstrumentType.pickedString: {
      return pickedStringSynth;
    }
    case InstrumentType.supersaw: {
      return supersawSynth;
    }
    default: {
      throw new Error("Unsupported instrument type.");
    }
  }
};
