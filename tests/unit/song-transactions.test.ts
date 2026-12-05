import { expect, test } from "bun:test";

import {
  applyTransaction,
  clone,
  createChannel,
  createNote,
  createSong,
  createTransaction,
  decodeWire,
  encodeWire,
  invertTransaction,
  required,
  songEquals,
  transactionsConflict,
} from "@slopemp/song";
import type { EditPath, Song, Transaction } from "@slopemp/song";
import { createInstrument } from "@slopemp/song/instruments";

const change = (song: Song, recipe: (draft: Song) => void): Transaction => {
  const draft = clone(song);
  recipe(draft);
  return createTransaction(song, draft);
};

test("transactions serialize and exactly reverse a complex arrangement", () => {
  const song = createSong();
  const arrangements = change(song, (draft) => {
    draft.tempo = 165;
    const first = required(draft.channels[0]);
    first.cells[0] = 1;
    required(first.patterns[1]).notes.push(createNote(0, 3, [36, 40, 43]));
    draft.channels.reverse();
  });
  const arranged = applyTransaction(song, arrangements);
  const second = change(arranged, (draft) => {
    const channel = required(draft.channels[1]);
    channel.name = "Countermelody";
    channel.cells[1] = 2;
    required(channel.patterns[2]).notes.push(createNote(1, 4, 48));
  });
  const transactions = [arrangements, second, invertTransaction(second), second];
  let current = song;
  for (const transaction of transactions) {
    const decoded = decodeWire(encodeWire(transaction));
    expect(decoded).toEqual(transaction);
    current = applyTransaction(current, transaction);
  }
  expect(current.tempo).toBe(165);
  expect(current.channels.some(({ name }) => name === "Countermelody")).toBe(true);
  for (const transaction of transactions.toReversed()) {
    current = applyTransaction(current, invertTransaction(transaction));
  }
  expect(current).toEqual(song);
});

test("entity edits commute with channel reordering and undo preserves the remote edit", () => {
  const song = createSong();
  const original = required(song.channels[0]);
  const reorder = change(song, (draft) => {
    draft.channels.reverse();
  });
  const rename = change(song, (draft) => {
    required(draft.channels[0]).name = "New name";
  });
  expect(transactionsConflict(reorder, rename)).toBe(false);
  const first = applyTransaction(applyTransaction(song, reorder), rename);
  expect(first).toEqual(applyTransaction(applyTransaction(song, rename), reorder));
  expect(first.channels.at(-1)?.id).toBe(original.id);
  expect(applyTransaction(first, invertTransaction(reorder))).toEqual(
    applyTransaction(song, rename),
  );
});

test("channel removals conflict with dependent writes and array ordering is reversible", () => {
  const song = createSong();
  const remove = change(song, (draft) => {
    draft.channels.splice(0, 2);
    draft.channels.splice(1, 0, createChannel());
  });
  const rename = change(song, (draft) => {
    required(draft.channels[1]).name = "New name";
  });
  expect(transactionsConflict(remove, rename)).toBe(true);
  expect(applyTransaction(applyTransaction(song, remove), invertTransaction(remove))).toEqual(song);
  expect(() => applyTransaction(applyTransaction(song, rename), remove)).toThrow();
});

test("cell, pattern and meter dependencies prevent structural conflicts", () => {
  const song = createSong();
  const channelId = required(song.channels[0]).id;
  const draw = (reads: EditPath[] = []): Transaction => {
    const draft = clone(song);
    required(required(draft.channels[0]).patterns[1]).notes.push(createNote(0, 3, 48));
    return createTransaction(song, draft, reads);
  };
  const assign = change(song, (draft) => {
    required(draft.channels[0]).cells[0] = 1;
  });
  const remove = change(song, (draft) => {
    delete required(draft.channels[0]).patterns[1];
  });
  const meter = change(song, (draft) => {
    draft.beatsPerBar = 6;
  });
  expect(transactionsConflict(assign, remove)).toBe(true);
  expect(transactionsConflict(draw(), meter)).toBe(true);
  expect(transactionsConflict(draw(), assign)).toBe(false);
  expect(transactionsConflict(draw([["channels", { id: channelId }, "cells", 0]]), assign)).toBe(
    true,
  );
});

