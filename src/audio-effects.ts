import { clamp, db, finite, TAU } from "./audio-math";
import type { Stereo } from "./audio-math";
import { Chorus } from "./chorus";
import { EFFECT_PARAMETERS, TEMPO_DELAY_EFFECTS } from "./instruments";
import type { Effect } from "./instruments";
import { required } from "./model";
import { StereoReverb } from "./reverb";

type BiquadState = {
  output: Stereo;
  type: string;
  frequency: number;
  q: number;
  gain: number;
  sampleRate: number;
  b0: number;
  b1: number;
  b2: number;
  a0: number;
  a1: number;
  a2: number;
  history: [number, number, number, number, number, number, number, number];
};
type PitchShiftState = {
  voices: number;
  cents: number;
  interval: number;
  spread: number;
  settings: Array<{ ratio: number; offset: number; left: number; right: number }>;
};
type PhaserState = {
  output: Stereo;
  center: number;
  sampleRate: number;
  count: number;
  stages: Array<{
    b0: number;
    b1: number;
    b2: number;
    history: BiquadState["history"];
  }>;
};
type EffectState = {
  active: boolean;
  type: string;
  sampleRate: number;
  output: Stereo;
  wet: Stereo;
  bandFilters?: BiquadState[];
  detectorFilter?: BiquadState;
  left: Float32Array;
  right: Float32Array;
  index: number;
  lowL: number;
  lowR: number;
  level: number;
  dynamicsGain?: number;
  holdL: number;
  holdR: number;
  counter: number;
  filters: Map<string, BiquadState>;
  mainFilter?: BiquadState;
  eqFilters?: BiquadState[];
  slopeFilters?: BiquadState[];
  pitchShift?: PitchShiftState;
  frequencyShifter?: { sampleRate: number; delays: Float64Array; wholeTaps: boolean };
  phaser?: PhaserState;
  chorus?: Chorus;
  gain?: { decibels: number; linear: number; normalization: number };
  phaserControls?: {
    depth: number;
    rate: number;
    phase: number;
    frequency: number;
    stages: number;
    feedback: number;
    sampleRate: number;
    normalizedDepth: number;
    normalizedRate: number;
    phaseRadians: number;
    cutoff: number;
    count: number;
    feedbackGain: number;
  };
  processor?: { type: string; render: EffectProcessor | undefined };
  quantization?: { bits: number; steps: number };
  reverb: StereoReverb | undefined;
  delay?: {
    time: number;
    feedback: number;
    damping: number;
    sampleRate: number;
    samples: number;
    coefficient: number;
    feedbackGain: number;
  };
};
const effectGain = (state: EffectState, decibels: number): NonNullable<EffectState["gain"]> => {
  if (state.gain?.decibels !== decibels) {
    const linear = db(decibels);
    state.gain = { decibels, linear, normalization: Math.max(1, Math.sqrt(linear)) };
  }
  return state.gain;
};
const effectParameterKeys = new Map(
  Object.entries(EFFECT_PARAMETERS).map(([type, parameters]) => [
    type,
    new Set(parameters.map((parameter) => parameter.key)),
  ]),
);
effectParameterKeys.set(
  "EQ",
  new Set([
    "bandCount",
    "frequency",
    "gain",
    ...Array.from({ length: 7 }, (_, index) => [
      `band${index + 1}Frequency`,
      `band${index + 1}Gain`,
    ]).flat(),
  ]),
);
export const editableEffectParameter = (effect: Effect, key: string): boolean =>
  effectParameterKeys.get(effect.type)?.has(key) ?? false;
export const numberParameter = (effect: Effect, key: string, fallback: number): number =>
  editableEffectParameter(effect, key) && typeof effect.parameters[key] === "number"
    ? effect.parameters[key]
    : fallback;
const reverbTypes = new Set(["Reverb", "Spring Reverb", "Gated Reverb"]);
const nonDelayedEffectTypes = new Set([
  "Chorus",
  "Muffle",
  "Low Pass",
  "High Pass",
  "Band Pass",
  "Notch",
  "EQ",
  "Wah",
  "Auto Wah",
  "Filter Sweep",
  "Resonator",
  "Formant Filter",
  "De-Esser",
  "Phaser",
  "Compressor",
  "Limiter",
  "Expander",
  "Noise Gate",
  "Transient Shaper",
  "Overdrive",
  "Fuzz",
  "Soft Clipping",
  "Hard Clipping",
  "Wavefolding",
  "Rectification",
  "Bitcrusher",
  "Sample Rate Reduction",
  "Aliasing",
  "Tremolo",
  "Ring Modulation",
  "Pan",
  "Auto Pan",
  "3D Panning",
  "Stereo Width",
  "Mid/Side Processing",
  "Stereo Rotation",
  "Vinyl Simulation",
]);
const sampleRateBoundEffect = (type: string): boolean =>
  !nonDelayedEffectTypes.has(type) || reverbTypes.has(type) || type === "Chorus";
