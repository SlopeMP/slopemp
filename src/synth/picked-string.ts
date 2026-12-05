/*!
 * Adapted from UltraBox 91b4bc1988e605ba5f5009f557e52ccb33975754.
 * Copyright (c) 2012-2022 John Nesky and contributing authors.
 * SPDX-License-Identifier: MIT
 * See ../../license/ultrabox-MIT.txt for the full license.
 */
import { required } from "../model";
import { Config } from "./config";
import { fittingPowerOfTwo } from "./custom-waves";
import { FilterCoefficients, FrequencyResponse } from "./filtering";
import { Instrument } from "./score";

const tempFilterStartCoefficients = new FilterCoefficients();
const tempFilterEndCoefficients = new FilterCoefficients();
const tempFrequencyResponse = new FrequencyResponse();

export class PickedString {
  public delayLine: Float32Array | null = null;

  public delayIndex: number = 0;

  public allPassSample: number = 0;

  public allPassPrevInput: number = 0;

  public sustainFilterSample: number = 0;

  public sustainFilterPrevOutput2: number = 0;

  public sustainFilterPrevInput1: number = 0;

  public sustainFilterPrevInput2: number = 0;

  public fractionalDelaySample: number = 0;

  public prevDelayLength: number = 0;

  public delayLengthDelta: number = 0;

  public delayResetOffset: number = 0;

  public allPassG: number = 0;

  public allPassGDelta: number = 0;

  public sustainFilterA1: number = 0;

  public sustainFilterA1Delta: number = 0;

  public sustainFilterA2: number = 0;

  public sustainFilterA2Delta: number = 0;

  public sustainFilterB0: number = 0;

  public sustainFilterB0Delta: number = 0;

  public sustainFilterB1: number = 0;

  public sustainFilterB1Delta: number = 0;

  public sustainFilterB2: number = 0;

  public sustainFilterB2Delta: number = 0;

  public constructor() {
    this.reset();
  }

  public reset(): void {
    this.delayIndex = -1;
    this.clearFeedback();
    this.prevDelayLength = -1;
    this.delayResetOffset = 0;
  }

  public clearFeedback(): void {
    this.delayLine?.fill(0);
    this.allPassSample = 0;
    this.allPassPrevInput = 0;
    this.sustainFilterSample = 0;
    this.sustainFilterPrevOutput2 = 0;
    this.sustainFilterPrevInput1 = 0;
    this.sustainFilterPrevInput2 = 0;
    this.fractionalDelaySample = 0;
  }

