import { expect, spyOn, test } from "bun:test";

import { clone, createNote, createSong, createTransaction } from "@slopemp/song";
import type { Note, Song } from "@slopemp/song";

import { History } from "../../src/song-history";

const collaborativeHistory = (): History => {
  const history = new History();
  let id = 0;
  history.beginCollaboration(history.song, {
    editable: (): boolean => true,
    submit: (): string => String(++id),
    onError: (message: string): never => {
      throw new Error(message);
    },
  });
  return history;
};
const changeTempo = (song: Song): void => {
  song.tempo = 190;
};
const expectFrozen = (value: unknown): void => {
  if (value !== null && typeof value === "object") {
    expect(Object.isFrozen(value)).toBe(true);
    for (const child of Object.values(value)) {
      expectFrozen(child);
    }
  }
};

for (const redo of [false, true]) {
  test(`pending ${redo ? "redo" : "undo"} blocks edits and rejection restores stacks`, (): void => {
    const history = collaborativeHistory();
    history.execute(changeTempo);
    history.settle("1", true);
    if (redo) {
      history.undo();
      history.settle("2", true);
    }
    const before = history.song;
    expect(redo ? history.redo() : history.undo()).toBe(true);
    const pending = history.song;
    const replacement = clone(pending);
    replacement.tempo = 210;
    const recipe = spyOn({ run: changeTempo }, "run");
    expect(history.execute(recipe)).toBe(false);
    expect(history.preview(recipe)).toBe(false);
    expect(recipe).not.toHaveBeenCalled();
    expect(history.replace(replacement)).toBe(false);
    expect(history.commit(createTransaction(pending, replacement))).toBe(false);
    expect(history.commitPreview()).toBe(false);
    history.cancelPreview();
    expect(history.undo()).toBe(false);
    expect(history.redo()).toBe(false);
    expect(history.song).toBe(pending);
    expect(history.canUndo).toBe(false);
    expect(history.canRedo).toBe(false);
    // The multiplayer client reconciles the authoritative song before settlement.
    history.reconcile(before);
    history.settle(redo ? "3" : "2", false);
    expect(history.canUndo).toBe(!redo);
    expect(history.canRedo).toBe(redo);
    expect(redo ? history.redo() : history.undo()).toBe(true);
    history.settle(redo ? "4" : "3", true);
    expect(redo ? history.undo() : history.redo()).toBe(true);
    history.settle(redo ? "5" : "4", true);
    expect(history.song).toEqual(before);
    expect(
      history.preview((song: Song): void => {
        song.volume = 60;
      }),
    ).toBe(true);
    history.cancelPreview();
    expect(
      history.execute((song: Song): void => {
        song.volume = 50;
      }),
    ).toBe(true);
  });
}

for (const accepted of [true, false]) {
  test(`settlement notifies subscribers after ${accepted ? "acceptance" : "rejection"}`, (): void => {
    const history = collaborativeHistory();
    history.execute(changeTempo);
    history.settle("1", true);
    history.undo();
    const states: boolean[][] = [];
    history.subscribe((): void => {
      states.push([history.canUndo, history.canRedo]);
    });
    history.settle("2", accepted);
    expect(states).toEqual([[!accepted, accepted]]);
    history.settle("2", accepted);
    history.settle("unknown", false);
    expect(states).toHaveLength(1);
  });
}

test("rejecting a regular pending edit notifies after removing its history entry", (): void => {
  const history = collaborativeHistory();
  history.execute(changeTempo);
  const states: boolean[] = [];
  history.subscribe((): void => {
    states.push(history.canUndo);
  });
  history.settle("1", false);
  expect(states).toEqual([false]);
});

test("a snapshot with missing revisions resets undo and redo and keeps collaboration active", () => {
  const history = collaborativeHistory();
  history.execute(changeTempo);
  history.settle("1", true);
  history.execute((song) => {
    song.volume = 70;
  });
  history.settle("2", true);
  history.undo();
  history.settle("3", true);
  expect(history.canUndo).toBe(true);
  expect(history.canRedo).toBe(true);
  const serverSong = clone(history.song);
  serverSong.tempo = 160;
  history.reconcile(serverSong, null);
  expect(history.song).toEqual(serverSong);
  expect(history.canUndo).toBe(false);
  expect(history.canRedo).toBe(false);

  expect(history.execute(changeTempo)).toBe(true);
  expect(history.undo()).toBe(true);
  expect(history.canRedo).toBe(false);
  history.settle("5", true);
  expect(history.canRedo).toBe(true);
});