const states = new WeakMap<Effect, EffectState>();
export const clearEffectState = (effect: Effect): void => {
  const existing = states.get(effect);
  if (existing) {
    existing.active = false;
  }
  states.delete(effect);
};
const effectState = (effect: Effect, sampleRate: number): EffectState => {
  let state = states.get(effect);
  if (
    state?.type !== effect.type ||
    (sampleRateBoundEffect(effect.type) && state.sampleRate !== sampleRate)
  ) {
    if (state) {
      state.active = false;
    }
    const delayed = !nonDelayedEffectTypes.has(effect.type);
    let duration = 4.1;
    if (TEMPO_DELAY_EFFECTS.has(effect.type)) {
      duration = effect.type === "Multitap Delay" ? 64.1 : 8.1;
    }
    let length = delayed ? Math.ceil(sampleRate * duration) : 1;
    if (reverbTypes.has(effect.type)) {
      length = 0;
    }
    state = {
      active: true,
      type: effect.type,
      sampleRate,
      output: [0, 0],
      wet: [0, 0],
      left: new Float32Array(length),
      right: new Float32Array(length),
      index: 0,
      lowL: 0,
      lowR: 0,
      level: 0,
      holdL: 0,
      holdR: 0,
      counter: 0,
      filters: new Map(),
      reverb: undefined,
    };
    states.set(effect, state);
  }
  return state;
};
const writeEffectOutput = (state: { output: Stereo }, left: number, right: number): Stereo => {
  state.output[0] = left;
  state.output[1] = right;
  return state.output;
};
const prepareBiquad = (state: EffectState, key: string): BiquadState => {
  let filter = state.filters.get(key);
  if (!filter) {
    filter = {
      output: [0, 0],
      type: "",
      frequency: Number.NaN,
      q: Number.NaN,
      gain: Number.NaN,
      sampleRate: Number.NaN,
      b0: 0,
      b1: 0,
      b2: 0,
      a0: 1,
      a1: 0,
      a2: 0,
      history: [0, 0, 0, 0, 0, 0, 0, 0],
    };
    state.filters.set(key, filter);
  }
  return filter;
};
const biquadSample = (
  input: Stereo,
  type: string,
  frequency: number,
  q: number,
  gain: number,
  sampleRate: number,
  filter: BiquadState,
): Stereo => {
  if (
    filter.type !== type ||
    filter.frequency !== frequency ||
    filter.q !== q ||
    filter.gain !== gain ||
    filter.sampleRate !== sampleRate
  ) {
    const omega = (TAU * clamp(frequency, 10, sampleRate * 0.48)) / sampleRate;
    const cos = Math.cos(omega);
    const sin = Math.sin(omega);
    const alpha = sin / (2 * clamp(q, 0.1, 40));
    let b0 = (1 - cos) / 2;
    let b1 = 1 - cos;
    let b2 = b0;
    let a0 = 1 + alpha;
    let a1 = -2 * cos;
    let a2 = 1 - alpha;
    if (type === "highpass") {
      b0 = (1 + cos) / 2;
      b1 = -(1 + cos);
      b2 = b0;
    } else if (type === "bandpass") {
      b0 = alpha;
      b1 = 0;
      b2 = -alpha;
    } else if (type === "notch") {
      b0 = 1;
      b1 = -2 * cos;
      b2 = 1;
    } else if (type === "allpass") {
      b0 = 1 - alpha;
      b1 = -2 * cos;
      b2 = 1 + alpha;
    } else if (type === "peaking") {
      const a = 10 ** (gain / 40);
      b0 = 1 + alpha * a;
      b1 = -2 * cos;
      b2 = 1 - alpha * a;
      a0 = 1 + alpha / a;
      a1 = -2 * cos;
      a2 = 1 - alpha / a;
    } else if (type !== "lowpass") {
      throw new Error(`Unsupported biquad filter type: ${type}`);
    }
    filter.type = type;
    filter.frequency = frequency;
    filter.q = q;
    filter.gain = gain;
    filter.sampleRate = sampleRate;
    filter.b0 = b0;
    filter.b1 = b1;
    filter.b2 = b2;
    filter.a0 = a0;
    filter.a1 = a1;
    filter.a2 = a2;
  }
  const { b0, b1, b2, a0, a1, a2, history } = filter;
  const [inputL, inputR] = input;
  const [x1L, x2L, y1L, y2L, x1R, x2R, y1R, y2R] = history;
  const left = finite((b0 * inputL + b1 * x1L + b2 * x2L - a1 * y1L - a2 * y2L) / a0);
  const right = finite((b0 * inputR + b1 * x1R + b2 * x2R - a1 * y1R - a2 * y2R) / a0);
  history[1] = x1L;
  history[0] = inputL;
  history[3] = y1L;
  history[2] = left;
  history[5] = x1R;
  history[4] = inputR;
  history[7] = y1R;
  history[6] = right;
  return writeEffectOutput(filter, left, right);
};
const mainBiquad = (state: EffectState): BiquadState => {
  state.mainFilter ??= prepareBiquad(state, "main");
  return state.mainFilter;
};
const phaserStereo = (
  left: number,
  right: number,
  state: EffectState,
  center: number,
  count: number,
  sampleRate: number,
): Stereo => {
  let { phaser } = state;
  if (!phaser) {
    phaser = {
      output: [0, 0],
      center: Number.NaN,
      sampleRate: Number.NaN,
      count: 0,
      stages: [],
    };
    state.phaser = phaser;
  }
  const changed =
    phaser.center !== center || phaser.sampleRate !== sampleRate || phaser.count !== count;
  phaser.center = center;
  phaser.sampleRate = sampleRate;
  phaser.count = count;
  // An all-pass biquad has a0=b2, a1=b1 and a2=b0. Keep the same
  // arithmetic order as the generic filter while sharing one stereo accumulator.
  // Inactive stages retain their histories when the stage count changes.
  let outputL = left;
  let outputR = right;
  for (let index = 0; index < count; index++) {
    let stage = phaser.stages[index];
    if (!stage) {
      stage = { b0: 0, b1: 0, b2: 0, history: [0, 0, 0, 0, 0, 0, 0, 0] };
      phaser.stages[index] = stage;
    }
    if (changed) {
      const omega = (TAU * clamp(center * (1 + index * 0.1), 10, sampleRate * 0.48)) / sampleRate;
      const alpha = Math.sin(omega) / (2 * 0.7);
      stage.b0 = 1 - alpha;
      stage.b1 = -2 * Math.cos(omega);
      stage.b2 = 1 + alpha;
    }
    const { b0, b1, b2, history } = stage;
    const [x1L, x2L, y1L, y2L, x1R, x2R, y1R, y2R] = history;
    const nextL = finite((b0 * outputL + b1 * x1L + b2 * x2L - b1 * y1L - b0 * y2L) / b2);
    const nextR = finite((b0 * outputR + b1 * x1R + b2 * x2R - b1 * y1R - b0 * y2R) / b2);
    history[1] = x1L;
    history[0] = outputL;
    history[3] = y1L;
    history[2] = nextL;
    history[5] = x1R;
    history[4] = outputR;
    history[7] = y1R;
    history[6] = nextR;
    outputL = nextL;
    outputR = nextR;
  }
  return writeEffectOutput(phaser, outputL, outputR);
};
export const resetEffects = (effects: readonly Effect[]): void => {
  for (const effect of effects) {
    clearEffectState(effect);
  }
};
// Hot effects use small processors so the audio loop does not repeatedly resolve
// unrelated controls or allocate a temporary wet pair. Read primitive values each
// sample so direct edits, replacement parameter objects and automation stay live.
type EffectProcessor = (
  input: Stereo,
  effect: Effect,
  sampleRate: number,
  seconds: number,
  overrides: Record<string, number> | undefined,
  state: EffectState,
  tempo: number,
) => Stereo;
const effectNumber = (
  effect: Effect,
  overrides: Record<string, number> | undefined,
  key: string,
  fallback: number,
): number =>
  overrides?.[key] ??
  (typeof effect.parameters[key] === "number" ? effect.parameters[key] : fallback);
