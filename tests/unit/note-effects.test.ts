import { expect, test } from "bun:test";

import { createNote } from "../../src/model";
import { closedNotePath, diffNoteRibbons, stepPlayheadNotes } from "../../src/note-effects";

test("attacks each chord pitch once, then follows its bend and expression until the end", () => {
  const note = createNote(1, 3, 48);
  note.pitches.push(52);
  note.pins = [
    { time: 0, interval: 0, volume: 3 },
    { time: 2, interval: 4, volume: 1 },
  ];
  const first = stepPlayheadNotes([note], 4, null, 0.25, new Set());
  expect(
    first.hits.map(({ pitch, beat, interval, volume }) => [pitch, beat, interval, volume]),
  ).toEqual([
    [48, 1, 0, 3],
    [52, 1, 0, 3],
  ]);
  const held = stepPlayheadNotes([note], 4, 0.25, 0.5, first.activeKeys);
  expect(held.hits).toEqual([]);
  expect(
    held.slides.map(({ pitch, beat, progress, interval, volume }) => [
      pitch,
      beat,
      progress,
      interval,
      volume,
    ]),
  ).toEqual([
    [48, 2, 0.5, 2, 2],
    [52, 2, 0.5, 2, 2],
  ]);
  const end = stepPlayheadNotes([note], 4, 0.5, 0.75, held.activeKeys);
  expect(end.slides).toEqual([]);
  expect(end.activeKeys.size).toBe(0);
});

test("detects short notes crossed between frames", () => {
  const note = createNote(1, 1.125, 48);
  const frame = stepPlayheadNotes([note], 4, 0.125, 0.375, new Set());
  expect(frame.hits).toMatchObject([{ note, beat: 1 }]);
  expect(frame.slides).toEqual([]);
});

test("detects short notes at beat zero across bar and loop wraps", () => {
  const note = createNote(0, 0.125, 48);
  for (const [previous, current, loop] of [
    [0.99, 1.05, { start: 0, end: 4 }],
    [3.99, 0.05, { start: 0, end: 4 }],
    [0.99, 0.05, { start: 0, end: 1 }],
  ] as const) {
    const frame = stepPlayheadNotes([note], 4, previous, current, new Set(), loop);
    expect(frame.hits).toMatchObject([{ note, beat: 0 }]);
    expect(frame.slides).toEqual([]);
  }
  const multiBarLoop = { start: 0, end: 4 };
  for (const [previous, current] of [
    [0.5, 0.25],
    [0.25, 2.5],
    [0.9, 0.25],
    [0.95, 0.05],
    [0.95, 2.05],
  ] as const) {
    const seek = stepPlayheadNotes([note], 4, previous, current, new Set(), multiBarLoop);
    expect(seek.hits).toEqual([]);
  }
});

test("restarts attacks across bar boundaries, loop wraps and backward seeks", () => {
  const note = createNote(0, 4, 48);
  const first = stepPlayheadNotes([note], 4, null, 0, new Set());
  for (const [previous, current] of [
    [0.875, 1],
    [3.875, 0],
    [0.5, 0.25],
  ] as const) {
    const frame = stepPlayheadNotes([note], 4, previous, current, first.activeKeys);
    expect(frame.hits).toMatchObject([{ note, beat: 0 }]);
  }
});

test("a tied note slides at bar start without attacking", () => {
  const note = { ...createNote(0, 2, 48), continues: true };
  const frame = stepPlayheadNotes([note], 4, 0.875, 1, new Set());
  expect(frame.hits).toEqual([]);
  expect(frame.slides).toMatchObject([{ note, beat: 0, progress: 0 }]);
});

test("ribbon diffs use note IDs and pitches and keep the original removal geometry", () => {
  const before = createNote(0, 2, 48);
  before.pitches.push(52);
  const after = { ...before, end: 3, pitches: [48, 55] };
  const removed = createNote(3, 4, 60);
  const added = createNote(4, 5, 60);
  expect(diffNoteRibbons([before, removed], [after, added])).toEqual({
    added: [
      { key: JSON.stringify([after.id, 55]), note: after, pitch: 55 },
      { key: JSON.stringify([added.id, 60]), note: added, pitch: 60 },
    ],
    removed: [
      { key: JSON.stringify([before.id, 52]), note: before, pitch: 52 },
      { key: JSON.stringify([removed.id, 60]), note: removed, pitch: 60 },
    ],
  });
});

test("closes expanding paths without duplicating the starting corner", () => {
  expect(closedNotePath("M 1 8 L 1 2 L 40 2 L 40 8 L 1 8 z")).toBe("M 1 8 L 1 2 L 40 2 L 40 8 z");
  const bend = "M 1 8 L 1 2 L 19 -3 L 20 -3 L 39 -3 L 39 3 L 20 3 L 19 3";
  expect(closedNotePath(`${bend} L 1 8 z`)).toBe(`${bend} z`);
  expect(closedNotePath(`${bend} z`)).toBe(`${bend} z`);
  expect(closedNotePath("")).toBe("");
});