  public update(
    samplesPerSecond: number,
    impulseWave: Float32Array,
    phaseDelta: number,
    phaseDeltaScale: number,
    roundedSamplesPerTick: number,
    stringDecayStart: number,
    stringDecayEnd: number,
  ): void {
    const allPassCenter: number =
      (2 * Math.PI * Config.pickedStringDispersionCenterFreq) / samplesPerSecond;
    const prevDelayLength: number = this.prevDelayLength;
    // Bound inaudible extremes before phase-delay division and buffer allocation.
    const boundedPhaseDelta = (value: number): number => {
      const minimum = 1 / Math.max(4, samplesPerSecond * 8);
      return Number.isFinite(value) ? Math.max(minimum, Math.min(0.5, value)) : 0.5;
    };
    const phaseDeltaStart: number = boundedPhaseDelta(phaseDelta);
    const phaseDeltaEnd: number = boundedPhaseDelta(
      phaseDeltaStart * phaseDeltaScale ** roundedSamplesPerTick,
    );
    const radiansPerSampleStart: number = Math.PI * 2 * phaseDeltaStart;
    const radiansPerSampleEnd: number = Math.PI * 2 * phaseDeltaEnd;
    const centerHarmonicStart: number = radiansPerSampleStart * 2;
    const centerHarmonicEnd: number = radiansPerSampleEnd * 2;
    const allPassRadiansStart: number = Math.min(
      Math.PI,
      radiansPerSampleStart *
        Config.pickedStringDispersionFreqMult *
        (allPassCenter / radiansPerSampleStart) ** Config.pickedStringDispersionFreqScale,
    );
    const allPassRadiansEnd: number = Math.min(
      Math.PI,
      radiansPerSampleEnd *
        Config.pickedStringDispersionFreqMult *
        (allPassCenter / radiansPerSampleEnd) ** Config.pickedStringDispersionFreqScale,
    );
    const shelfRadians: number = (2 * Math.PI * Config.pickedStringShelfHz) / samplesPerSecond;
    const decayCurveStart: number = (100 ** stringDecayStart - 1) / 99;
    const decayCurveEnd: number = (100 ** stringDecayEnd - 1) / 99;

    const registerShelfCenter: number = 15.6;

    const decayRateStart: number = Math.max(
      Number.MIN_VALUE,
      0.5 **
        (decayCurveStart *
          (shelfRadians / (radiansPerSampleStart * registerShelfCenter)) *
          registerShelfCenter),
    );
    const decayRateEnd: number = Math.max(
      Number.MIN_VALUE,
      0.5 **
        (decayCurveEnd *
          (shelfRadians / (radiansPerSampleEnd * registerShelfCenter)) *
          registerShelfCenter),
    );
    const expressionDecayStart: number = decayRateStart ** 0.002;
    const expressionDecayEnd: number = decayRateEnd ** 0.002;
    tempFilterStartCoefficients.allPass1stOrderInvertPhaseAbove(allPassRadiansStart);
    tempFrequencyResponse.analyze(tempFilterStartCoefficients, centerHarmonicStart);
    const allPassGStart: number = required(tempFilterStartCoefficients.b[0]);
    const allPassPhaseDelayStart: number = -tempFrequencyResponse.angle() / centerHarmonicStart;
    tempFilterEndCoefficients.allPass1stOrderInvertPhaseAbove(allPassRadiansEnd);
    tempFrequencyResponse.analyze(tempFilterEndCoefficients, centerHarmonicEnd);
    const allPassGEnd: number = required(tempFilterEndCoefficients.b[0]);
    const allPassPhaseDelayEnd: number = -tempFrequencyResponse.angle() / centerHarmonicEnd;
    const shelfGainStart = Math.max(1e-12, decayRateStart ** Config.stringDecayRate);
    const shelfGainEnd = Math.max(1e-12, decayRateEnd ** Config.stringDecayRate);
    tempFilterStartCoefficients.highShelf2ndOrder(shelfRadians, shelfGainStart, 0.5);
    tempFilterEndCoefficients.highShelf2ndOrder(shelfRadians, shelfGainEnd, 0.5);
    tempFrequencyResponse.analyze(tempFilterStartCoefficients, centerHarmonicStart);
    const sustainFilterA1Start: number = required(tempFilterStartCoefficients.a[1]);
    const sustainFilterA2Start: number = required(tempFilterStartCoefficients.a[2]);
    const sustainFilterB0Start: number =
      required(tempFilterStartCoefficients.b[0]) * expressionDecayStart;
    const sustainFilterB1Start: number =
      required(tempFilterStartCoefficients.b[1]) * expressionDecayStart;
    const sustainFilterB2Start: number =
      required(tempFilterStartCoefficients.b[2]) * expressionDecayStart;
    const sustainFilterPhaseDelayStart: number =
      -tempFrequencyResponse.angle() / centerHarmonicStart;
    tempFrequencyResponse.analyze(tempFilterEndCoefficients, centerHarmonicEnd);
    const sustainFilterA1End: number = required(tempFilterEndCoefficients.a[1]);
    const sustainFilterA2End: number = required(tempFilterEndCoefficients.a[2]);
    const sustainFilterB0End: number =
      required(tempFilterEndCoefficients.b[0]) * expressionDecayEnd;
    const sustainFilterB1End: number =
      required(tempFilterEndCoefficients.b[1]) * expressionDecayEnd;
    const sustainFilterB2End: number =
      required(tempFilterEndCoefficients.b[2]) * expressionDecayEnd;
    const sustainFilterPhaseDelayEnd: number = -tempFrequencyResponse.angle() / centerHarmonicEnd;
    const periodLengthStart: number = 1 / phaseDeltaStart;
    const periodLengthEnd: number = 1 / phaseDeltaEnd;
    const minBufferLength: number = Math.ceil(Math.max(periodLengthStart, periodLengthEnd) * 2);
    const boundedDelay = (period: number, phaseDelay: number): number =>
      Number.isFinite(phaseDelay) ? Math.max(1, Math.min(period * 2, period - phaseDelay)) : period;
    const delayLength: number = boundedDelay(
      periodLengthStart,
      allPassPhaseDelayStart + sustainFilterPhaseDelayStart,
    );
    const delayLengthEnd: number = boundedDelay(
      periodLengthEnd,
      allPassPhaseDelayEnd + sustainFilterPhaseDelayEnd,
    );
    this.prevDelayLength = delayLength;
    this.delayLengthDelta = (delayLengthEnd - delayLength) / roundedSamplesPerTick;
    this.allPassG = allPassGStart;
    this.sustainFilterA1 = sustainFilterA1Start;
    this.sustainFilterA2 = sustainFilterA2Start;
    this.sustainFilterB0 = sustainFilterB0Start;
    this.sustainFilterB1 = sustainFilterB1Start;
    this.sustainFilterB2 = sustainFilterB2Start;
    this.allPassGDelta = (allPassGEnd - allPassGStart) / roundedSamplesPerTick;
    this.sustainFilterA1Delta = (sustainFilterA1End - sustainFilterA1Start) / roundedSamplesPerTick;
    this.sustainFilterA2Delta = (sustainFilterA2End - sustainFilterA2Start) / roundedSamplesPerTick;
    this.sustainFilterB0Delta = (sustainFilterB0End - sustainFilterB0Start) / roundedSamplesPerTick;
    this.sustainFilterB1Delta = (sustainFilterB1End - sustainFilterB1Start) / roundedSamplesPerTick;
    this.sustainFilterB2Delta = (sustainFilterB2End - sustainFilterB2Start) / roundedSamplesPerTick;
    const pitchChanged: boolean =
      !Number.isFinite(prevDelayLength) ||
      prevDelayLength <= 0 ||
      Math.abs(Math.log2(delayLength / prevDelayLength)) > 0.01;
    const reinitializeImpulse: boolean = this.delayIndex === -1 || pitchChanged;
    if (this.delayLine === null || this.delayLine.length <= minBufferLength) {
      const likelyMaximumLength: number = Math.ceil(
        (2 * samplesPerSecond) / Instrument.frequencyFromPitch(12),
      );
      const newDelayLine: Float32Array = new Float32Array(
        fittingPowerOfTwo(Math.max(likelyMaximumLength, minBufferLength)),
      );
      if (!reinitializeImpulse && this.delayLine !== null) {
        const oldDelayBufferMask: number = Math.trunc(this.delayLine.length - 1);
        const startCopyingFromIndex: number = this.delayIndex + this.delayResetOffset;
        this.delayIndex = this.delayLine.length - this.delayResetOffset;
        for (let i: number = 0; i < this.delayLine.length; i++) {
          newDelayLine[i] = required(
            this.delayLine[(startCopyingFromIndex + i) & oldDelayBufferMask],
          );
        }
      }
      this.delayLine = newDelayLine;
    }
    const delayLine: Float32Array = this.delayLine;
    const delayBufferMask: number = Math.trunc(delayLine.length - 1);
    if (reinitializeImpulse) {
      delayLine.fill(0);
      this.delayIndex = 0;
      this.allPassSample = 0;
      this.allPassPrevInput = 0;
      this.sustainFilterSample = 0;
      this.sustainFilterPrevOutput2 = 0;
      this.sustainFilterPrevInput1 = 0;
      this.sustainFilterPrevInput2 = 0;
      this.fractionalDelaySample = 0;
      const startImpulseFrom: number = -delayLength;
      const startZerosFrom: number = Math.floor(startImpulseFrom - periodLengthStart / 2);
      const stopZerosAt: number = Math.ceil(startZerosFrom + periodLengthStart * 2);
      this.delayResetOffset = stopZerosAt;
      for (let i: number = startZerosFrom; i <= stopZerosAt; i++) {
        delayLine[i & delayBufferMask] = 0;
      }
      const impulseWaveLength: number = impulseWave.length - 1;
      const impulsePhaseDelta: number = impulseWaveLength / periodLengthStart;
      const fadeDuration: number = Math.min(periodLengthStart * 0.2, samplesPerSecond * 0.003);
      const startImpulseFromSample: number = Math.ceil(startImpulseFrom);
      const stopImpulseAt: number = startImpulseFrom + periodLengthStart + fadeDuration;
      const stopImpulseAtSample: number = stopImpulseAt;
      let impulsePhase: number = (startImpulseFromSample - startImpulseFrom) * impulsePhaseDelta;
      let prevWaveIntegral: number = 0;
      for (let i: number = startImpulseFromSample; i <= stopImpulseAtSample; i++) {
        const impulsePhaseInt: number = Math.trunc(impulsePhase);
        const index: number = impulsePhaseInt % impulseWaveLength;
        let nextWaveIntegral: number = required(impulseWave[index]);
        const phaseRatio: number = impulsePhase - impulsePhaseInt;
        nextWaveIntegral += (required(impulseWave[index + 1]) - nextWaveIntegral) * phaseRatio;
        const sample: number = (nextWaveIntegral - prevWaveIntegral) / impulsePhaseDelta;
        const fadeIn: number = Math.min(1, (i - startImpulseFrom) / fadeDuration);
        const fadeOut: number = Math.min(1, (stopImpulseAt - i) / fadeDuration);
        const combinedFade: number = fadeIn * fadeOut;
        const curvedFade: number = combinedFade * combinedFade * (3 - 2 * combinedFade);
        delayLine[i & delayBufferMask] =
          required(delayLine[i & delayBufferMask]) + sample * curvedFade;
        prevWaveIntegral = nextWaveIntegral;
        impulsePhase += impulsePhaseDelta;
      }
    }
  }
}
