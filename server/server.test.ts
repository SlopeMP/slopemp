import { expect, test } from "bun:test";
import { request } from "node:http";

import {
  applyTransaction,
  clone,
  createNote,
  createSong,
  createTransaction,
  decodeWire,
  encodeWire,
  invertTransaction,
  required,
} from "@slopemp/song";
import type { Song, Transaction } from "@slopemp/song";
import { songDigest } from "@slopemp/song/digest";
import { decodeClientPacket, decodeServerPacket } from "@slopemp/song/protocol";
import { multiplayerFixture } from "@slopemp/song/test-fixtures";

import { createMultiplayerServer } from "./server";
import { connect, join, submit } from "./test-peer";
import type { Packet, Peer } from "./test-peer";

const edit = (song: Song, recipe: (draft: Song) => void): Transaction => {
  const draft = clone(song);
  recipe(draft);
  return createTransaction(song, draft);
};

const readSong = async (
  peer: Peer,
  revision: number,
  pending: string[] = [],
): Promise<Packet<"snapshot">> => {
  peer.send({ type: "sync", revision, pending });
  return await peer.next("snapshot");
};

test("checks browser origins before upgrading and allows configured and local origins", async () => {
  using server = createMultiplayerServer({ port: 0, allowedOrigins: ["https://app.example.com"] });
  for (const origin of ["https://evil.example", "null", "http://localhost.evil.example"]) {
    const response = await fetch(server.url, { headers: { Origin: origin } });
    expect(response.status).toBe(403);
  }
  for (const origin of [
    "http://localhost:4173",
    "https://127.0.0.1:4173",
    "https://app.example.com",
  ]) {
    await new Promise<void>((resolve, reject) => {
      const upgrade = request(server.url, {
        headers: {
          Origin: origin,
          Connection: "Upgrade",
          Upgrade: "websocket",
          "Sec-WebSocket-Version": "13",
          "Sec-WebSocket-Key": "dGhlIHNhbXBsZSBub25jZQ==",
        },
      });
      upgrade.on("upgrade", (_response, socket) => {
        socket.destroy();
        resolve();
      });
      upgrade.on("response", (response) => {
        reject(new Error(`Unexpected status ${response.statusCode}`));
      });
      upgrade.on("error", reject);
      upgrade.end();
    });
  }
  const peer = await join(server.url);
  peer.peer.close();
});

test("throttles repeated incorrect passwords, including on already open sockets", async () => {
  using server = createMultiplayerServer({ port: 0, password: "secret" });
  const pending = await connect(server.url);
  for (let attempt = 0; attempt < 5; attempt++) {
    const peer = await connect(server.url);
    peer.send({ type: "hello", password: "wrong" });
    expect((await peer.next("error")).reason).toBe("Incorrect server password.");
    await peer.closed;
  }
  expect((await fetch(server.url)).status).toBe(429);
  pending.send({ type: "hello", password: "secret" });
  expect((await pending.next("error")).reason).toBe(
    "Too many authentication attempts. Try again later.",
  );
  expect((await pending.closed).code).toBe(1008);
});