test("external songs remain detached through construction, restore and reconciliation", (): void => {
  const external = createSong();
  const history = new History(external);
  external.tempo = 190;
  expect(history.song.tempo).toBe(150);
  for (const restore of [
    (song: Song): void => {
      history.endCollaboration(song);
    },
    (song: Song): void => {
      history.reconcile(song);
    },
  ]) {
    const song = clone(history.song);
    song.tempo = 180;
    restore(song);
    song.tempo = 200;
    expect(history.song.tempo).toBe(180);
    expectFrozen(history.song);
  }
});

test("preview and apply clone the full song once and preserve frozen shared branches", (): void => {
  const history = new History();
  const before = history.song;
  const nativeClone = globalThis.structuredClone;
  const fullSongs: unknown[] = [];
  const cloning = spyOn(globalThis, "structuredClone").mockImplementation(<T>(value: T): T => {
    if (value !== null && typeof value === "object" && "channels" in value) {
      fullSongs.push(value);
    }
    return nativeClone(value);
  });
  try {
    expect(history.preview(changeTempo)).toBe(true);
    expect(fullSongs).toHaveLength(1);
    expect(history.song.channels).toBe(before.channels);
    expectFrozen(history.song);
    fullSongs.length = 0;
    expect(history.commitPreview()).toBe(true);
    expect(fullSongs).toHaveLength(1);
    expect(history.song.channels).toBe(before.channels);
    expectFrozen(history.song);
    fullSongs.length = 0;
    history.preview((song: Song): void => {
      song.volume = 60;
    });
    fullSongs.length = 0;
    history.reconcile(history.committedSong);
    expect(fullSongs).toHaveLength(2);
    expect(history.song.volume).toBe(60);
    expectFrozen(history.song);
  } finally {
    cloning.mockRestore();
  }
});

test("preview detaches values inserted by the recipe", (): void => {
  const history = new History();
  const channels = clone(history.song.channels);
  history.preview((song: Song): void => {
    song.channels = channels;
    song.tempo = 190;
  });
  expect(Object.isFrozen(channels)).toBe(false);
  channels.length = 0;
  expect(history.song.channels.length).toBeGreaterThan(0);
  expectFrozen(history.song);
});

test("targeted previews share untouched branches and commit the expected transaction", (): void => {
  const initial = createSong();
  const [channel] = initial.channels;
  if (!channel) {
    throw new Error("Missing channel");
  }
  channel.cells[0] = 1;
  channel.patterns[1] = {
    notes: [
      {
        id: "note-a",
        start: 0,
        end: 1,
        pitches: [48],
        pins: [
          { time: 0, interval: 0, volume: 3 },
          { time: 1, interval: 0, volume: 3 },
        ],
      },
      {
        id: "note-b",
        start: 2,
        end: 3,
        pitches: [50],
        pins: [
          { time: 0, interval: 0, volume: 3 },
          { time: 1, interval: 0, volume: 3 },
        ],
      },
    ],
    lanes: [],
  };
  const history = new History(initial);
  const nativeClone = globalThis.structuredClone;
  let fullSongs = 0;
  const cloning = spyOn(globalThis, "structuredClone").mockImplementation(<T>(value: T): T => {
    if (value !== null && typeof value === "object" && "channels" in value) {
      fullSongs++;
    }
    return nativeClone(value);
  });
  try {
    for (const preview of [
      (): boolean => history.previewFields({ tempo: 180 }),
      (): boolean =>
        history.previewChannel(0, (draft): void => {
          draft.name = "Changed";
        }),
      (): boolean =>
        history.previewInstrument(0, 0, (draft): void => {
          draft.name = "Changed instrument";
        }),
      (): boolean => {
        const notes = history.committedSong.channels[0]?.patterns[1]?.notes;
        if (!notes?.[0] || !notes[1]) {
          throw new Error("Missing notes");
        }
        return history.previewPatternNotes(0, 0, [notes[0], { ...notes[1], pitches: [51] }]);
      },
    ]) {
      const before = history.committedSong;
      const beforeCopy = clone(before);
      fullSongs = 0;
      expect(preview()).toBe(true);
      expect(fullSongs).toBe(0);
      expect(history.committedSong).toBe(before);
      expect(before).toEqual(beforeCopy);
      expect(history.song.channels[1]).toBe(before.channels[1]);
      expect(history.song.resources).toBe(before.resources);
      const expected = createTransaction(before, history.song);
      const result = history.song;
      expectFrozen(result);
      expect(history.commitPreview()).toBe(true);
      expect(createTransaction(before, history.song)).toEqual(expected);
      expect(history.song).toEqual(result);
      expectFrozen(history.song);
    }
  } finally {
    cloning.mockRestore();
  }
});

