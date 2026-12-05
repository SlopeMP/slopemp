// Copyright (c) John Nesky and contributing authors.
// SPDX-License-Identifier: MIT
// See ../license/README.md for the source and license.
import { required } from "./model";
import type { Channel, Note } from "./model";
export const barWidth = 32;
export const patternHeight = 28;
const loopHeight = 20;
export type ChannelColors = {
  readonly channel: string;
  readonly dim: string;
  readonly note: string;
  readonly secondary: string;
};
export const trackColors: readonly ChannelColors[] = [
  { channel: "#5fe0c8", dim: "#366963", note: "#74ebd4", secondary: "#2f8c7e" },
  { channel: "#f5b544", dim: "#7a5e2f", note: "#ffc966", secondary: "#a67628" },
  { channel: "#8ce05a", dim: "#486b36", note: "#a5ec79", secondary: "#4e8c35" },
  { channel: "#f2785c", dim: "#7a4438", note: "#ff967d", secondary: "#a84a38" },
  { channel: "#4dc2f5", dim: "#2e5e78", note: "#75d2ff", secondary: "#2b79a6" },
  { channel: "#e070d6", dim: "#703c6b", note: "#f592eb", secondary: "#994091" },
  { channel: "#e6e055", dim: "#736f32", note: "#f5f078", secondary: "#9c962c" },
  { channel: "#6e8cff", dim: "#3d497d", note: "#94abff", secondary: "#445bb3" },
  { channel: "#f26699", dim: "#783850", note: "#ff8ab5", secondary: "#a63b64" },
  { channel: "#4fd98b", dim: "#2e6949", note: "#6ee8a2", secondary: "#2b8a55" },
  { channel: "#f59042", dim: "#7a4d2b", note: "#ffaa66", secondary: "#a85c25" },
  { channel: "#a878f7", dim: "#544078", note: "#c299ff", secondary: "#6f48ab" },
];
export const automationColors: readonly ChannelColors[] = [
  { channel: "#b8d0e8", dim: "#5b6d80", note: "#cfe2f5", secondary: "#6f8ba8" },
  { channel: "#d4b8f0", dim: "#6b5b7d", note: "#e4d0fa", secondary: "#8c72ad" },
  { channel: "#e3cfa8", dim: "#736752", note: "#f2e2c2", secondary: "#9e8b67" },
  { channel: "#e8b8c8", dim: "#755a63", note: "#f7d0dd", secondary: "#a37283" },
];
export const colorsForChannel = (index: number, kind: Channel["kind"] = "track"): ChannelColors => {
  const palette = kind === "automation" ? automationColors : trackColors;
  const normalized = ((index % palette.length) + palette.length) % palette.length;
  return required(palette[normalized]);
};
export const colorsForSongChannel = (
  channels: readonly Channel[],
  index: number,
): ChannelColors => {
  const channel = channels[index];
  if (!channel) {
    return colorsForChannel(Math.max(0, index), "track");
  }
  let kindIndex = 0;
  for (let i = 0; i < index; i++) {
    if (channels[i]?.kind === channel.kind) {
      kindIndex++;
    }
  }
  return colorsForChannel(kindIndex, channel.kind);
};
const prettyNumber = (value: number): string => value.toFixed(2).replace(/\.?0*$/u, "");
export const notePath = (
  note: Note,
  pitch: number,
  pixelsPerBeat: number,
  pitchToY: (pitch: number) => number,
  radius: number,
  showSize: boolean,
): string => {
  const { start } = note;
  const { pins } = note;
  if (pins.length === 0) {
    return "";
  }
  const totalWidth: number = pixelsPerBeat * (required(pins.at(-1)).time + required(pins[0]).time);
  const endOffset: number = 0.5 * Math.min(2, totalWidth - 1);

  let nextPin: Note["pins"][number] = required(pins[0]);

  let pathString: string = `M ${prettyNumber(pixelsPerBeat * (start + nextPin.time) + endOffset)} ${prettyNumber(pitchToY(pitch + nextPin.interval) + radius * (showSize ? nextPin.volume / 3 : 1))} `;
  for (let i: number = 1; i < pins.length; i++) {
    const prevPin: Note["pins"][number] = nextPin;
    nextPin = required(pins[i]);
    const prevSide: number = pixelsPerBeat * (start + prevPin.time) + (i === 1 ? endOffset : 0);
    const nextSide: number =
      pixelsPerBeat * (start + nextPin.time) - (i === pins.length - 1 ? endOffset : 0);
    const prevHeight: number = pitchToY(pitch + prevPin.interval);
    const nextHeight: number = pitchToY(pitch + nextPin.interval);
    const prevSize: number = showSize ? prevPin.volume / 3 : 1;
    const nextSize: number = showSize ? nextPin.volume / 3 : 1;
    pathString += `L ${prettyNumber(prevSide)} ${prettyNumber(prevHeight - radius * prevSize)} `;
    if (prevPin.interval > nextPin.interval) {
      pathString += `L ${prettyNumber(prevSide + 1)} ${prettyNumber(prevHeight - radius * prevSize)} `;
    }
    if (prevPin.interval < nextPin.interval) {
      pathString += `L ${prettyNumber(nextSide - 1)} ${prettyNumber(nextHeight - radius * nextSize)} `;
    }
    pathString += `L ${prettyNumber(nextSide)} ${prettyNumber(nextHeight - radius * nextSize)} `;
  }
  for (let i: number = pins.length - 2; i >= 0; i--) {
    const prevPin: Note["pins"][number] = nextPin;
    nextPin = required(pins[i]);
    const prevSide: number =
      pixelsPerBeat * (start + prevPin.time) - (i === pins.length - 2 ? endOffset : 0);
    const nextSide: number = pixelsPerBeat * (start + nextPin.time) + (i === 0 ? endOffset : 0);
    const prevHeight: number = pitchToY(pitch + prevPin.interval);
    const nextHeight: number = pitchToY(pitch + nextPin.interval);
    const prevSize: number = showSize ? prevPin.volume / 3 : 1;
    const nextSize: number = showSize ? nextPin.volume / 3 : 1;
    pathString += `L ${prettyNumber(prevSide)} ${prettyNumber(prevHeight + radius * prevSize)} `;
    if (prevPin.interval < nextPin.interval) {
      pathString += `L ${prettyNumber(prevSide - 1)} ${prettyNumber(prevHeight + radius * prevSize)} `;
    }
    if (prevPin.interval > nextPin.interval) {
      pathString += `L ${prettyNumber(nextSide + 1)} ${prettyNumber(nextHeight + radius * nextSize)} `;
    }
    pathString += `L ${prettyNumber(nextSide)} ${prettyNumber(nextHeight + radius * nextSize)} `;
  }
  pathString += "z";

  return pathString;
};

