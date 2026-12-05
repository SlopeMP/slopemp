import { expect, test } from "bun:test";

import {
  automationColors,
  colorsForChannel,
  colorsForSongChannel,
  insertionRange,
  loopPath,
  notePath,
  trackColors,
} from "../../src/editor-geometry";
import { createChannel, createNote, required } from "../../src/model";
import fixtures from "../fixtures/note-paths.json";

test("note paths match the reference for bends, varying sizes, and fractional widths", () => {
  for (const fixture of fixtures) {
    expect(
      notePath(
        fixture.note,
        fixture.pitch,
        fixture.width,
        (pitch) => 13 * (37 - pitch - 0.5),
        fixture.radius,
        fixture.showSize,
      ),
    ).toBe(fixture.path);
  }
});

test("a note starting bent closes its outline at the bent pitch", () => {
  const note = createNote(0, 1, 48);
  note.pins = [
    { time: 0, interval: 18, volume: 1 },
    { time: 1, interval: -18, volume: 3 },
  ];
  const pitchToY = (pitch: number): number => (80 - pitch) * 10;
  expect(notePath(note, 48, 20, pitchToY, 6, false)).toBe(
    "M 1 146 L 1 134 L 2 134 L 19 494 L 19 506 L 18 506 L 1 146 z",
  );
  expect(notePath(note, 48, 20, pitchToY, 6, true)).toBe(
    "M 1 142 L 1 138 L 2 138 L 19 494 L 19 506 L 18 506 L 1 142 z",
  );
});

test("insertion follows beat alignment and clips to neighboring notes", () => {
  expect(insertionRange(0.25, 1, 4, 8, [])).toEqual({ start: 0, end: 1 });
  expect(insertionRange(0.75, 1, 4, 8, [])).toEqual({ start: 0.5, end: 1.5 });
  expect(insertionRange(1, 1, 4, 8, [createNote(0, 0.75, 48), createNote(1.25, 2, 48)])).toEqual({
    start: 0.75,
    end: 1.25,
  });
  expect(insertionRange(7.9, 1, 4, 8, [])).toEqual({ start: 7, end: 8 });
});

test("the loop uses a 20 px capsule with a 4 px hover inset", () => {
  expect(loopPath(0, 128)).toBe("M 10 2 L 118 2 A 8 8 0 0 1 118 18 L 10 18 A 8 8 0 0 1 10 2 z");
  expect(loopPath(0, 20, 4)).toBe("M 10 4 L 10 4 A 6 6 0 0 1 10 16 L 10 16 A 6 6 0 0 1 10 4 z");
});

test("track and automation palettes have 12 and 4 unique colors respectively", () => {
  expect(trackColors).toHaveLength(12);
  expect(automationColors).toHaveLength(4);

  const trackChannelSet = new Set(trackColors.map((entry) => entry.channel));
  const automationChannelSet = new Set(automationColors.map((entry) => entry.channel));
  expect(trackChannelSet.size).toBe(12);
  expect(automationChannelSet.size).toBe(4);
  for (const color of automationChannelSet) {
    expect(trackChannelSet.has(color)).toBe(false);
  }

  expect(colorsForChannel(0, "track")).toEqual(required(trackColors[0]));
  expect(colorsForChannel(12, "track")).toEqual(required(trackColors[0]));
  expect(colorsForChannel(0, "automation")).toEqual(required(automationColors[0]));
  expect(colorsForChannel(4, "automation")).toEqual(required(automationColors[0]));
});

test("song channel colors index track and automation palettes independently", () => {
  const channels = [
    createChannel("track"),
    createChannel("track"),
    createChannel("track"),
    createChannel("automation"),
    createChannel("automation"),
  ];
  expect(colorsForSongChannel(channels, 0)).toEqual(required(trackColors[0]));
  expect(colorsForSongChannel(channels, 2)).toEqual(required(trackColors[2]));
  expect(colorsForSongChannel(channels, 3)).toEqual(required(automationColors[0]));
  expect(colorsForSongChannel(channels, 4)).toEqual(required(automationColors[1]));

  channels.splice(3, 0, createChannel("track"));
  expect(colorsForSongChannel(channels, 3)).toEqual(required(trackColors[3]));
  expect(colorsForSongChannel(channels, 4)).toEqual(required(automationColors[0]));
  expect(colorsForSongChannel(channels, 5)).toEqual(required(automationColors[1]));
});