const processEQ: EffectProcessor = (input, effect, sampleRate, _seconds, overrides, state) => {
  const count = Math.round(clamp(effectNumber(effect, overrides, "bandCount", 1), 0, 8));
  state.eqFilters ??= [mainBiquad(state)];
  let output = input;
  for (let index = 0; index < count; index++) {
    let filter = state.eqFilters[index];
    if (!filter) {
      filter = prepareBiquad(state, `band${index}`);
      state.eqFilters[index] = filter;
    }
    output = biquadSample(
      output,
      String(effect.parameters[index === 0 ? "filterType" : `band${index}Type`] ?? "peaking"),
      effectNumber(effect, overrides, index === 0 ? "frequency" : `band${index}Frequency`, 1200),
      Math.SQRT1_2,
      effectNumber(effect, overrides, index === 0 ? "gain" : `band${index}Gain`, 0),
      sampleRate,
      filter,
    );
  }
  return writeEffectOutput(state, finite(output[0]), finite(output[1]));
};
const passFilter =
  (kind: string, resonant: boolean): EffectProcessor =>
  (input, effect, sampleRate, _seconds, overrides, state) => {
    const frequency = clamp(
      effectNumber(effect, overrides, "frequency", 1200),
      20,
      sampleRate * 0.45,
    );
    const q = resonant
      ? clamp(effectNumber(effect, overrides, "resonance", Math.SQRT1_2), 0.1, 40)
      : Math.SQRT1_2;
    let output = biquadSample(input, kind, frequency, q, 0, sampleRate, mainBiquad(state));
    if (resonant) {
      const slope = Math.round(clamp(effectNumber(effect, overrides, "slope", 12) / 12, 1, 4));
      if (slope > 1 && !state.slopeFilters) {
        state.slopeFilters = [];
      }
      for (let stage = 1; stage < slope; stage++) {
        const filters = required(state.slopeFilters);
        let filter = filters[stage];
        if (!filter) {
          filter = prepareBiquad(state, `slope${stage}`);
          filters[stage] = filter;
        }
        output = biquadSample(output, kind, frequency, q, 0, sampleRate, filter);
      }
    }
    return output;
  };
const processGain: EffectProcessor = (input, effect, _rate, _seconds, overrides, state) => {
  const gain = effectGain(state, effectNumber(effect, overrides, "gain", 0)).linear;
  return writeEffectOutput(state, finite(input[0] * gain), finite(input[1] * gain));
};
const processSoftShaping: EffectProcessor = (input, effect, _rate, _seconds, overrides, state) => {
  const { linear, normalization } = effectGain(state, effectNumber(effect, overrides, "drive", 6));
  return writeEffectOutput(
    state,
    finite(Math.tanh(input[0] * linear + 0) / normalization),
    finite(Math.tanh(input[1] * linear + 0) / normalization),
  );
};
const processWavefolding: EffectProcessor = (input, effect, _rate, _seconds, overrides, state) => {
  const drive = effectGain(state, effectNumber(effect, overrides, "drive", 6)).linear;
  const bias = effectNumber(effect, overrides, "bias", 0);
  const folds = Math.max(1, effectNumber(effect, overrides, "folds", 2));
  return writeEffectOutput(
    state,
    finite(Math.sin((input[0] * drive + bias) * folds)),
    finite(Math.sin((input[1] * drive + bias) * folds)),
  );
};
const processRectification: EffectProcessor = (
  input,
  effect,
  _rate,
  _seconds,
  _overrides,
  state,
) => {
  const drive = effectGain(state, 6).linear;
  return effect.parameters["mode"] === "Half"
    ? writeEffectOutput(
        state,
        finite(Math.max(0, input[0] * drive)),
        finite(Math.max(0, input[1] * drive)),
      )
    : writeEffectOutput(
        state,
        finite(Math.abs(input[0] * drive)),
        finite(Math.abs(input[1] * drive)),
      );
};
const processBitcrusher: EffectProcessor = (input, effect, _rate, _seconds, overrides, state) => {
  const bits = effectNumber(effect, overrides, "bits", 8);
  if (state.quantization?.bits !== bits) {
    state.quantization = { bits, steps: 2 ** clamp(bits, 1, 24) };
  }
  const { steps } = state.quantization;
  return writeEffectOutput(
    state,
    finite(Math.round(input[0] * steps) / steps),
    finite(Math.round(input[1] * steps) / steps),
  );
};
const processRateReduction: EffectProcessor = (
  input,
  effect,
  sampleRate,
  _seconds,
  overrides,
  state,
) => {
  state.counter++;
  if (
    state.counter >=
    sampleRate / clamp(effectNumber(effect, overrides, "sampleRate", 8000), 100, sampleRate)
  ) {
    state.counter = 0;
    [state.holdL, state.holdR] = input;
  }
  return writeEffectOutput(state, finite(state.holdL), finite(state.holdR));
};
const processStereoWidth: EffectProcessor = (input, effect, _rate, _seconds, overrides, state) => {
  const mid = (input[0] + input[1]) / 2;
  const side = (((input[0] - input[1]) / 2) * effectNumber(effect, overrides, "width", 100)) / 100;
  return writeEffectOutput(state, finite(mid + side), finite(mid - side));
};
const processPhaser: EffectProcessor = (input, effect, sampleRate, seconds, overrides, state) => {
  const depth = effectNumber(effect, overrides, "depth", 50);
  const rate = effectNumber(effect, overrides, "rate", 2);
  const phaseDegrees = effectNumber(effect, overrides, "phase", 0);
  const frequency = effectNumber(effect, overrides, "frequency", 1200);
  const stages = effectNumber(effect, overrides, "stages", 4);
  const feedback = effectNumber(effect, overrides, "feedback", 30);
  let controls = state.phaserControls;
  if (
    controls?.depth !== depth ||
    controls.rate !== rate ||
    controls.phase !== phaseDegrees ||
    controls.frequency !== frequency ||
    controls.stages !== stages ||
    controls.feedback !== feedback ||
    controls.sampleRate !== sampleRate
  ) {
    controls = {
      depth,
      rate,
      phase: phaseDegrees,
      frequency,
      stages,
      feedback,
      sampleRate,
      normalizedDepth: clamp(depth / 100, 0, 1),
      normalizedRate: clamp(rate, 0.001, 100),
      phaseRadians: (phaseDegrees * Math.PI) / 180,
      cutoff: clamp(frequency, 20, sampleRate * 0.45),
      count: Math.round(clamp(stages, 2, 12)),
      feedbackGain: clamp(feedback / 100, 0, 0.95),
    };
    state.phaserControls = controls;
  }
  const phase =
    overrides?.["phaseRadians"] ?? seconds * controls.normalizedRate * TAU + controls.phaseRadians;
  const center = clamp(
    controls.cutoff * 2 ** (Math.sin(phase) * controls.normalizedDepth * 3),
    20,
    sampleRate * 0.4,
  );
  const pair = phaserStereo(
    input[0] + state.lowL * controls.feedbackGain,
    input[1] + state.lowR * controls.feedbackGain,
    state,
    center,
    controls.count,
    sampleRate,
  );
  [state.lowL, state.lowR] = pair;
  return writeEffectOutput(state, finite(input[0] + pair[0]), finite(input[1] + pair[1]));
};
const delayReadIndex = (index: number, distance: number, length: number): number => {
  const position = index - distance + length;
  // Normal delay taps are shorter than the ring. A type edit can retain a
  // shorter buffer, so preserve the original remainder for negative positions.
  if (position < 0) {
    return position % length;
  }
  return position >= length ? position - length : position;
};
const delaySeconds = (
  effect: Effect,
  overrides: Record<string, number> | undefined,
  tempo: number,
): number => {
  const time = effectNumber(effect, overrides, "time", 0.25);
  return TEMPO_DELAY_EFFECTS.has(effect.type) && effect.parameters["timeBasis"] === "Beats"
    ? (time * 60) / clamp(tempo, 1, 300)
    : time;
};
const simpleDelay =
  (pingPong = false): EffectProcessor =>
  (input, effect, sampleRate, _seconds, overrides, state, tempo) => {
    // Comb filters have fixed damping, matching the fallback.
    const time = delaySeconds(effect, overrides, tempo);
    const feedback = effectNumber(effect, overrides, "feedback", 30);
    const damping =
      effect.type === "Comb Filter" ? 5000 : effectNumber(effect, overrides, "damping", 5000);
    let { delay } = state;
    if (
      delay?.time !== time ||
      delay.feedback !== feedback ||
      delay.damping !== damping ||
      delay.sampleRate !== sampleRate
    ) {
      delay = {
        time,
        feedback,
        damping,
        sampleRate,
        samples: Math.floor(
          clamp(time, 1 / sampleRate, TEMPO_DELAY_EFFECTS.has(effect.type) ? 8 : 4) * sampleRate,
        ),
        coefficient: 1 - Math.exp((-TAU * clamp(damping, 20, sampleRate * 0.45)) / sampleRate),
        feedbackGain: clamp(feedback / 100, 0, 0.95),
      };
      state.delay = delay;
    }
    const position = delayReadIndex(state.index, delay.samples, state.left.length);
    let left = state.left[position] ?? 0;
    let right = state.right[position] ?? 0;
    if (pingPong) {
      [left, right] = [right, left];
    }
    const fb = delay.feedbackGain;
    state.lowL += (left - state.lowL) * delay.coefficient;
    state.lowR += (right - state.lowR) * delay.coefficient;
    state.left[state.index] = clamp(input[0] + state.lowL * fb, -8, 8);
    state.right[state.index] = clamp(input[1] + state.lowR * fb, -8, 8);
    state.index = state.index + 1 === state.left.length ? 0 : state.index + 1;
    return writeEffectOutput(state, finite(input[0] + left), finite(input[1] + right));
  };