test("authenticates before exposing song data and broadcasts editor colors and selections", async () => {
  using server = createMultiplayerServer({ port: 0, password: "private room" });
  const stranger = await connect(server.url);
  stranger.send({ type: "sync", revision: 0, pending: [] });
  expect((await stranger.next("error")).reason).toBe("Authenticate before joining.");
  expect((await stranger.closed).code).toBe(1008);
  expect(stranger.packets).toEqual([]);

  const incorrect = await connect(server.url);
  incorrect.send({ type: "hello", password: "wrong" });
  expect((await incorrect.next("error")).reason).toBe("Incorrect server password.");
  expect((await incorrect.closed).code).toBe(1008);
  expect(incorrect.packets).toEqual([]);

  const first = await join(server.url, "private room");
  const second = await join(server.url, "private room");
  const room = second.welcome;
  expect(room.song).toEqual(first.welcome.song);
  expect(room.revision).toBe(0);
  expect(new Set(room.editors.map((entry) => entry.color)).size).toBe(2);
  expect(room.editors.map((entry) => entry.id)).toEqual([first.welcome.editorId, room.editorId]);
  const channelId = required(room.song.channels[0]).id;
  first.peer.send({ type: "select", selection: { channelId, bar: 1, pattern: 99 } });
  const hasSelection = (packet: Packet<"presence">): boolean =>
    packet.editors.some((entry) => entry.selection?.bar === 1);
  const selected = await first.peer.next("presence", hasSelection);
  expect(await second.peer.next("presence", hasSelection)).toEqual(selected);
  expect(selected.editors[0]?.selection).toEqual({ channelId, bar: 1, pattern: 0 });

  submit(
    second.peer,
    "assign-pattern",
    0,
    edit(room.song, (song) => {
      required(song.channels[0]).cells[1] = 3;
    }),
  );
  expect((await first.peer.next("accepted")).revision).toBe(1);
  const updated = await second.peer.next("presence", (packet) =>
    packet.editors.some((entry) => entry.selection?.pattern === 3),
  );
  expect(updated.editors[0]?.selection).toEqual({ channelId, bar: 1, pattern: 3 });
  first.peer.send({ type: "select", selection: { channelId, bar: room.song.barCount } });
  expect(
    (
      await second.peer.next("presence", (packet) =>
        packet.editors.every((entry) => entry.selection === null),
      )
    ).editors[0]?.selection,
  ).toBeNull();
});

test("orders concurrent independent edits and reverses only the author's edit", async () => {
  using server = createMultiplayerServer({ port: 0 });
  const first = await join(server.url);
  const second = await join(server.url);
  const base = first.welcome.song;
  const left = edit(base, (song) => {
    required(song.channels[0]).name = "Lead";
  });
  const right = edit(base, (song) => {
    required(song.channels[0]).enabled = false;
  });
  submit(first.peer, "rename", 0, left);
  submit(second.peer, "mute", 0, right);
  const ordered = [await first.peer.next("accepted"), await first.peer.next("accepted")];
  expect(ordered.map((packet) => packet.revision)).toEqual([1, 2]);
  for (const packet of ordered) {
    expect(await second.peer.next("accepted")).toEqual(packet);
  }
  const combined = applyTransaction(applyTransaction(base, left), right);
  expect(ordered[1]?.checksum).toBe(songDigest(combined));
  expect((await readSong(second.peer, 2)).song).toEqual(combined);

  submit(first.peer, "undo-rename", 2, invertTransaction(left));
  const reversed = await first.peer.next("accepted");
  expect(reversed.revision).toBe(3);
  expect(await second.peer.next("accepted")).toEqual(reversed);
  expect((await readSong(first.peer, 3)).song).toEqual(applyTransaction(base, right));
  submit(first.peer, "redo-rename", 3, left);
  expect((await second.peer.next("accepted")).revision).toBe(4);
  expect((await readSong(first.peer, 4)).song).toEqual(combined);

  const subsequentRename = edit(combined, (song) => {
    required(song.channels[0]).name = "Lead synth";
  });
  submit(second.peer, "rename-again", 4, subsequentRename);
  expect((await second.peer.next("accepted")).revision).toBe(5);
  submit(first.peer, "conflicting-undo", 5, invertTransaction(left));
  expect((await first.peer.next("rejected")).id).toBe("conflicting-undo");
  expect((await readSong(first.peer, 4)).song).toEqual(
    applyTransaction(combined, subsequentRename),
  );
});

test("rejects conflicting structural edits and invalid multi-edit transactions atomically", async () => {
  const song = createSong();
  using server = createMultiplayerServer({ port: 0, song });
  const first = await join(server.url);
  const second = await join(server.url);
  const meter = edit(song, (draft) => {
    draft.beatsPerBar = 12;
  });
  const note = edit(song, (draft) => {
    required(required(draft.channels[0]).patterns[1]).notes.push(createNote(0, 1, 40));
  });
  submit(first.peer, "meter", 0, meter);
  expect((await second.peer.next("accepted")).revision).toBe(1);
  submit(second.peer, "stale-note", 0, note);
  expect((await second.peer.next("rejected")).id).toBe("stale-note");

  const afterMeter = applyTransaction(song, meter);
  const invalid = edit(afterMeter, (draft) => {
    draft.key = 4;
    draft.tempo = 0;
  });
  submit(second.peer, "invalid-batch", 1, invalid);
  expect((await second.peer.next("rejected")).id).toBe("invalid-batch");
  const repair = await readSong(second.peer, 0, ["invalid-batch", "stale-note"]);
  expect(repair.revision).toBe(1);
  expect(repair.changes.map((packet) => packet.id)).toEqual(["meter"]);
  expect(repair.receipts).toEqual([]);
  expect(repair.song).toEqual(afterMeter);
});