test("atomic application rolls back earlier fields after an invalid or stale write", () => {
  const song = createSong();
  const invalidTempo = change(song, (draft) => {
    draft.key = 4;
    draft.tempo = -10;
  });
  expect(() => applyTransaction(song, invalidTempo)).toThrow("Invalid tempo");
  expect(song.key).toBe(0);
  const compound = change(song, (draft) => {
    draft.key = 4;
    draft.tempo = 210;
  });
  const current = applyTransaction(
    song,
    change(song, (draft) => {
      draft.tempo = 180;
    }),
  );
  expect(() => applyTransaction(current, compound)).toThrow("changed");
  expect(current.key).toBe(0);
  expect(() =>
    applyTransaction(song, {
      songId: song.id,
      reads: [],
      changes: [{ kind: "value", path: ["password"], after: "secret" }],
    }),
  ).toThrow("Invalid song data");
});

test("numeric entity paths are rejected for reads, writes and conflict detection", () => {
  const song = createSong();
  const channel = required(song.channels[0]);
  const valid = change(song, (draft) => {
    required(draft.channels[0]).name = "Renamed";
  });
  const collections: EditPath[] = [
    ["channels"],
    ["resources"],
    ["channels", { id: channel.id }, "instruments"],
    ["channels", { id: channel.id }, "effects"],
    ["channels", { id: channel.id }, "instruments", { id: "instrument" }, "effects"],
    ["channels", { id: channel.id }, "instruments", { id: "instrument" }, "envelopes"],
    ["channels", { id: channel.id }, "instruments", { id: "instrument" }, "operators"],
    ["channels", { id: channel.id }, "patterns", "1", "notes"],
    ["channels", { id: channel.id }, "patterns", "1", "lanes"],
  ];
  for (const collection of collections) {
    const path: EditPath = [...collection, 0, "name"];
    const write: Transaction = {
      songId: song.id,
      changes: [{ kind: "value", path, before: channel.name, after: "Hijacked" }],
      reads: [],
    };
    const read: Transaction = { songId: song.id, changes: [], reads: [path] };
    expect(() => applyTransaction(song, write)).toThrow("Invalid song transaction");
    expect(() => applyTransaction(song, read)).toThrow("Invalid song transaction");
    expect(() => transactionsConflict(valid, write)).toThrow("Invalid song transaction");
    expect(() => transactionsConflict(read, valid)).toThrow("Invalid song transaction");
  }
  expect(() =>
    applyTransaction(song, {
      songId: song.id,
      changes: [{ kind: "value", path: ["channels", 0, "id"], before: channel.id, after: "new" }],
      reads: [],
    }),
  ).toThrow("Invalid song transaction");
});

test("a drum envelope's identity cannot be changed through its numeric drum index", () => {
  const song = createSong();
  const channel = required(song.channels[0]);
  const instrument = required(channel.instruments[0]);
  const { envelope } = required(instrument.drums[0]);
  expect(() =>
    applyTransaction(song, {
      songId: song.id,
      changes: [
        {
          kind: "value",
          path: [
            "channels",
            { id: channel.id },
            "instruments",
            { id: instrument.id },
            "drums",
            0,
            "envelope",
            "id",
          ],
          before: envelope.id,
          after: "new-envelope-id",
        },
      ],
      reads: [],
    }),
  ).toThrow("cannot change an entity's identity");
});

test("wire values retain supported infinity and ignore undefined optional properties", () => {
  const song = createSong();
  const draft = clone(song);
  const instrument = required(required(draft.channels[0]).instruments[0]);
  const { envelope } = required(instrument.drums[0]);
  envelope.a = -Infinity;
  envelope.b = Infinity;
  envelope.speed = Infinity;
  required(draft.channels[0]).effects.push({
    id: "wire-test",
    type: "Gain",
    enabled: true,
    parameters: { $number: "+", gain: 80 },
  });
  const transaction = createTransaction(song, draft);
  expect(decodeWire(encodeWire(transaction))).toEqual(transaction);
  expect(decodeWire(encodeWire(draft))).toEqual(draft);
  expect(songEquals({ sampleStart: undefined }, {})).toBe(true);
});

