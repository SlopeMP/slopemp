import { describe, expect, test } from "bun:test";

import { importMidi } from "../../src/midi";

const midi = (events: number[], trackCount = 1): Uint8Array =>
  new Uint8Array([
    77,
    84,
    104,
    100,
    0,
    0,
    0,
    6,
    0,
    0,
    trackCount >> 8,
    trackCount & 255,
    0,
    1,
    77,
    84,
    114,
    107,
    0,
    0,
    0,
    events.length,
    ...events,
  ]);

describe("MIDI import limits", () => {
  test("rejects an enormous note span before allocating patterns", () => {
    const file = midi([0, 144, 60, 100, 255, 255, 255, 127, 128, 60, 0, 0, 255, 47, 0]);
    expect(() => importMidi(file)).toThrow("MIDI song exceeds the 4096-bar import limit.");
  });

  test("imports a normal note", () => {
    const song = importMidi(midi([0, 144, 60, 100, 1, 128, 60, 0, 0, 255, 47, 0]));
    expect(song.barCount).toBe(1);
    expect(song.channels[0]?.patterns[1]?.notes.length).toBe(1);
  });

  test("rejects an excessive track count", () => {
    expect(() => importMidi(midi([], 1025))).toThrow("too many tracks");
  });
});

test("track reads cannot consume a following track header", () => {
  for (const events of [[0, 144, 60], [128], [0, 255], [0, 255, 3, 128], [0, 240, 128]]) {
    const first = midi(events, 2);
    const next = midi([0, 255, 47, 0]).slice(14);
    const file = new Uint8Array([...first, ...next]);
    expect(() => importMidi(file)).toThrow("Truncated MIDI file.");
  }
});

test("rejects a truncated extended header", () => {
  const file = midi([]);
  file[7] = 100;
  expect(() => importMidi(file)).toThrow("Truncated MIDI header.");
});

test("meta and SysEx events cancel running status", () => {
  for (const event of [
    [255, 1, 0],
    [240, 1, 247],
    [247, 0],
  ]) {
    expect(() => importMidi(midi([0, 144, 60, 100, 0, ...event, 1, 60, 0]))).toThrow(
      "Invalid MIDI running status.",
    );
    const song = importMidi(midi([0, 144, 60, 100, 0, ...event, 1, 128, 60, 0, 0, 255, 47, 0]));
    expect(song.channels[0]?.patterns[1]?.notes.length).toBe(1);
  }
});

test("rejects system common and realtime statuses in SMF tracks", () => {
  for (let status = 241; status <= 254; status++) {
    if (status === 247) {
      continue;
    }
    expect(() => importMidi(midi([0, status, 0, 0]))).toThrow("Unsupported MIDI system status.");
  }
});

test("channel running status and bends remain accurate across note boundaries", () => {
  const song = importMidi(
    midi([0, 144, 60, 100, 1, 64, 100, 0, 224, 127, 127, 1, 128, 60, 0, 1, 64, 0, 0, 255, 47, 0]),
  );
  const notes = song.channels[0]?.patterns[1]?.notes;
  expect(notes?.map((note) => note.pitches)).toEqual([[48], [48, 52], [52]]);
  expect(notes?.[0]?.pins[0]?.interval).toBe(0);
  expect(notes?.[1]?.pins[0]?.interval).toBe(2);
  expect(notes?.[2]?.pins[0]?.interval).toBe(2);
});