test("rejects stale read dependencies even when a field has returned to its earlier value", async () => {
  using server = createMultiplayerServer({ port: 0 });
  const first = await join(server.url);
  const second = await join(server.url);
  const base = first.welcome.song;
  const draft = clone(base);
  draft.volume = 75;
  const stale = createTransaction(base, draft, [["key"]]);
  const transpose = edit(base, (song) => {
    song.key = 4;
  });
  submit(first.peer, "new-key", 0, transpose);
  expect((await first.peer.next("accepted")).revision).toBe(1);
  submit(first.peer, "restore-key", 1, invertTransaction(transpose));
  expect((await first.peer.next("accepted")).revision).toBe(2);

  submit(second.peer, "uses-key", 0, stale);
  expect(await second.peer.next("rejected")).toMatchObject({
    id: "uses-key",
    reason: "This edit conflicts with a more recent song revision.",
  });
  const snapshot = await readSong(second.peer, 0);
  expect(snapshot.revision).toBe(2);
  expect(snapshot.song).toEqual(base);
});

test("resumes with authoritative data and edit receipts after a dropped connection", async () => {
  using server = createMultiplayerServer({ port: 0 });
  const first = await join(server.url);
  const second = await join(server.url);
  const base = first.welcome.song;
  const left = edit(base, (song) => {
    song.key = 4;
  });
  submit(first.peer, "unacknowledged", 0, left);
  const receipt = await second.peer.next("accepted");
  first.peer.close();
  await first.peer.closed;
  const right = edit(base, (song) => {
    song.tempo = 157;
  });
  submit(second.peer, "while-away", 0, right);
  expect((await second.peer.next("accepted")).revision).toBe(2);
  const reconnected = await connect(server.url);
  reconnected.send({
    type: "hello",
    password: "",
    session: first.welcome.session,
    revision: 0,
    pending: ["unacknowledged", "never-delivered"],
  });
  const welcome = await reconnected.next("welcome");
  expect(welcome.resumed).toBe(true);
  expect(welcome.editorId).toBe(first.welcome.editorId);
  expect(welcome.editors.find((entry) => entry.id === welcome.editorId)?.color).toBe(
    first.welcome.editors[0]?.color,
  );
  expect(welcome.receipts).toEqual(welcome.changes.slice(0, 1));
  expect(welcome.receipts[0]?.checksum).toBe(receipt.checksum);
  expect(welcome.changes.map((packet) => packet.id)).toEqual(["unacknowledged", "while-away"]);
  expect(welcome.song).toEqual(applyTransaction(applyTransaction(base, left), right));
  submit(reconnected, "unacknowledged", 0, left);
  expect(await reconnected.next("accepted")).toEqual(receipt);
  expect((await readSong(reconnected, 2)).revision).toBe(2);
});

