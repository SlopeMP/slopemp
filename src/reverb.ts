// Short all-pass stages spread transients before they enter the feedback network.
class DelayLine {
  public readonly samples: Float32Array;
  public gain = 0;
  public coupling = 1;
  public shelf = 1;
  private index = 0;
  private low = 0;

  public constructor(sampleRate: number, milliseconds: number) {
    this.samples = new Float32Array(Math.max(1, Math.round((sampleRate * milliseconds) / 1000)));
  }

  public read(): number {
    return this.samples[this.index] ?? 0;
  }

  public write(value: number): void {
    this.samples[this.index] = value;
    this.index = this.index + 1 === this.samples.length ? 0 : this.index + 1;
  }

  public diffuse(input: number, diffusion: number): number {
    const delayed = this.read();
    const output = delayed - diffusion * input;
    this.write(input + diffusion * output);
    return output;
  }

  public feedback(input: number, damping: number): number {
    this.low += (input - this.low) * damping;
    // The high shelf uses the same per-line decay law as the broadband gain.
    // The extremes approach the requested RT60 and one third of that time.
    return input + (this.low - input) * this.shelf;
  }
}

export class StereoReverb {
  public readonly sampleRate: number;
  public readonly output: [number, number] = [0, 0];
  public lastInputTime = -Infinity;
  private readonly leftDiffusers: DelayLine[];
  private readonly rightDiffusers: DelayLine[];
  private readonly lines: [DelayLine, DelayLine, DelayLine, DelayLine];
  private decay = 0;
  private damping = 0;
  private dampingCoefficient = 0;

  public constructor(sampleRate: number) {
    this.sampleRate = sampleRate;
    this.leftDiffusers = [1.7, 3.1, 4.7, 7.3].map((ms) => new DelayLine(sampleRate, ms));
    this.rightDiffusers = [2.3, 3.7, 5.9, 8.3].map((ms) => new DelayLine(sampleRate, ms));
    this.lines = [
      new DelayLine(sampleRate, 8.9),
      new DelayLine(sampleRate, 31.7),
      new DelayLine(sampleRate, 43.7),
      new DelayLine(sampleRate, 59.3),
    ];
  }

  public process(
    left: number,
    right: number,
    decay: number,
    damping: number,
    diffusion: number,
  ): void {
    if (this.decay !== decay) {
      this.decay = decay;
      // Each round trip loses 60 dB over the requested decay time at low frequencies.
      for (const line of this.lines) {
        line.gain = 10 ** ((-3 * line.samples.length) / (this.sampleRate * decay));
        line.shelf = 1 - line.gain ** 2;
        line.coupling = Math.sqrt(line.shelf);
      }
    }
    if (this.damping !== damping) {
      this.damping = damping;
      this.dampingCoefficient = 1 - Math.exp((-2 * Math.PI * damping) / this.sampleRate);
    }
    let diffuseL = left;
    let diffuseR = right;
    for (const line of this.leftDiffusers) {
      diffuseL = line.diffuse(diffuseL, diffusion);
    }
    for (const line of this.rightDiffusers) {
      diffuseR = line.diffuse(diffuseR, diffusion);
    }
    const [first, second, third, fourth] = this.lines;
    const { dampingCoefficient } = this;
    const a = first.feedback(first.read(), dampingCoefficient);
    const b = second.feedback(second.read(), dampingCoefficient);
    const c = third.feedback(third.read(), dampingCoefficient);
    const d = fourth.feedback(fourth.read(), dampingCoefficient);
    const sumAB = a + b;
    const sumCD = c + d;
    const diffAB = a - b;
    const diffCD = c - d;
    // Both the Hadamard mix and each input/output coupling preserve energy.
    // Matching the injection and extraction gains bounds narrow resonant peaks,
    // even when most of the energy stays in the network at long decay settings.
    const mixedA = 0.5 * (sumAB + sumCD);
    const mixedB = 0.5 * (diffAB + diffCD);
    const mixedC = 0.5 * (sumAB - sumCD);
    const mixedD = 0.5 * (diffAB - diffCD);
    const sendL = Math.SQRT1_2 * diffuseL;
    const sendR = Math.SQRT1_2 * diffuseR;
    first.write(first.coupling * sendL + first.gain * mixedA);
    second.write(second.coupling * sendR + second.gain * mixedB);
    third.write(third.coupling * sendL + third.gain * mixedC);
    fourth.write(fourth.coupling * sendR + fourth.gain * mixedD);
    this.output[0] = 0.85 * Math.SQRT1_2 * (first.coupling * mixedA + third.coupling * mixedC);
    this.output[1] = 0.85 * Math.SQRT1_2 * (second.coupling * mixedB + fourth.coupling * mixedD);
  }
}