const processReverb =
  (type: string): EffectProcessor =>
  (input, effect, sampleRate, seconds, overrides, state) => {
    if (state.reverb?.sampleRate !== sampleRate) {
      state.reverb = new StereoReverb(sampleRate);
    }
    const { reverb } = state;
    const [left, right] = input;
    const decay = clamp(effectNumber(effect, overrides, "decay", 2), 0.05, 15);
    const damping = type === "Reverb" ? effectNumber(effect, overrides, "damping", 5000) : 5000;
    const diffusion =
      type === "Spring Reverb"
        ? 0.45 + 0.003 * clamp(effectNumber(effect, overrides, "tension", 50), 0, 100)
        : 0.65;
    reverb.process(
      clamp(left, -1e6, 1e6),
      clamp(right, -1e6, 1e6),
      decay,
      clamp(damping, 20, sampleRate * 0.45),
      diffusion,
    );
    let [wetL, wetR] = reverb.output;
    if (type === "Gated Reverb") {
      if (Math.max(Math.abs(left), Math.abs(right)) > 0.0001) {
        reverb.lastInputTime = seconds;
      }
      if (seconds - reverb.lastInputTime > effectNumber(effect, overrides, "hold", 0.3)) {
        wetL = 0;
        wetR = 0;
      }
    }
    return writeEffectOutput(state, finite(left + wetL), finite(right + wetR));
  };
