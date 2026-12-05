import { describe, expect, test } from "bun:test";

import { createNote, createSong, emptyPattern, required, validateSong } from "../../src/model";
import type { Selection, Song } from "../../src/model";
import { copyPatterns, cutPatterns } from "../../src/operations";

const selection = (barEnd = 0): Selection => ({
  channelStart: 0,
  channelEnd: 0,
  barStart: 0,
  barEnd,
});

const songWithPattern = (cells: number[]): Song => {
  const song = createSong();
  const channel = required(song.channels[0]);
  channel.cells.fill(0);
  cells.forEach((number, bar) => {
    channel.cells[bar] = number;
  });
  required(channel.patterns[1]).notes = [createNote(0, 2, 48)];
  return song;
};

describe("cutPatterns", () => {
  test("keeps a pattern referenced outside the selected bars", () => {
    const song = songWithPattern([1, 1, 1, 0]);
    const channel = required(song.channels[0]);
    const original = structuredClone(required(channel.patterns[1]));
    const copied = copyPatterns(song, selection(1));
    const clipboard = cutPatterns(song, selection(1));

    expect(channel.cells.slice(0, 4)).toEqual([0, 0, 1, 0]);
    expect(channel.patterns[1]).toEqual(original);
    expect(required(clipboard.rows[0]).cells).toEqual([1, 1]);
    expect(clipboard).toEqual(copied);
    expect(clipboard.wholeBars).toBe(true);
    validateSong(song);
  });

  test("clears an unshared pattern after copying it", () => {
    const song = songWithPattern([1, 1, 0, 0]);
    const channel = required(song.channels[0]);
    const copied = copyPatterns(song, selection(1));
    const clipboard = cutPatterns(song, selection(1));

    expect(channel.cells.slice(0, 4)).toEqual([0, 0, 0, 0]);
    expect(channel.patterns[1]).toEqual(emptyPattern());
    expect(clipboard).toEqual(copied);
    validateSong(song);
  });

  test("cuts selected time and copies the cropped content", () => {
    const song = songWithPattern([1, 0, 0, 0]);
    const channel = required(song.channels[0]);
    const clipboard = cutPatterns(song, { ...selection(), timeStart: 0.5, timeEnd: 1.5 });

    expect(channel.cells[0]).toBe(1);
    expect(clipboard.wholeBars).toBe(false);
    expect(clipboard.duration).toBe(1);
    expect(
      required(required(clipboard.rows[0]).patterns[1]).notes.map((note) => [note.start, note.end]),
    ).toEqual([[0, 1]]);
    expect(required(channel.patterns[1]).notes.map((note) => [note.start, note.end])).toEqual([
      [0, 0.5],
      [1.5, 2],
    ]);
    validateSong(song);
  });
});
