import { clamp } from "./audio-math";
import type { AutomationLane, AutomationPoint, Channel, Song } from "./model";

type LaneReader = (at: number) => number | undefined;
const interpolateLane = (
  lane: AutomationLane,
  at: number,
  left: AutomationPoint | null | undefined,
  right: AutomationPoint | null | undefined,
): number | undefined => {
  if (!left || (!right && at > left.time)) {
    return undefined;
  }
  return !right || lane.interpolation === "hold"
    ? left.value
    : left.value +
        ((right.value - left.value) * (at - left.time)) / Math.max(1e-9, right.time - left.time);
};

// Scan neighboring points without sorting or copying on every audio sample.
// Equal-time points retain insertion order: the last point at the cursor wins.
export const evaluateLane = (lane: AutomationLane, at: number): number | undefined => {
  if (!lane.enabled) {
    return undefined;
  }
  let left: AutomationPoint | null = null;
  let right: AutomationPoint | null = null;
  for (const point of lane.points) {
    if (point.time <= at) {
      if (!left || point.time >= left.time) {
        left = point;
      }
    } else if (!right || point.time < right.time) {
      right = point;
    }
  }
  return interpolateLane(lane, at, left, right);
};

// Synchronous rendering can reuse a sorted view until the next editing boundary.
// The upper bound picks the last duplicate at or before the cursor, and the
// first duplicate after it, as the scanner does.
export const prepareLane = (lane: AutomationLane): LaneReader => {
  if (lane.points.length < 3 || lane.points.some((point) => !Number.isFinite(point.time))) {
    return (at): number | undefined => evaluateLane(lane, at);
  }
  const points = lane.points.toSorted((a, b) => a.time - b.time);
  let upper = 0;
  return (at): number | undefined => {
    if (!lane.enabled) {
      return undefined;
    }
    if (!(at >= (points[upper - 1]?.time ?? -Infinity) && at < (points[upper]?.time ?? Infinity))) {
      let low = 0;
      let high = points.length;
      while (low < high) {
        const mid = (low + high) >>> 1;
        if ((points[mid]?.time ?? Infinity) <= at) {
          low = mid + 1;
        } else {
          high = mid;
        }
      }
      upper = low;
    }
    return interpolateLane(lane, at, points[upper - 1], points[upper]);
  };
};

export type EffectiveGlobals = {
  tempo: number;
  volume: number;
};
export const initialGlobals = (song: Song): EffectiveGlobals => ({
  tempo: song.tempo,
  volume: song.volume,
});
export const applyGlobalLane = (result: EffectiveGlobals, target: string, value: number): void => {
  switch (target) {
    case "tempo": {
      result.tempo = clamp(value, 1, 300);
      break;
    }
    case "volume": {
      result.volume = clamp(value, 0, 100);
      break;
    }
    default: {
      break;
    }
  }
};
export const evaluateAutomation = (
  song: Song,
  bar: number,
  beat: number,
  muted: ReadonlySet<string> = new Set(),
  channels: readonly Channel[] = song.channels,
): EffectiveGlobals => {
  const result = initialGlobals(song);
  for (const channel of channels) {
    if (
      channel.kind !== "automation" ||
      channel.target.kind !== "song" ||
      !channel.enabled ||
      muted.has(channel.id)
    ) {
      continue;
    }
    const pattern = channel.patterns[channel.cells[bar] ?? 0];
    for (const lane of pattern?.lanes ?? []) {
      if (lane.effectId !== undefined && lane.effectId !== "") {
        continue;
      }
      const value = evaluateLane(lane, beat);
      if (value === undefined) {
        continue;
      }
      applyGlobalLane(result, lane.target, value);
    }
  }
  return result;
};
type GlobalBarAutomation = {
  lanes: Array<{ target: string; read: ReturnType<typeof prepareLane> }>;
  nextBar: AutomationLane[];
};
export class AutomationBlock {
  private readonly bars = new Map<number, GlobalBarAutomation>();
  private readonly readers = new Map<AutomationLane, ReturnType<typeof prepareLane>>();
  private readonly channels: readonly Channel[];
  private readonly globals: readonly Channel[];
  private readonly muted: ReadonlySet<string>;

  public constructor(
    channels: readonly Channel[],
    globals: readonly Channel[],
    muted: ReadonlySet<string>,
  ) {
    this.channels = channels;
    this.globals = globals;
    this.muted = muted;
  }

  public read(lane: AutomationLane, beat: number): number | undefined {
    let points = this.readers.get(lane);
    if (!points) {
      points = prepareLane(lane);
      this.readers.set(lane, points);
    }
    return points(beat);
  }

  public forBar(bar: number): GlobalBarAutomation {
    const existing = this.bars.get(bar);
    if (existing) {
      return existing;
    }
    const lanes: GlobalBarAutomation["lanes"] = [];
    for (const channel of this.globals) {
      if (channel.enabled && !this.muted.has(channel.id)) {
        for (const lane of channel.patterns[channel.cells[bar] ?? 0]?.lanes ?? []) {
          if (lane.enabled && (lane.effectId === undefined || lane.effectId === "")) {
            lanes.push({
              target: lane.target,
              read: prepareLane(lane),
            });
          }
        }
      }
    }
    const nextBar: AutomationLane[] = [];
    for (const channel of this.channels) {
      if (channel.enabled && !this.muted.has(channel.id)) {
        for (const lane of channel.patterns[channel.cells[bar] ?? 0]?.lanes ?? []) {
          if (lane.enabled && lane.target === "nextBar") {
            nextBar.push(lane);
          }
        }
      }
    }
    const prepared = { lanes, nextBar };
    this.bars.set(bar, prepared);
    return prepared;
  }
}