test("enforces track and custom-editor locks while unrelated edits stay live", async () => {
  using server = createMultiplayerServer({ port: 0 });
  const first = await join(server.url);
  const second = await join(server.url);
  const base = first.welcome.song;
  const track = required(base.channels[0]);
  const trackScope = { channelId: track.id };
  const instrumentScope = {
    channelId: track.id,
    editor: `instrument:${required(track.instruments[0]).id}`,
  };
  first.peer.send({ type: "lock", requestId: "record", scope: trackScope, acquire: true });
  expect(await first.peer.next("lock-result")).toMatchObject({
    requestId: "record",
    granted: true,
  });
  expect((await second.peer.next("presence", (packet) => packet.locks.length === 1)).locks).toEqual(
    [{ scope: trackScope, editorId: first.welcome.editorId }],
  );
  second.peer.send({ type: "lock", requestId: "custom", scope: instrumentScope, acquire: true });
  expect((await second.peer.next("lock-result")).granted).toBe(false);

  const instrumentEdit = edit(base, (draft) => {
    const instrument = required(required(draft.channels[0]).instruments[0]);
    instrument.volume = 0.14;
  });
  submit(second.peer, "locked-slider", 0, instrumentEdit);
  expect((await second.peer.next("rejected")).id).toBe("locked-slider");
  submit(
    second.peer,
    "locked-tempo",
    0,
    edit(base, (draft) => {
      draft.tempo = 162;
    }),
  );
  expect((await second.peer.next("rejected")).id).toBe("locked-tempo");
  const elsewhere = edit(base, (draft) => {
    required(draft.channels[1]).enabled = false;
  });
  submit(second.peer, "unrelated", 0, elsewhere);
  expect((await second.peer.next("accepted")).revision).toBe(1);

  first.peer.send({ type: "lock", requestId: "stop", scope: trackScope, acquire: false });
  expect((await first.peer.next("lock-result")).granted).toBe(true);
  first.peer.send({
    type: "lock",
    requestId: "edit-custom",
    scope: instrumentScope,
    acquire: true,
  });
  expect((await first.peer.next("lock-result")).granted).toBe(true);
  submit(second.peer, "locked-custom", 1, instrumentEdit);
  expect((await second.peer.next("rejected")).id).toBe("locked-custom");
  second.peer.send({
    type: "submit",
    id: "missing-editor-lock",
    baseRevision: 1,
    transaction: instrumentEdit,
    lock: instrumentScope,
  });
  expect((await second.peer.next("rejected")).reason).toBe("The editor lock is no longer held.");
  first.peer.send({
    type: "submit",
    id: "owned-editor-lock",
    baseRevision: 1,
    transaction: instrumentEdit,
    lock: instrumentScope,
  });
  expect((await second.peer.next("accepted")).revision).toBe(2);

  const arrangement = edit(base, (draft) => {
    required(draft.channels[0]).cells[0] = 1;
  });
  submit(second.peer, "same-track-arrangement", 2, arrangement);
  expect((await second.peer.next("accepted")).revision).toBe(3);
  first.peer.close();
  await second.peer.next(
    "presence",
    (packet) => packet.editors.length === 1 && packet.locks.length === 0,
  );
  submit(second.peer, "unlocked-custom", 3, invertTransaction(instrumentEdit));
  expect((await second.peer.next("accepted")).revision).toBe(4);
});

test("runs the shared complex transaction fixture over a real WebSocket", async () => {
  const initial = createSong();
  using server = createMultiplayerServer({ port: 0, song: initial });
  const first = await join(server.url);
  const second = await join(server.url);
  let offline = initial;
  let left = first.welcome.song;
  let right = second.welcome.song;
  let revision = 0;
  for (const transaction of multiplayerFixture(initial)) {
    offline = applyTransaction(offline, transaction);
    submit(
      revision % 2 === 0 ? first.peer : second.peer,
      `fixture-${revision}`,
      revision,
      transaction,
    );
    const accepted = await first.peer.next("accepted");
    const other = await second.peer.next("accepted");
    revision++;
    expect(accepted.revision).toBe(revision);
    expect(other).toEqual(accepted);
    expect(accepted.checksum).toBe(songDigest(offline));
    left = applyTransaction(left, accepted.transaction);
    right = applyTransaction(right, other.transaction);
    expect(left).toEqual(offline);
    expect(right).toEqual(offline);
    expect((await readSong(first.peer, revision)).song).toEqual(offline);
  }
});

test("bounds history and receipts while keeping revisions and stale edits safe", async () => {
  using server = createMultiplayerServer({ port: 0 });
  const first = await join(server.url);
  let { song } = first.welcome;
  for (let revision = 0; revision < 260; revision++) {
    const transaction = edit(song, (draft) => {
      draft.key = revision % 2 === 0 ? 1 : 0;
    });
    submit(first.peer, `edit-${revision}`, revision, transaction);
    expect((await first.peer.next("accepted")).revision).toBe(revision + 1);
    song = applyTransaction(song, transaction);
  }
  const old = await readSong(first.peer, 0, ["edit-0", "edit-259"]);
  expect(old.revision).toBe(260);
  expect(old.song).toEqual(song);
  expect(old.changes).toEqual([]);
  expect(old.receipts.map((receipt) => receipt.id)).toEqual(["edit-259"]);
  const recent = await readSong(first.peer, 258);
  expect(recent.changes.map((change) => change.revision)).toEqual([259, 260]);
  submit(
    first.peer,
    "stale",
    0,
    edit(song, (draft) => {
      draft.tempo = 150;
    }),
  );
  expect((await first.peer.next("rejected")).reason).toBe(
    "The edit is too old to verify against recent song revisions.",
  );
});