test("targeted previews detach inserted values and share snapshots", (): void => {
  const song = createSong();
  const [channel] = song.channels;
  if (!channel) {
    throw new Error("Missing channel");
  }
  channel.cells[0] = 1;
  channel.patterns[1] = {
    notes: [
      {
        id: "a",
        start: 0,
        end: 1,
        pitches: [48],
        pins: [
          { time: 0, interval: 0, volume: 3 },
          { time: 1, interval: 0, volume: 3 },
        ],
      },
    ],
    lanes: [],
  };
  const history = new History(song);
  const before = history.song;
  const [original] = before.channels;
  const note = original?.patterns[1]?.notes[0];
  if (!original || !note) {
    throw new Error("Missing pattern");
  }
  const pitches = [50];
  const inserted = {
    id: "b",
    start: 2,
    end: 3,
    pitches,
    pins: [
      { time: 0, interval: 0, volume: 3 },
      { time: 1, interval: 0, volume: 3 },
    ],
  };
  expect(history.previewPatternNotes(0, 0, [note, inserted])).toBe(true);
  expect(history.song.channels[0]?.patterns[1]?.notes[0]).toBe(note);
  expect(history.song.channels[0]?.instruments).toBe(original.instruments);
  expect(Object.isFrozen(inserted)).toBe(false);
  pitches[0] = 60;
  expect(history.song.channels[0]?.patterns[1]?.notes[1]?.pitches[0]).toBe(50);
  history.cancelPreview();
  const harmonics = [...(original.instruments[0]?.harmonics ?? [])];
  expect(
    history.previewInstrument(0, 0, (instrument): void => {
      instrument.harmonics = harmonics;
      instrument.name = "Changed instrument";
    }),
  ).toBe(true);
  expect(history.song.channels[0]?.patterns).toBe(original.patterns);
  expect(Object.isFrozen(harmonics)).toBe(false);
  harmonics[0] = 99;
  expect(history.song.channels[0]?.instruments[0]?.harmonics[0]).not.toBe(99);
  history.cancelPreview();
  const cells = [...original.cells];
  expect(
    history.previewChannel(0, (draft): void => {
      draft.cells = cells;
      draft.name = "Edited";
    }),
  ).toBe(true);
  expect(Object.isFrozen(cells)).toBe(false);
  cells[0] = 0;
  expect(history.song.channels[0]?.cells[0]).toBe(1);
});

test("note previews retain frozen snapshots through insertion, deletion and reordering", (): void => {
  const song = createSong();
  const [channel] = song.channels;
  if (!channel) {
    throw new Error("Missing channel");
  }
  channel.cells[0] = 1;
  channel.patterns[1] = {
    notes: [createNote(2, 3, 48), createNote(4, 5, 48)],
    lanes: [],
  };
  const history = new History(song);
  const readNotes = (): Note[] | undefined => history.song.channels[0]?.patterns[1]?.notes;
  const original = readNotes();
  const [first, second] = original ?? [];
  if (!first || !second) {
    throw new Error("Missing notes");
  }
  const inserted = createNote(0, 1, 48);

  for (const expected of [
    [inserted, first, second],
    [first, second],
    [second, first],
  ]) {
    const previous = readNotes();
    expect(history.previewPatternNotes(0, 0, expected)).toBe(true);
    const check = (): void => {
      const actual = readNotes();
      expect(actual).not.toBe(previous);
      expect(actual).toEqual(expected);
      for (const [index, note] of expected.entries()) {
        if (note !== inserted) {
          expect(actual?.[index]).toBe(note);
        }
      }
      expectFrozen(history.song);
    };
    check();
    expect(history.commitPreview()).toBe(true);
    check();
  }
});

test("channel previews reuse frozen patterns across slots", (): void => {
  const song = createSong();
  const [channel] = song.channels;
  if (!channel) {
    throw new Error("Missing channel");
  }
  const source = { notes: [createNote(2, 3, 48)], lanes: [] };
  channel.patterns[1] = source;
  channel.patterns[2] = clone(source);
  channel.patterns[3] = { ...clone(source), notes: [createNote(4, 5, 48)] };

  const history = new History(song);
  const before = history.song.channels[0]?.patterns;
  const frozen = before?.[1];
  const equivalent = before?.[2];
  if (!frozen || !equivalent) {
    throw new Error("Missing patterns");
  }
  expect(frozen).not.toBe(equivalent);
  expect(
    history.previewChannel(0, (draft): void => {
      draft.patterns[2] = frozen;
      draft.patterns[3] = frozen;
    }),
  ).toBe(true);
  const preview = history.song.channels[0]?.patterns;
  expect(preview?.[2]).toBe(equivalent);
  expect(preview?.[3]).toBe(frozen);
  expectFrozen(history.song);
});
