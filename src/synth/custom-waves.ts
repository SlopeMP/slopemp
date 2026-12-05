/*!
 * Adapted from UltraBox 91b4bc1988e605ba5f5009f557e52ccb33975754.
 * Copyright (c) 2012-2022 John Nesky and contributing authors.
 * SPDX-License-Identifier: MIT
 * See ../../license/ultrabox-MIT.txt for the full license.
 */
import { required } from "../model";
import { Config, InstrumentType, integrateWave } from "./config";
import { inverseRealFourierTransform, scaleElementsByFactor } from "./fft";
import { drawNoiseSpectrum, getDrumWave } from "./noise";

export const fittingPowerOfTwo = (x: number): number => {
  return 1 << (32 - Math.clz32(Math.ceil(x) - 1));
};

export class SpectrumWave {
  public spectrum: number[] = [];

  public hash: number = -1;

  public constructor(isNoiseChannel: boolean) {
    this.reset(isNoiseChannel);
  }

  public reset(isNoiseChannel: boolean): void {
    for (let i: number = 0; i < Config.spectrumControlPoints; i++) {
      if (isNoiseChannel) {
        this.spectrum[i] = Math.round(Config.spectrumMax * (1 / Math.sqrt(1 + i / 3)));
      } else {
        const isHarmonic: boolean =
          i === 0 ||
          i === 7 ||
          i === 11 ||
          i === 14 ||
          i === 16 ||
          i === 18 ||
          i === 21 ||
          i === 23 ||
          i >= 25;
        this.spectrum[i] = isHarmonic
          ? Math.max(0, Math.round(Config.spectrumMax * (1 - i / 30)))
          : 0;
      }
    }
    this.markCustomWaveDirty();
  }

  public markCustomWaveDirty(): void {
    const hashMult: number = fittingPowerOfTwo(Config.spectrumMax + 2) - 1;
    let hash: number = 0;
    for (const point of this.spectrum) {
      hash = (hash * hashMult + point) >>> 0;
    }
    this.hash = hash;
  }
}
export class SpectrumWaveState {
  public wave: Float32Array | null = null;

  private _hash: number = -1;

  public getCustomWave(settings: SpectrumWave, lowestOctave: number): Float32Array {
    if (this._hash === settings.hash) {
      return required(this.wave);
    }
    this._hash = settings.hash;
    const waveLength: number = Config.spectrumNoiseLength;
    if (this.wave?.length !== waveLength + 1) {
      this.wave = new Float32Array(waveLength + 1);
    }
    const wave: Float32Array = this.wave;
    for (let i: number = 0; i < waveLength; i++) {
      wave[i] = 0;
    }
    const highestOctave: number = 14;
    const falloffRatio: number = 0.25;
    const pitchTweak: number[] = [
      0,
      1 / 7,
      Math.log2(5 / 4),
      3 / 7,
      Math.log2(3 / 2),
      5 / 7,
      6 / 7,
    ];
    const controlPointToOctave = (point: number): number => {
      return (
        lowestOctave +
        Math.floor(point / Config.spectrumControlPointsPerOctave) +
        required(
          pitchTweak[
            (point + Config.spectrumControlPointsPerOctave) % Config.spectrumControlPointsPerOctave
          ],
        )
      );
    };
    let combinedAmplitude: number = 1;
    for (let i: number = 0; i < Config.spectrumControlPoints + 1; i++) {
      const value1: number = required(i <= 0 ? 0 : settings.spectrum[i - 1]);
      const value2: number = required(
        i >= Config.spectrumControlPoints
          ? settings.spectrum[Config.spectrumControlPoints - 1]
          : settings.spectrum[i],
      );
      const octave1: number = controlPointToOctave(i - 1);
      let octave2: number = controlPointToOctave(i);
      if (i >= Config.spectrumControlPoints) {
        octave2 = highestOctave + (octave2 - highestOctave) * falloffRatio;
      }
      if (value1 === 0 && value2 === 0) {
        continue;
      }
      combinedAmplitude +=
        0.02 *
        drawNoiseSpectrum(
          wave,
          waveLength,
          octave1,
          octave2,
          value1 / Config.spectrumMax,
          value2 / Config.spectrumMax,
          -0.5,
        );
    }
    if (required(settings.spectrum[Config.spectrumControlPoints - 1]) > 0) {
      combinedAmplitude +=
        0.02 *
        drawNoiseSpectrum(
          wave,
          waveLength,
          highestOctave +
            (controlPointToOctave(Config.spectrumControlPoints) - highestOctave) * falloffRatio,
          highestOctave,
          required(settings.spectrum[Config.spectrumControlPoints - 1]) / Config.spectrumMax,
          0,
          -0.5,
        );
    }
    inverseRealFourierTransform(wave, waveLength);
    scaleElementsByFactor(wave, 5 / (Math.sqrt(waveLength) * combinedAmplitude ** 0.75));
    wave[waveLength] = required(wave[0]);
    return wave;
  }
}
export class HarmonicsWave {
  public harmonics: number[] = [];