test("opening a different song is reversible through field and entity edits", () => {
  const song = createSong();
  const other = createSong();
  other.key = 4;
  const transaction = createTransaction(song, other);
  expect(transaction.changes.every(({ path }) => path.length > 0)).toBe(true);
  const result = applyTransaction(song, transaction);
  expect(result).toEqual(other);
  expect(applyTransaction(result, invertTransaction(transaction))).toEqual(song);
});

test("independent notes in the same pattern merge in chronological order", () => {
  const song = createSong();
  const insert = (start: number): Transaction =>
    change(song, (draft) => {
      required(required(draft.channels[0]).patterns[1]).notes.push(
        createNote(start, start + 1, 48),
      );
    });
  const early = insert(1);
  const late = insert(5);
  expect(transactionsConflict(early, late)).toBe(false);
  const first = applyTransaction(applyTransaction(song, late), early);
  const second = applyTransaction(applyTransaction(song, early), late);
  expect(first).toEqual(second);
  expect(required(required(first.channels[0]).patterns[1]).notes.map(({ start }) => start)).toEqual(
    [1, 5],
  );
  expect(applyTransaction(first, invertTransaction(late))).toEqual(applyTransaction(song, early));
});

test("moving a note chronologically retains a concurrently inserted note", () => {
  const song = createSong();
  const { notes } = required(required(song.channels[0]).patterns[1]);
  notes.push(createNote(1, 2, 48));
  const move = change(song, (draft) => {
    const note = required(required(required(draft.channels[0]).patterns[1]).notes[0]);
    note.start = 5;
    note.end = 6;
  });
  const insert = change(song, (draft) => {
    required(required(draft.channels[0]).patterns[1]).notes.push(createNote(3, 4, 48));
  });
  expect(transactionsConflict(move, insert)).toBe(false);
  const result = applyTransaction(applyTransaction(song, insert), move);
  expect(result).toEqual(applyTransaction(applyTransaction(song, move), insert));
  expect(
    required(required(result.channels[0]).patterns[1]).notes.map(({ start }) => start),
  ).toEqual([3, 5]);
  expect(applyTransaction(result, invertTransaction(move))).toEqual(applyTransaction(song, insert));
});

test("independent bars cannot accidentally allocate the same pattern slot", () => {
  const song = createSong();
  const allocate = (bar: number, slot: number, start: number): Transaction =>
    change(song, (draft) => {
      const channel = required(draft.channels[0]);
      channel.cells[bar] = slot;
      required(channel.patterns[slot]).notes.push(createNote(start, start + 1, 48));
    });
  const first = allocate(0, 1, 1);
  const competing = allocate(1, 1, 5);
  const separate = allocate(1, 2, 5);
  expect(transactionsConflict(first, competing)).toBe(true);
  expect(transactionsConflict(first, separate)).toBe(false);
  expect(applyTransaction(applyTransaction(song, first), separate)).toEqual(
    applyTransaction(applyTransaction(song, separate), first),
  );
});

test("loop bounds and whole-channel replacements conflict with song geometry", () => {
  const song = createSong();
  const transaction = (path: EditPath, before: unknown, after: unknown): Transaction => ({
    songId: song.id,
    reads: [],
    changes: [{ kind: "value", path, before, after }],
  });
  expect(
    transactionsConflict(transaction(["loopStart"], 0, 2), transaction(["loopEnd"], 4, 1)),
  ).toBe(true);
  const channel = required(song.channels[0]);
  for (const field of ["barCount", "patternCount", "beatsPerBar"]) {
    expect(
      transactionsConflict(
        transaction(["channels", { id: channel.id }], channel, { ...channel, name: "Replaced" }),
        transaction([field], 4, 8),
      ),
    ).toBe(true);
  }
});