const readDelaySample = (
  state: EffectState,
  buffer: Float32Array,
  delay: number,
  sampleRate: number,
): number => {
  let position = state.index - clamp(delay * sampleRate, 0, buffer.length - 2) + buffer.length;
  if (position >= buffer.length) {
    position -= buffer.length;
  }
  const index = Math.floor(position);
  const fraction = position - index;
  const next = index + 1 === buffer.length ? 0 : index + 1;
  return (buffer[index] ?? 0) * (1 - fraction) + (buffer[next] ?? 0) * fraction;
};
const modulatedDelay = (type: string): EffectProcessor => {
  const flanger = type === "Flanger";
  const vibrato = type === "Vibrato";
  const rotary = type === "Rotary Speaker";
  return (input, effect, sampleRate, seconds, overrides, state) => {
    const [left, right] = input;
    state.left[state.index] = left;
    state.right[state.index] = right;
    const depth = vibrato ? 0.5 : clamp(effectNumber(effect, overrides, "depth", 50) / 100, 0, 1);
    const rate = clamp(effectNumber(effect, overrides, "rate", 2), 0.001, 100);
    const phase =
      overrides?.["phaseRadians"] ??
      seconds * rate * TAU + (effectNumber(effect, overrides, "phase", 0) * Math.PI) / 180;
    const onset = seconds >= (vibrato ? effectNumber(effect, overrides, "delay", 0) : 0);
    const spread = rotary ? clamp(effectNumber(effect, overrides, "spread", 70) / 100, 0, 1) : 0.7;
    const base = flanger
      ? clamp(effectNumber(effect, overrides, "time", 0.003), 0.0001, 0.02)
      : 0.015;
    const variation = vibrato
      ? Math.min(
          0.01,
          (2 ** (effectNumber(effect, overrides, "cents", 20) / 1200) - 1) /
            Math.max(0.1, rate) /
            TAU,
        )
      : 0.006 * depth;
    const modulation = onset ? Math.sin(phase) : 0;
    let wetL = readDelaySample(
      state,
      state.left,
      Math.max(0.00001, base + modulation * variation),
      sampleRate,
    );
    let wetR = readDelaySample(
      state,
      state.right,
      Math.max(0.00001, base + Math.sin(phase + spread * Math.PI) * variation),
      sampleRate,
    );
    if (rotary) {
      wetL *= 0.65 + 0.35 * Math.sin(phase);
      wetR *= 0.65 - 0.35 * Math.sin(phase);
    }
    if (flanger) {
      const feedback = clamp(effectNumber(effect, overrides, "feedback", 30) / 100, 0, 0.95);
      state.left[state.index] = clamp(left + wetL * feedback, -8, 8);
      state.right[state.index] = clamp(right + wetR * feedback, -8, 8);
    }
    state.index = state.index + 1 === state.left.length ? 0 : state.index + 1;
    return flanger
      ? writeEffectOutput(state, finite(left + wetL), finite(right + wetR))
      : writeEffectOutput(state, finite(wetL), finite(wetR));
  };
};
const processChorus: EffectProcessor = (input, effect, sampleRate, _seconds, overrides, state) => {
  if (state.chorus?.sampleRate !== sampleRate) {
    state.chorus = new Chorus(sampleRate);
  }
  const amount = clamp(effectNumber(effect, overrides, "amount", 100), 0, 100);
  return state.chorus.process(input[0], input[1], amount);
};
const pitchDelay = (type: string): EffectProcessor => {
  const layered = type === "Unison" || type === "Vocal Doubling";
  const unison = type === "Unison";
  const shift = type === "Pitch Shift";
  return (input, effect, sampleRate, seconds, overrides, state) => {
    const [left, right] = input;
    state.left[state.index] = left;
    state.right[state.index] = right;
    const voices = layered
      ? Math.round(clamp(effectNumber(effect, overrides, "voices", 2), 1, 8))
      : 1;
    const spread = unison ? clamp(effectNumber(effect, overrides, "spread", 70) / 100, 0, 1) : 0.7;
    const cents = shift ? 0 : effectNumber(effect, overrides, "cents", 10);
    const interval = shift || unison ? effectNumber(effect, overrides, "interval", 0) : 0;
    let prepared = state.pitchShift;
    if (
      prepared?.voices !== voices ||
      prepared.cents !== cents ||
      prepared.interval !== interval ||
      prepared.spread !== spread
    ) {
      prepared = {
        voices,
        cents,
        interval,
        spread,
        settings: Array.from({ length: voices }, (_, voice) => {
          const detune = cents * (voices === 1 ? 1 : (voice / (voices - 1) - 0.5) * 2);
          const pan = voices === 1 ? 0 : (voice / (voices - 1) - 0.5) * 2 * spread;
          return {
            ratio: 2 ** ((interval + detune / 100) / 12),
            offset: voice / voices,
            left: Math.cos((Math.max(0, pan) * Math.PI) / 2),
            right: Math.cos((Math.max(0, -pan) * Math.PI) / 2),
          };
        }),
      };
      state.pitchShift = prepared;
    }
    const window = 0.04;
    let wetL = 0;
    let wetR = 0;
    for (const setting of prepared.settings) {
      const { ratio, offset } = setting;
      const progress = ((((seconds * (1 - ratio)) / window + offset) % 1) + 1) % 1;
      const second = (progress + 0.5) % 1;
      const firstGain = (1 - Math.cos(progress * TAU)) / 2;
      const secondGain = 1 - firstGain;
      const shiftedL =
        readDelaySample(state, state.left, progress * window, sampleRate) * firstGain +
        readDelaySample(state, state.left, second * window, sampleRate) * secondGain;
      const shiftedR =
        readDelaySample(state, state.right, progress * window, sampleRate) * firstGain +
        readDelaySample(state, state.right, second * window, sampleRate) * secondGain;
      wetL += (shiftedL * setting.left) / voices;
      wetR += (shiftedR * setting.right) / voices;
    }
    state.index = state.index + 1 === state.left.length ? 0 : state.index + 1;
    return layered
      ? writeEffectOutput(state, finite(left + wetL), finite(right + wetR))
      : writeEffectOutput(state, finite(wetL), finite(wetR));
  };
};
const hilbertCenter = 32;
const hilbertLastDelay = hilbertCenter * 3 - 1;
const hilbertCoefficients = Float64Array.from({ length: hilbertCenter }, (_, index) => {
  const tap = index * 2 + 1;
  return (2 / (Math.PI * tap)) * (0.54 + 0.46 * Math.cos((Math.PI * tap) / 64));
});
// Retain the interpolation result for signed zero and non-finite input.
const wholeDelayFraction = 0;
const wholeDelaySample = (buffer: Float32Array, index: number): number =>
  (buffer[index] ?? 0) + (buffer[index + 1] ?? 0) * wholeDelayFraction;