test("evicts the oldest disconnected sessions without evicting active sessions", async () => {
  using server = createMultiplayerServer({ port: 0 });
  const active = await join(server.url);
  const first = await join(server.url);
  first.peer.close();
  await first.peer.closed;
  for (let index = 0; index < 128; index++) {
    const next = await join(server.url);
    next.peer.close();
    await next.peer.closed;
  }
  const reconnect = await connect(server.url);
  reconnect.send({ type: "hello", password: "", session: first.welcome.session });
  expect((await reconnect.next("welcome")).resumed).toBe(false);
  const replace = await connect(server.url);
  replace.send({ type: "hello", password: "", session: active.welcome.session });
  expect((await replace.next("welcome")).resumed).toBe(true);
});

test("rejects edits that would exceed the save size limit", async () => {
  const song = createSong();
  const initialNameLength = 16 * 1024 * 1024 - 20_000;
  required(song.channels[0]).name = "x".repeat(initialNameLength);
  using server = createMultiplayerServer({ port: 0, song });
  const peer = await join(server.url);
  const transaction = edit(song, (draft) => {
    required(draft.channels[1]).name = "y".repeat(30_000);
  });
  submit(peer.peer, "too-large", 0, transaction);
  expect((await peer.peer.next("rejected")).reason).toBe(
    "This edit would exceed the song save limit.",
  );
  expect(server.getSong()).toEqual(song);
}, 30_000);

test("rejects oversized authentication frames before joining", async () => {
  using server = createMultiplayerServer({ port: 0 });
  const peer = await connect(server.url);
  peer.send({ type: "hello", password: "é".repeat(33_000) });
  expect((await peer.next("error")).reason).toBe("Invalid authentication frame.");
  expect((await peer.closed).code).toBe(1008);
  expect(peer.packets).toEqual([]);
});

test("wire decoding enforces reserved and safe keys while preserving escaped keys", () => {
  for (const message of [
    '{"$unknown":1}',
    '{"$foo":1,"$$foo":2}',
    '{"__proto__":{}}',
    '{"constructor":1}',
    '{"prototype":1}',
    '{"nested":{"constructor":1}}',
  ]) {
    expect(() => decodeWire(message)).toThrow();
  }
  const value = { $number: "+", $$foo: 2, gain: 80, bounds: [Infinity, -Infinity] };
  expect(decodeWire(encodeWire(value))).toEqual(value);
});

test("protocol decoding rejects unknown fields and excessive collections and strings", () => {
  const transaction = { songId: "song", changes: [], reads: [] };
  const submission = { type: "submit", id: "edit", baseRevision: 0, transaction };
  const excessive = Array.from({ length: 65_537 }, () => "edit");
  for (const value of [
    null,
    [],
    "hello",
    { type: "hello", password: "", unknown: true },
    { type: "hello", password: "x".repeat(4097) },
    { type: "hello", password: "", pending: excessive },
    { type: "sync", revision: 0, pending: excessive },
    { ...submission, transaction: { ...transaction, changes: excessive } },
    { ...submission, transaction: { ...transaction, reads: excessive } },
    { ...submission, transaction: { ...transaction, unknown: true } },
    { type: "select", selection: { channelId: "channel", bar: 0, unknown: true } },
    {
      type: "lock",
      requestId: "request",
      acquire: true,
      scope: { channelId: "channel", unknown: true },
    },
  ]) {
    expect(() => decodeClientPacket(encodeWire(value))).toThrow();
  }
  for (const value of [
    null,
    [],
    "error",
    { type: "error", reason: "error", unknown: true },
    { type: "error", reason: "x".repeat(4097) },
    { type: "presence", editors: excessive, locks: [] },
    {
      type: "presence",
      editors: [{ id: "editor", color: "red", selection: null, unknown: true }],
      locks: [],
    },
    {
      type: "presence",
      editors: [],
      locks: [{ scope: { channelId: "channel" }, editorId: "editor", unknown: true }],
    },
    { type: "snapshot", revision: 0, song: {}, receipts: excessive, changes: [] },
    { type: "snapshot", revision: 0, song: {}, receipts: [], changes: excessive },
  ]) {
    expect(() => decodeServerPacket(encodeWire(value))).toThrow();
  }
});

