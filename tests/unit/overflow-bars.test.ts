import { expect, test } from "bun:test";

import { createNote, createSong, required, validateSong } from "../../src/model";
import { assignPattern, evaluatePin, setBeatsPerBar } from "../../src/operations";

test("overflow fills pattern slots across channels after preserving reused and unused patterns", () => {
  const song = createSong();
  const first = required(song.channels[0]);
  const last = required(song.channels[2]);
  required(first.patterns[1]).notes = [createNote(0, 1, 48)];
  first.cells[0] = 1;
  first.cells[1] = 1;
  required(first.patterns[8]).notes = [createNote(0, 1, 60)];

  for (let slot = 1; slot <= song.patternCount; slot++) {
    required(last.patterns[slot]).notes = [
      createNote(0, 1, 40 + slot),
      createNote(4, 5, 60 + slot),
    ];
    last.cells[slot - 1] = slot;
  }

  setBeatsPerBar(song, 4, "overflow");

  expect(song.patternCount).toBeGreaterThan(8);
  expect(required(first.cells[0])).toBe(required(first.cells[2]));
  expect(Object.values(first.patterns).some((pattern) => pattern.notes[0]?.pitches[0] === 60)).toBe(
    true,
  );
  for (const [channelIndex, channel] of song.channels.entries()) {
    for (let slot = 1; slot <= song.patternCount; slot++) {
      expect(channel.patterns[slot]).toBeDefined();
    }
    assignPattern(
      song,
      { channelStart: channelIndex, channelEnd: channelIndex, barStart: 0, barEnd: 0 },
      song.patternCount,
    );
  }
  expect(() => {
    validateSong(song);
  }).not.toThrow();
});

test.each([
  { pitches: [2], bend: -6 },
  { pitches: [105], bend: 8 },
  { pitches: [48], bend: 3 },
  { pitches: [0, 2, 108], bend: -6 },
  { pitches: [103, 105, 108], bend: 8 },
  { pitches: [0, 2, 5], bend: -8 },
])(
  "overflow preserves bounded integer chord pitches and sounding contours: %j",
  ({ pitches, bend }) => {
    const song = createSong();
    const channel = required(song.channels[0]);
    const note = createNote(0, 8, [...pitches]);
    required(note.pins[1]).interval = bend;
    required(channel.patterns[1]).notes = [note];
    channel.cells[0] = 1;

    setBeatsPerBar(song, 4, "overflow");

    for (const bar of [0, 1]) {
      const part = required(required(channel.patterns[required(channel.cells[bar])]).notes[0]);
      expect(part.pitches.every(Number.isInteger)).toBe(true);
      expect(part.pitches.every((pitch) => pitch >= 0 && pitch <= 108)).toBe(true);
      expect(new Set(part.pitches).size).toBe(pitches.length);
      for (const time of [0, 1, 2, 4]) {
        expect(part.pitches.map((pitch) => pitch + evaluatePin(part, time).interval)).toEqual(
          pitches.map((pitch) => pitch + evaluatePin(note, bar * 4 + time).interval),
        );
      }
    }
    expect(() => {
      validateSong(song);
    }).not.toThrow();
  },
);

test("overflow keeps the entire rebased pin contour within interval bounds", () => {
  const song = createSong();
  const channel = required(song.channels[0]);
  const note = createNote(0, 8, 54);
  note.pins = [
    { time: 0, interval: 0, volume: 3 },
    { time: 4, interval: 100, volume: 3 },
    { time: 8, interval: -108, volume: 3 },
  ];
  required(channel.patterns[1]).notes = [note];
  channel.cells[0] = 1;

  setBeatsPerBar(song, 4, "overflow");

  const part = required(required(channel.patterns[required(channel.cells[1])]).notes[0]);
  expect(part.pitches).toEqual([54]);
  expect(part.pins.map((pin) => pin.interval)).toEqual([100, -108]);
  expect(() => {
    validateSong(song);
  }).not.toThrow();
});