  public hash: number = -1;

  public constructor() {
    this.reset();
  }

  public reset(): void {
    for (let i: number = 0; i < Config.harmonicsControlPoints; i++) {
      this.harmonics[i] = 0;
    }
    this.harmonics[0] = Config.harmonicsMax;
    this.harmonics[3] = Config.harmonicsMax;
    this.harmonics[6] = Config.harmonicsMax;
    this.markCustomWaveDirty();
  }

  public markCustomWaveDirty(): void {
    const hashMult: number = fittingPowerOfTwo(Config.harmonicsMax + 2) - 1;
    let hash: number = 0;
    for (const point of this.harmonics) {
      hash = (hash * hashMult + point) >>> 0;
    }
    this.hash = hash;
  }
}
export class HarmonicsWaveState {
  public wave: Float32Array | null = null;

  private _hash: number = -1;

  private _generatedForType: number = 0;

  public getCustomWave(settings: HarmonicsWave, instrumentType: number): Float32Array {
    if (this._hash === settings.hash && this._generatedForType === instrumentType) {
      return required(this.wave);
    }
    this._hash = settings.hash;
    this._generatedForType = instrumentType;
    const harmonicsRendered: number =
      instrumentType === InstrumentType.pickedString
        ? Config.harmonicsRenderedForPickedString
        : Config.harmonicsRendered;
    const waveLength: number = Config.harmonicsWavelength;
    const retroWave: Float32Array = getDrumWave(0);
    if (this.wave?.length !== waveLength + 1) {
      this.wave = new Float32Array(waveLength + 1);
    }
    const wave: Float32Array = this.wave;
    for (let i: number = 0; i < waveLength; i++) {
      wave[i] = 0;
    }
    const overallSlope: number = -0.25;
    let combinedControlPointAmplitude: number = 1;
    for (let harmonicIndex: number = 0; harmonicIndex < harmonicsRendered; harmonicIndex++) {
      const harmonicFreq: number = harmonicIndex + 1;
      let controlValue: number = required(
        harmonicIndex < Config.harmonicsControlPoints
          ? settings.harmonics[harmonicIndex]
          : settings.harmonics[Config.harmonicsControlPoints - 1],
      );
      if (harmonicIndex >= Config.harmonicsControlPoints) {
        controlValue *=
          1 -
          (harmonicIndex - Config.harmonicsControlPoints) /
            (harmonicsRendered - Config.harmonicsControlPoints);
      }
      const normalizedValue: number = controlValue / Config.harmonicsMax;
      let amplitude: number =
        2 ** (controlValue - Config.harmonicsMax + 1) * Math.sqrt(normalizedValue);
      if (harmonicIndex < Config.harmonicsControlPoints) {
        combinedControlPointAmplitude += amplitude;
      }
      amplitude *= harmonicFreq ** overallSlope;
      amplitude *= required(retroWave[harmonicIndex + 589]);
      wave[waveLength - harmonicFreq] = amplitude;
    }
    inverseRealFourierTransform(wave, waveLength);
    const mult: number = 1 / combinedControlPointAmplitude ** 0.7;
    for (let i: number = 0; i < wave.length; i++) {
      wave[i] = required(wave[i]) * mult;
    }
    integrateWave(wave);
    wave[waveLength] = required(wave[0]);
    return wave;
  }
}