test("recording and instrument locks protect referenced resources and recording pitch context", async () => {
  const song = createSong();
  song.resources.push(
    {
      id: "locked-sample",
      url: "https://example.com/locked.wav",
      rootKey: 48,
      loopStart: 0,
      loopEnd: 1,
    },
    {
      id: "free-sample",
      url: "https://example.com/free.wav",
      rootKey: 48,
      loopStart: 0,
      loopEnd: 1,
    },
  );
  const track = required(song.channels[0]);
  required(track.instruments[0]).resourceId = "locked-sample";
  using server = createMultiplayerServer({ port: 0, song });
  const first = await join(server.url);
  const second = await join(server.url);
  let revision = 0;
  for (const editor of [undefined, `instrument:${required(track.instruments[0]).id}`]) {
    const scope = { channelId: track.id, ...(editor === undefined ? undefined : { editor }) };
    first.peer.send({ type: "lock", requestId: "acquire", scope, acquire: true });
    expect((await first.peer.next("lock-result")).granted).toBe(true);
    const recipes: Array<(draft: Song) => void> = [
      (draft): void => {
        required(draft.resources.find((resource) => resource.id === "locked-sample")).rootKey = 50;
      },
      (draft): void => {
        draft.resources = draft.resources.filter((resource) => resource.id !== "locked-sample");
      },
    ];
    if (editor === undefined) {
      recipes.push(
        (draft) => {
          draft.key = 2;
        },
        (draft) => {
          draft.scale = "Custom";
        },
        (draft) => {
          draft.customScale = [0, 1, 7];
        },
      );
    }
    for (const recipe of recipes) {
      submit(second.peer, "protected", revision, edit(server.getSong(), recipe));
      expect((await second.peer.next("rejected")).id).toBe("protected");
    }
    submit(
      second.peer,
      `free-resource-${revision}`,
      revision,
      edit(server.getSong(), (draft) => {
        const resource = required(draft.resources.find((entry) => entry.id === "free-sample"));
        resource.rootKey = (resource.rootKey ?? 48) + 1;
      }),
    );
    revision++;
    expect((await second.peer.next("accepted")).revision).toBe(revision);
    if (editor !== undefined) {
      submit(
        second.peer,
        "free-cell",
        revision,
        edit(server.getSong(), (draft) => {
          required(draft.channels[0]).cells[0] = 1;
        }),
      );
      revision++;
      expect((await second.peer.next("accepted")).revision).toBe(revision);
    }
    first.peer.send({ type: "lock", requestId: "release", scope, acquire: false });
    expect((await first.peer.next("lock-result")).granted).toBe(true);
  }
  first.peer.close();
  second.peer.close();
});

test("each editor can hold at most eight locks and release capacity", async () => {
  const song = createSong();
  const track = required(song.channels[0]);
  for (let index = 0; index < 9; index++) {
    track.instruments.push({
      ...clone(required(track.instruments[0])),
      id: `lock-instrument-${index}`,
    });
  }
  using server = createMultiplayerServer({ port: 0, song });
  const { peer } = await join(server.url);
  const scope = (index: number): { channelId: string; editor: string } => ({
    channelId: track.id,
    editor: `instrument:lock-instrument-${index}`,
  });
  for (let index = 0; index < 9; index++) {
    peer.send({ type: "lock", requestId: String(index), scope: scope(index), acquire: true });
    expect((await peer.next("lock-result")).granted).toBe(index < 8);
  }
  peer.send({ type: "lock", requestId: "renew", scope: scope(0), acquire: true });
  expect((await peer.next("lock-result")).granted).toBe(true);
  peer.send({ type: "lock", requestId: "release", scope: scope(0), acquire: false });
  expect((await peer.next("lock-result")).granted).toBe(true);
  peer.send({ type: "lock", requestId: "retry", scope: scope(8), acquire: true });
  expect((await peer.next("lock-result")).granted).toBe(true);
  peer.close();
});