const processFrequencyShifter: EffectProcessor = (
  input,
  effect,
  sampleRate,
  seconds,
  overrides,
  state,
) => {
  const { index, left, right, output } = state;
  const { length } = left;
  const [inputL, inputR] = input;
  left[index] = inputL;
  right[index] = inputR;
  if (state.frequencyShifter?.sampleRate !== sampleRate) {
    const delays = Float64Array.from({ length: hilbertLastDelay + 1 }, (_, frames) =>
      clamp((frames / sampleRate) * sampleRate, 0, length - 2),
    );
    state.frequencyShifter = {
      sampleRate,
      delays,
      // Adding a ring length of at least 512 rounds away these small errors
      // when the entire read window lies inside the ring.
      wholeTaps:
        length >= 512 && delays.every((delay, frames) => Math.abs(delay - frames) <= 2 ** -46),
    };
  }
  const { delays, wholeTaps } = state.frequencyShifter;
  let hilbertL = 0;
  let hilbertR = 0;
  if (wholeTaps && index >= hilbertLastDelay && index + 1 < length) {
    const currentL = wholeDelaySample(left, index);
    const currentR = wholeDelaySample(right, index);
    for (let tap = 0; tap < hilbertCoefficients.length; tap++) {
      const offset = tap * 2 + 1;
      const early = index - hilbertCenter + offset;
      const late = index - hilbertCenter - offset;
      const earlyL = offset < hilbertCenter ? wholeDelaySample(left, early) : currentL;
      const earlyR = offset < hilbertCenter ? wholeDelaySample(right, early) : currentR;
      const coefficient = hilbertCoefficients[tap] ?? 0;
      hilbertL += (earlyL - wholeDelaySample(left, late)) * coefficient;
      hilbertR += (earlyR - wholeDelaySample(right, late)) * coefficient;
    }
    output[0] = wholeDelaySample(left, index - hilbertCenter);
    output[1] = wholeDelaySample(right, index - hilbertCenter);
  } else {
    // Wrap at the ring boundary and preserve fractional/clamped positions
    // when a live type edit has retained a shorter delay line.
    const read = (frames: number): void => {
      const unwrapped = index - (delays[frames] ?? 0) + length;
      const position = unwrapped >= length ? unwrapped - length : unwrapped;
      const first = Math.floor(position);
      const next = first + 1 === length ? 0 : first + 1;
      const fraction = position - first;
      output[0] = (left[first] ?? 0) * (1 - fraction) + (left[next] ?? 0) * fraction;
      output[1] = (right[first] ?? 0) * (1 - fraction) + (right[next] ?? 0) * fraction;
    };
    read(0);
    const [currentL, currentR] = output;
    for (let tap = 0; tap < hilbertCoefficients.length; tap++) {
      const offset = tap * 2 + 1;
      let earlyL = currentL;
      let earlyR = currentR;
      if (offset < hilbertCenter) {
        read(hilbertCenter - offset);
        [earlyL, earlyR] = output;
      }
      read(hilbertCenter + offset);
      const coefficient = hilbertCoefficients[tap] ?? 0;
      hilbertL += (earlyL - output[0]) * coefficient;
      hilbertR += (earlyR - output[1]) * coefficient;
    }
    read(hilbertCenter);
  }
  const angle = seconds * effectNumber(effect, overrides, "shift", 20) * TAU;
  const cosine = Math.cos(angle);
  const sine = Math.sin(angle);
  state.index = (index + 1) % length;
  return writeEffectOutput(
    state,
    finite(output[0] * cosine - hilbertL * sine),
    finite(output[1] * cosine - hilbertR * sine),
  );
};
const fastEffectProcessors = new Map<string, EffectProcessor>(
  Object.entries({
    EQ: processEQ,
    "Low Pass": passFilter("lowpass", true),
    "High Pass": passFilter("highpass", true),
    "Band Pass": passFilter("bandpass", false),
    Gain: processGain,
    Overdrive: processSoftShaping,
    "Soft Clipping": processSoftShaping,
    Wavefolding: processWavefolding,
    Rectification: processRectification,
    Bitcrusher: processBitcrusher,
    "Sample Rate Reduction": processRateReduction,
    "Stereo Width": processStereoWidth,
    Phaser: processPhaser,
    Chorus: processChorus,
    "Frequency Shifter": processFrequencyShifter,
    Flanger: modulatedDelay("Flanger"),
    Vibrato: modulatedDelay("Vibrato"),
    "Rotary Speaker": modulatedDelay("Rotary Speaker"),
    Detune: pitchDelay("Detune"),
    "Pitch Shift": pitchDelay("Pitch Shift"),
    Unison: pitchDelay("Unison"),
    "Vocal Doubling": pitchDelay("Vocal Doubling"),
    "Comb Filter": simpleDelay(),
    Echo: simpleDelay(),
    "Ping Pong Delay": simpleDelay(true),
    Reverb: processReverb("Reverb"),
    "Spring Reverb": processReverb("Spring Reverb"),
    "Gated Reverb": processReverb("Gated Reverb"),
  }),
);
const FORMANT_VOWELS = [
  [800, 1150, 2900],
  [400, 1700, 2600],
  [350, 2000, 2800],
  [450, 800, 2830],
  [325, 700, 2530],
];