test("note inserts, moves and expanding edges conflict only over occupied intervals", () => {
  const song = createSong();
  const path: EditPath = [
    "channels",
    { id: required(song.channels[0]).id },
    "patterns",
    "1",
    "notes",
  ];
  const insert = (start: number, end: number): Transaction => ({
    songId: song.id,
    reads: [],
    changes: [
      {
        kind: "value",
        path: [...path, { id: "insert" }],
        after: { ...createNote(start, end, 48), id: "insert" },
      },
    ],
  });
  const timing = (fields: Array<[string, number, number]>): Transaction => ({
    songId: song.id,
    reads: [],
    changes: fields.map(([field, before, after]) => ({
      kind: "value",
      path: [...path, { id: "moving" }, field],
      before,
      after,
    })),
  });
  const intervals: Array<[number, number, boolean]> = [
    [1, 2, false],
    [2, 3, false],
    [5, 6, true],
    [3, 4, false],
  ];
  for (const [start, end, expected] of intervals) {
    expect(
      transactionsConflict(
        timing([
          ["start", 1, 5],
          ["end", 2, 6],
        ]),
        insert(required(start), required(end)),
      ),
    ).toBe(expected);
  }
  expect(
    transactionsConflict(insert(1, 3), {
      ...insert(2, 4),
      changes: [{ kind: "value", path: [...path, { id: "other" }], after: createNote(2, 4, 48) }],
    }),
  ).toBe(true);
  expect(transactionsConflict(timing([["end", 2, 4]]), insert(3, 5))).toBe(true);
  expect(transactionsConflict(timing([["start", 5, 3]]), insert(2, 4))).toBe(true);
  expect(transactionsConflict(timing([["end", 2, 4]]), insert(4, 5))).toBe(false);
});

test("removed entities conflict with newly written references", () => {
  const transaction = (path: EditPath, before: unknown, after: unknown): Transaction => ({
    songId: "references",
    reads: [],
    changes: [{ kind: "value", path, before, after }],
  });
  const channel: EditPath = ["channels", { id: "track" }];
  const instrument: EditPath = [...channel, "instruments", { id: "synth" }];
  const cases: Array<[EditPath, unknown, EditPath, unknown]> = [
    [
      channel,
      { id: "track", instruments: [{ id: "synth" }] },
      ["channels", { id: "automation" }, "target"],
      { channelId: "track" },
    ],
    [
      channel,
      { id: "track", instruments: [{ id: "synth" }] },
      ["channels", { id: "automation" }, "target"],
      { instrumentId: "synth" },
    ],
    [
      instrument,
      { id: "synth" },
      ["channels", { id: "automation" }, "target", "instrumentId"],
      "synth",
    ],
    [["resources", { id: "sample" }], { id: "sample" }, [...instrument, "resourceId"], "sample"],
    [
      [...instrument, "effects", { id: "gain" }],
      { id: "gain" },
      [...instrument, "envelopes", { id: "env" }],
      { target: "effect:gain:gain" },
    ],
    [
      [...channel, "effects", { id: "gain" }],
      { id: "gain" },
      ["channels", { id: "automation" }, "patterns", "1", "lanes", { id: "lane" }],
      { effectId: "gain" },
    ],
    [[...instrument, "operators", { id: "op" }], { id: "op" }, [...instrument, "connections"], []],
    [[...instrument, "operators", { id: "op" }], { id: "op" }, [...instrument, "feedback"], []],
    [
      [...instrument, "operators", { id: "op" }],
      { id: "op" },
      [...instrument, "envelopes", { id: "env" }],
      { target: "operator:op:volume" },
    ],
  ];
  for (const [path, before, referencePath, after] of cases) {
    const removal = transaction(path, before, undefined);
    const write = transaction(referencePath, undefined, after);
    expect(transactionsConflict(removal, write)).toBe(true);
    expect(transactionsConflict(write, removal)).toBe(true);
  }
});

test("replacing an instrument with new drum envelopes applies and reverses cleanly", () => {
  const song = createSong();
  const replacement = createInstrument("FM (n-op)");
  const transaction = change(song, (draft) => {
    const target = required(required(draft.channels[0]).instruments[0]);
    replacement.id = target.id;
    Object.assign(target, replacement);
  });
  const applied = applyTransaction(song, transaction);
  expect(required(required(applied.channels[0]).instruments[0]).type).toBe("FM (n-op)");
  expect(applyTransaction(applied, invertTransaction(transaction))).toEqual(song);
});
