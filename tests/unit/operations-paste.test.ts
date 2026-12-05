import { describe, expect, test } from "bun:test";

import { createNote, createSong, required, validateSong } from "../../src/model";
import type { Selection, Song } from "../../src/model";
import { copyPatterns, pastePatterns, validateClipboard } from "../../src/operations";
import type { PatternClipboard } from "../../src/operations";
import { History } from "../../src/song-history";

const cell = (): Selection => ({ channelStart: 0, channelEnd: 0, barStart: 0, barEnd: 0 });
const destination = (shared = true): Song => {
  const song = createSong();
  const channel = required(song.channels[0]);
  channel.cells.fill(0);
  channel.cells[0] = 1;
  channel.cells[1] = shared ? 1 : 0;
  required(channel.patterns[1]).notes = [createNote(0, 4, 48)];
  return song;
};
const clipboard = (silence = false): PatternClipboard => {
  const song = destination(false);
  const channel = required(song.channels[0]);
  if (silence) {
    channel.cells[0] = 0;
  } else {
    required(channel.patterns[1]).notes = [createNote(0, 1, 60)];
  }
  return copyPatterns(song, cell());
};

describe("single-cell paste", () => {
  for (const silence of [false, true]) {
    for (const timeRange of [false, true]) {
      test(`preserves shared content and undo (silence=${silence}, time=${timeRange})`, () => {
        const history = new History(destination());
        const before = structuredClone(history.song);
        const original = structuredClone(required(required(history.song.channels[0]).patterns[1]));
        const selection = timeRange ? { ...cell(), timeStart: 1, timeEnd: 2 } : cell();
        history.execute((song): void => {
          pastePatterns(song, selection, clipboard(silence));
        });
        const channel = required(history.song.channels[0]);
        expect(channel.cells[0]).not.toBe(channel.cells[1]);
        expect(channel.patterns[required(channel.cells[1])]).toEqual(original);
        const pasted = required(channel.patterns[required(channel.cells[0])]);
        if (timeRange) {
          expect(pasted.notes[0]?.start).toBe(0);
          expect(pasted.notes.at(-1)?.end).toBe(4);
        } else {
          expect(pasted.notes.length).toBe(silence ? 0 : 1);
        }
        validateSong(history.song);
        history.undo();
        expect(history.song).toEqual(before);
        history.redo();
        validateSong(history.song);
      });
    }
    test(`preserves unique destination identity (silence=${silence})`, () => {
      const song = destination(false);
      pastePatterns(song, cell(), clipboard(silence));
      expect(required(song.channels[0]).cells[0]).toBe(1);
      validateSong(song);
    });
  }

  test("isolates automation lanes", () => {
    const song = destination();
    const channel = required(song.channels[0]);
    channel.kind = "automation";
    const source = clipboard();
    required(source.rows[0]).kind = "automation";
    required(required(source.rows[0]).patterns[1]).lanes = [
      {
        id: "lane",
        target: "volume",
        interpolation: "linear",
        enabled: true,
        points: [
          { time: 0, value: 0 },
          { time: 1, value: 1 },
        ],
      },
    ];
    const before = structuredClone(channel.patterns[1]);
    pastePatterns(song, cell(), source);
    expect(channel.patterns[1]).toEqual(before);
    expect(required(channel.patterns[required(channel.cells[0])]).lanes.length).toBeGreaterThan(0);
    validateSong(song);
  });
});

describe("clipboard validation", () => {
  const corruptions: Array<[string, (value: PatternClipboard) => void]> = [
    [
      "interpolation",
      (value): void => {
        Object.assign(required(required(required(value.rows[0]).patterns[1]).lanes[0]), {
          interpolation: "curve",
        });
      },
    ],
    [
      "enabled",
      (value): void => {
        Object.assign(required(required(required(value.rows[0]).patterns[1]).lanes[0]), {
          enabled: 1,
        });
      },
    ],
    [
      "effectId",
      (value): void => {
        Object.assign(required(required(required(value.rows[0]).patterns[1]).lanes[0]), {
          effectId: 5,
        });
      },
    ],
    [
      "point order",
      (value): void => {
        required(required(required(value.rows[0]).patterns[1]).lanes[0]).points.reverse();
      },
    ],
    [
      "point value",
      (value): void => {
        required(required(required(required(value.rows[0]).patterns[1]).lanes[0]).points[0]).value =
          1_000_001;
      },
    ],
    [
      "continuation",
      (value): void => {
        Object.assign(required(required(required(value.rows[0]).patterns[1]).notes[0]), {
          continues: 1,
        });
      },
    ],
    [
      "duplicate pitches",
      (value): void => {
        required(required(required(value.rows[0]).patterns[1]).notes[0]).pitches = [60, 60];
      },
    ],
    [
      "non-finite pitch",
      (value): void => {
        required(required(required(value.rows[0]).patterns[1]).notes[0]).pitches = [Infinity];
      },
    ],
    [
      "missing pins",
      (value): void => {
        required(required(required(value.rows[0]).patterns[1]).notes[0]).pins = [];
      },
    ],
    [
      "pin volume",
      (value): void => {
        required(required(required(required(value.rows[0]).patterns[1]).notes[0]).pins[0]).volume =
          4;
      },
    ],
    [
      "pin interval",
      (value): void => {
        required(
          required(required(required(value.rows[0]).patterns[1]).notes[0]).pins[0],
        ).interval = 109;
      },
    ],
    [
      "pin order",
      (value): void => {
        required(required(required(value.rows[0]).patterns[1]).notes[0]).pins.reverse();
      },
    ],
    [
      "pin end",
      (value): void => {
        required(required(required(required(value.rows[0]).patterns[1]).notes[0]).pins[1]).time = 2;
      },
    ],
    [
      "missing pattern",
      (value): void => {
        required(value.rows[0]).cells = [2];
      },
    ],
    [
      "negative cell",
      (value): void => {
        required(value.rows[0]).cells = [-1];
      },
    ],
    [
      "fractional cell",
      (value): void => {
        required(value.rows[0]).cells = [1.5];
      },
    ],
    [
      "zero pattern",
      (value): void => {
        required(value.rows[0]).patterns[0] = { notes: [], lanes: [] };
      },
    ],
    [
      "negative pattern",
      (value): void => {
        required(value.rows[0]).patterns[-1] = { notes: [], lanes: [] };
      },
    ],
    [
      "unreferenced invalid pattern",
      (value): void => {
        Object.assign(required(value.rows[0]).patterns, { 2: { notes: null, lanes: [] } });
      },
    ],
    [
      "duration",
      (value): void => {
        value.duration = Number.NaN;
      },
    ],
    [
      "short duration",
      (value): void => {
        value.duration = 0.5;
      },
    ],
  ];
  for (const [name, corrupt] of corruptions) {
    test(`rejects ${name} without mutation`, () => {
      const value = clipboard();
      required(required(value.rows[0]).patterns[1]).lanes = [
        {
          id: "lane",
          target: "volume",
          enabled: true,
          interpolation: "linear",
          points: [
            { time: 0, value: 0 },
            { time: 1, value: 1 },
          ],
        },
      ];
      expect(validateClipboard(value)).toBe(true);
      corrupt(value);
      expect(validateClipboard(value)).toBe(false);
      const song = destination();
      const before = structuredClone(song);
      expect(pastePatterns(song, cell(), value)).toEqual([]);
      expect(song).toEqual(before);
    });
  }
});