// Enabled effect instances process stereo audio in visible order with independent state.
// Bypass passes audio unchanged; duplication copies settings and automation, not tail state.
// Time-based effects keep their own sample history without rescheduling notes.
export const processEffect = (
  input: Stereo,
  effect: Effect,
  sampleRate: number,
  seconds: number,
  overrides?: Record<string, number>,
  tempo = 150,
): Stereo => {
  if (!effect.enabled) {
    return input;
  }
  const state = effectState(effect, sampleRate);
  if (effect.type === "Monoize") {
    const mono = (input[0] + input[1]) / 2;
    return [mono, mono];
  }
  if (state.processor?.type !== effect.type) {
    state.processor = { type: effect.type, render: fastEffectProcessors.get(effect.type) };
  }
  if (state.processor.render) {
    const output = state.processor.render(
      input,
      effect,
      sampleRate,
      seconds,
      overrides,
      state,
      tempo,
    );
    return [output[0], output[1]];
  }
  const parameterKeys = effectParameterKeys.get(effect.type);
  const p = (key: string, fallback: number): number => {
    if (parameterKeys?.has(key) !== true) {
      return fallback;
    }
    return (
      overrides?.[key] ??
      (typeof effect.parameters[key] === "number" ? effect.parameters[key] : fallback)
    );
  };
  const [l, r] = input;
  const { wet } = state;
  wet[0] = 0;
  wet[1] = 0;
  let direct = true;
  switch (effect.type) {
    case "Muffle":
    case "Notch":
    case "Wah":
    case "Auto Wah":
    case "Filter Sweep":
    case "Resonator":
    case "Formant Filter":
    case "De-Esser": {
      const depth = clamp(p("depth", 50) / 100, 0, 1);
      const cutoff = clamp(p("frequency", 1200), 20, sampleRate * 0.45);
      let frequency = cutoff;
      if (effect.type === "Auto Wah") {
        const detector = Math.max(Math.abs(l), Math.abs(r));
        state.level +=
          (detector - state.level) *
          (1 -
            Math.exp(
              -1 /
                (sampleRate *
                  Math.max(0.00001, p(detector > state.level ? "attack" : "release", 0.02))),
            ));
        frequency = clamp(
          cutoff * (0.1 + state.level * p("sensitivity", 50)),
          20,
          sampleRate * 0.45,
        );
      }
      if (effect.type === "Filter Sweep") {
        const duration = Math.max(0.001, p("time", 1));
        const progress = Math.min(1, seconds / duration);
        frequency = cutoff * (Math.max(20, p("endFrequency", 200)) / cutoff) ** progress;
      }
      const q = clamp(
        p("resonance", effect.type === "Wah" || effect.type === "Auto Wah" ? 4 : Math.SQRT1_2),
        0.1,
        40,
      );
      let kind = "lowpass";
      if (effect.type === "Notch") {
        kind = "notch";
      } else if (effect.type === "Wah" || effect.type === "Auto Wah") {
        kind = "bandpass";
      }
      if (effect.type === "Formant Filter" || effect.type === "Resonator") {
        state.bandFilters ??=
          effect.type === "Formant Filter"
            ? [
                prepareBiquad(state, "formant0"),
                prepareBiquad(state, "formant1"),
                prepareBiquad(state, "formant2"),
              ]
            : [
                prepareBiquad(state, "resonance1"),
                prepareBiquad(state, "resonance2"),
                prepareBiquad(state, "resonance3"),
              ];
      }
      if (effect.type === "Formant Filter") {
        const vowel = clamp(p("vowel", 0) + p("morph", 0) / 100, 0, 4);
        const first = Math.floor(vowel);
        const next = Math.min(4, first + 1);
        const fraction = vowel - first;
        for (let band = 0; band < 3; band++) {
          const formantFrequency =
            (required(FORMANT_VOWELS[first])[band] ?? 800) * (1 - fraction) +
            (required(FORMANT_VOWELS[next])[band] ?? 800) * fraction;
          const pair = biquadSample(
            input,
            "bandpass",
            formantFrequency,
            clamp(p("width", 4), 0.5, 20),
            0,
            sampleRate,
            required(state.bandFilters?.[band]),
          );
          wet[0] += pair[0];
          wet[1] += pair[1];
        }
      } else if (effect.type === "Resonator") {
        for (let band = 1; band <= 3; band++) {
          const pair = biquadSample(
            input,
            "bandpass",
            frequency * band,
            clamp(30 - p("damping", 40) * 0.25, 0.5, 30),
            0,
            sampleRate,
            required(state.bandFilters?.[band - 1]),
          );
          wet[0] += pair[0];
          wet[1] += pair[1];
        }
      } else if (effect.type === "De-Esser") {
        state.detectorFilter ??= prepareBiquad(state, "detect");
        const detected = biquadSample(
          input,
          "highpass",
          frequency,
          Math.SQRT1_2,
          0,
          sampleRate,
          state.detectorFilter,
        );
        const level = Math.max(Math.abs(detected[0]), Math.abs(detected[1]));
        const envelopeTime = level > state.level ? 0.001 : 0.05;
        state.level += (level - state.level) * (1 - Math.exp(-1 / (sampleRate * envelopeTime)));
        const target =
          depth * Math.max(0, 1 - db(p("threshold", -20)) / Math.max(1e-9, state.level));
        const reductionTime = target > (state.dynamicsGain ?? 0) ? 0.001 : 0.05;
        const reduction =
          (state.dynamicsGain ?? 0) +
          (target - (state.dynamicsGain ?? 0)) * (1 - Math.exp(-1 / (sampleRate * reductionTime)));
        state.dynamicsGain = reduction;
        wet[0] = l - detected[0] * reduction;
        wet[1] = r - detected[1] * reduction;
      } else {
        [wet[0], wet[1]] = biquadSample(
          input,
          kind,
          frequency,
          q,
          0,
          sampleRate,
          mainBiquad(state),
        );
      }
      if (effect.type === "Muffle") {
        wet[0] = l * (1 - depth) + wet[0] * depth;
        wet[1] = r * (1 - depth) + wet[1] * depth;
      }
      break;
    }
    case "Compressor":
    case "Limiter":
    case "Expander":
    case "Noise Gate":
    case "Transient Shaper": {
      const drive = effect.type === "Limiter" ? db(p("drive", 0)) : 1;
      const level = Math.max(Math.abs(l), Math.abs(r)) * drive;
      const threshold = db(p("threshold", -12));
      const coefficient =
        1 -
        Math.exp(
          -1 /
            (sampleRate * Math.max(0.00001, p(level > state.level ? "attack" : "release", 0.02))),
        );
      if (effect.type === "Limiter" && level > state.level) {
        // Catch peaks immediately; the envelope retains attenuation during release.
        state.level = level;
      } else {
        state.level += (level - state.level) * coefficient;
      }
      let gain = 1;
      if (effect.type === "Compressor" && state.level > threshold) {
        gain =
          (threshold + (state.level - threshold) / Math.max(1, p("ratio", 4))) /
          Math.max(1e-9, state.level);
      } else if (effect.type === "Limiter") {
        gain = drive * Math.min(1, db(p("ceiling", -0.5)) / Math.max(1e-9, state.level));
      } else if (effect.type === "Noise Gate") {
        const target = state.level < threshold ? 0 : 1;
        const previous = state.dynamicsGain ?? 0;
        const time = p(target > previous ? "attack" : "release", 0.02);
        gain =
          previous +
          (target - previous) * (1 - Math.exp(-1 / (sampleRate * Math.max(0.00001, time))));
        state.dynamicsGain = gain;
      } else if (effect.type === "Expander" && state.level < threshold) {
        gain = (state.level / Math.max(1e-9, threshold)) ** Math.max(0, p("ratio", 2) - 1);
      } else if (effect.type === "Transient Shaper") {
        gain = Math.max(
          0,
          1 + (level > state.level ? p("attackAmount", 0) : p("sustainAmount", 0)) / 100,
        );
      }
      if (effect.type === "Compressor") {
        gain *= db(p("makeup", 0));
      }
      wet[0] = l * gain;
      wet[1] = r * gain;
      break;
    }
    case "Fuzz":
    case "Hard Clipping": {
      const { linear: drive } = effectGain(state, p("drive", 6));
      const bias = p("bias", 0);
      const drivenL = l * drive + bias;
      const drivenR = r * drive + bias;
      if (effect.type === "Hard Clipping") {
        const threshold = Math.max(0.001, db(p("threshold", -3)));
        wet[0] = clamp(drivenL, -threshold, threshold);
        wet[1] = clamp(drivenR, -threshold, threshold);
      } else {
        wet[0] = Math.sign(drivenL) * (1 - Math.exp(-Math.abs(drivenL) * 3));
        wet[1] = Math.sign(drivenR) * (1 - Math.exp(-Math.abs(drivenR) * 3));
      }
      break;
    }
    case "Aliasing": {
      state.counter++;
      if (state.counter >= sampleRate / Math.min(8000, sampleRate)) {
        state.counter = 0;
        state.holdL = l;
        state.holdR = r;
      }
      wet[0] = state.holdL;
      wet[1] = state.holdR;
      break;
    }
    case "Tremolo":
    case "Ring Modulation": {
      const depth = clamp(p("depth", 50) / 100, 0, 1);
      const rate = clamp(p("rate", 2), 0.001, 100);
      const phase =
        overrides?.["phaseRadians"] ?? seconds * rate * TAU + (p("phase", 0) * Math.PI) / 180;
      const cutoff = clamp(p("frequency", 1200), 20, sampleRate * 0.45);
      const carrier = Math.sin(effect.type === "Tremolo" ? phase : seconds * cutoff * TAU);
      const gain =
        effect.type === "Tremolo" ? 1 - (depth * (1 - carrier)) / 2 : 1 - depth + carrier * depth;
      wet[0] = l * gain;
      wet[1] = r * gain;
      break;
    }
    case "Pan":
    case "Auto Pan":
    case "3D Panning": {
      const position = ((): number => {
        if (effect.type === "Auto Pan") {
          const depth = clamp(p("depth", 50) / 100, 0, 1);
          const rate = clamp(p("rate", 2), 0.001, 100);
          const phase =
            overrides?.["phaseRadians"] ?? seconds * rate * TAU + (p("phase", 0) * Math.PI) / 180;
          return clamp(p("center", 0) / 100 + Math.sin(phase) * depth, -1, 1);
        }
        return effect.type === "3D Panning"
          ? Math.sin((p("azimuth", 0) * Math.PI) / 180)
          : clamp(p("position", 0) / 100, -1, 1);
      })();
      const { mode } = effect.parameters;
      let sourceL = l;
      let sourceR = r;
      if (mode === "Mono") {
        sourceL = (l + r) / 2;
        sourceR = sourceL;
      }
      if (mode === "Split Stereo") {
        const left = clamp(p("left", -100) / 100, -1, 1);
        const right = clamp(p("right", 100) / 100, -1, 1);
        wet[0] =
          l * Math.cos(((left + 1) * Math.PI) / 4) + r * Math.cos(((right + 1) * Math.PI) / 4);
        wet[1] =
          l * Math.sin(((left + 1) * Math.PI) / 4) + r * Math.sin(((right + 1) * Math.PI) / 4);
      } else {
        wet[0] = sourceL * Math.cos((Math.max(0, position) * Math.PI) / 2);
        wet[1] = sourceR * Math.cos((Math.max(0, -position) * Math.PI) / 2);
      }
      break;
    }
    case "Mid/Side Processing": {
      const mid = ((l + r) / 2) * db(p("midGain", 0));
      const side = (((l - r) / 2) * db(p("sideGain", 0)) * 100) / 100;
      wet[0] = mid + side;
      wet[1] = mid - side;
      break;
    }
    case "Stereo Rotation": {
      const depth = clamp(p("depth", 50) / 100, 0, 1);
      const angle = ((p("angle", 0) * Math.PI) / 180) * depth;
      wet[0] = l * Math.cos(angle) - r * Math.sin(angle);
      wet[1] = l * Math.sin(angle) + r * Math.cos(angle);
      break;
    }
    case "Vinyl Simulation": {
      const noise = p("noise", 5) / 1000;
      wet[0] = l + (Math.random() * 2 - 1) * noise;
      wet[1] = r + (Math.random() * 2 - 1) * noise;
      break;
    }
    default: {
      direct = false;
      const { type } = effect;
      const delay = clamp(
        delaySeconds(effect, overrides, tempo),
        1 / sampleRate,
        TEMPO_DELAY_EFFECTS.has(type) ? 8 : 4,
      );
      const samples = Math.floor(delay * sampleRate);
      const position = (state.index - samples + state.left.length) % state.left.length;
      wet[0] = state.left[position] ?? 0;
      wet[1] = state.right[position] ?? 0;
      if (type === "Multitap Delay") {
        const taps = Math.round(clamp(p("taps", 3), 1, 8));
        for (let tap = 2; tap <= taps; tap++) {
          const tapPosition =
            (state.index - Math.floor(samples * tap) + state.left.length * 8) % state.left.length;
          wet[0] += (state.left[tapPosition] ?? 0) / tap;
          wet[1] += (state.right[tapPosition] ?? 0) / tap;
        }
      }
      const fb = clamp(p("feedback", 30) / 100, 0, 0.95);
      const damp =
        1 - Math.exp((-TAU * clamp(p("damping", 5000), 20, sampleRate * 0.45)) / sampleRate);
      state.lowL += (wet[0] - state.lowL) * damp;
      state.lowR += (wet[1] - state.lowR) * damp;
      state.left[state.index] = clamp(l + state.lowL * fb, -8, 8);
      state.right[state.index] = clamp(r + state.lowR * fb, -8, 8);
      state.index = (state.index + 1) % state.left.length;
      break;
    }
  }
  if (direct) {
    return [finite(wet[0]), finite(wet[1])];
  }
  // Delays, reverbs and layering effects retain the original alongside their wet signal.
  return [finite(l + wet[0]), finite(r + wet[1])];
};
// A render chain owns this binding until it resets, bypasses or changes type.
// Parameters remain on the effect so edits and automation never need rebinding.
export const prepareEffectProcessor = (
  effect: Effect,
  sampleRate: number,
): ((
  input: Stereo,
  seconds: number,
  overrides?: Record<string, number>,
  tempo?: number,
) => Stereo) => {
  let state = effectState(effect, sampleRate);
  let render = fastEffectProcessors.get(effect.type);
  let rateBound = sampleRateBoundEffect(effect.type);
  return (input, seconds, overrides, tempo = 150): Stereo => {
    if (!effect.enabled) {
      return input;
    }
    if (
      !state.active ||
      state.type !== effect.type ||
      (rateBound && state.sampleRate !== sampleRate)
    ) {
      state = effectState(effect, sampleRate);
      render = fastEffectProcessors.get(effect.type);
      rateBound = sampleRateBoundEffect(effect.type);
    }
    if (!render) {
      return processEffect(input, effect, sampleRate, seconds, overrides, tempo);
    }
    return render(input, effect, sampleRate, seconds, overrides, state, tempo);
  };
};