export const loopPath = (start: number, end: number, inset = 2): string => {
  const radius = loopHeight / 2;
  return `M ${start + radius} ${inset} L ${end - radius} ${inset} A ${radius - inset} ${radius - inset} 0 0 1 ${end - radius} ${loopHeight - inset} L ${start + radius} ${loopHeight - inset} A ${radius - inset} ${radius - inset} 0 0 1 ${start + radius} ${inset} z`;
};

// The insertion cursor aligns the copied length to beats and stops at neighboring notes.
export const insertionRange = (
  beat: number,
  length: number,
  rhythm: number,
  beats: number,
  notes: readonly Note[],
): { start: number; end: number } => {
  const unit = 1 / rhythm;
  const part = Math.floor(Math.max(0, Math.min(beats - unit, beat)) / unit) * unit;
  const maxDivision = rhythm % 3 === 0 && rhythm % 4 !== 0 ? 1 / 3 : 1 / 2;
  const fullBeats = Math.floor(part);
  const mod = part - fullBeats;
  let start = fullBeats;
  if (length === 1 / 24) {
    start = part;
  } else if (length === 1) {
    if (mod > maxDivision) {
      start += Math.floor(mod / maxDivision) * maxDivision;
    }
  } else if (length < 1) {
    let division = 24 % Math.round(length * 24) === 0 ? length : Math.min(length, maxDivision);
    while (division < maxDivision && 24 % Math.round(division * 24) !== 0) {
      division += 1 / 24;
    }
    start += Math.floor(mod / division) * division;
  }
  let end = start + length;
  const previous = notes.findLast((n) => n.end <= beat)?.end ?? 0;
  const next = notes.find((n) => n.start > beat)?.start ?? beats;
  if (start < previous) {
    start = previous;
    end = Math.min(next, start + length);
  } else if (end > next) {
    end = next;
    start = Math.max(previous, end - length);
  }
  return { start, end };
};
