import { decodeWire } from "./index";
import type { Song, Transaction } from "./index";
import { isRecord } from "./shape";

export type EditorSelection = { channelId: string; bar: number; pattern?: number };
export type EditorLockScope = { channelId: string; editor?: string };
export type EditorLock = { scope: EditorLockScope; editorId: string };
export type EditorPresence = { id: string; color: string; selection: EditorSelection | null };

export const editorLockConflicts = (left: EditorLockScope, right: EditorLockScope): boolean =>
  left.channelId === right.channelId &&
  (left.editor === undefined || right.editor === undefined || left.editor === right.editor);

export type ClientPacket =
  | {
      type: "submit";
      id: string;
      baseRevision: number;
      transaction: Transaction;
      lock?: EditorLockScope;
    }
  | { type: "hello"; password: string; session?: string; revision?: number; pending?: string[] }
  | { type: "lock"; requestId: string; scope: EditorLockScope; acquire: boolean }
  | { type: "select"; selection: EditorSelection | null }
  | { type: "sync"; revision: number; pending: string[] };

export type AcceptedTransaction = {
  id: string;
  editorId: string;
  revision: number;
  transaction: Transaction;
  checksum: string;
};

type SongSnapshot = {
  revision: number;
  song: Song;
  receipts: AcceptedTransaction[];
  changes: AcceptedTransaction[];
};

type RoomPresence = { editors: EditorPresence[]; locks: EditorLock[] };
type WelcomePacket = RoomPresence &
  SongSnapshot & {
    type: "welcome";
    session: string;
    editorId: string;
    resumed: boolean;
  };

export type ServerPacket =
  | WelcomePacket
  | { type: "error"; reason: string }
  | { type: "lock-result"; requestId: string; granted: boolean }
  | { type: "rejected"; id: string; reason: string }
  | (AcceptedTransaction & { type: "accepted" })
  | (RoomPresence & { type: "presence" })
  | (SongSnapshot & { type: "snapshot" });

const object = isRecord;

const exact = (value: Record<string, unknown>, keys: string[]): boolean =>
  Object.keys(value).every((key) => keys.includes(key));

const text = (value: unknown, limit: number): value is string =>
  typeof value === "string" && value.length <= limit;

// Bound collection work independently of the transport byte ceiling.
const maxEntries = 65_536;

const identity = (value: unknown): value is string =>
  typeof value === "string" && value.length > 0 && value.length <= 256;

const index = (value: unknown): value is number =>
  typeof value === "number" && Number.isSafeInteger(value) && value >= 0;

const optional = <T>(value: unknown, predicate: (entry: unknown) => entry is T): boolean =>
  value === undefined || predicate(value);

const boundedArray = (value: unknown): value is unknown[] =>
  Array.isArray(value) && value.length <= maxEntries;

const array = <T>(value: unknown, predicate: (entry: unknown) => entry is T): value is T[] =>
  boundedArray(value) && value.every(predicate);

const selection = (value: unknown): value is EditorSelection | null =>
  value === null ||
  (object(value) &&
    exact(value, ["channelId", "bar", "pattern"]) &&
    identity(value["channelId"]) &&
    index(value["bar"]) &&
    optional(value["pattern"], index));

const scope = (value: unknown): value is EditorLockScope =>
  object(value) &&
  exact(value, ["channelId", "editor"]) &&
  identity(value["channelId"]) &&
  optional(value["editor"], identity);

// The transaction engine validates edit paths and values against the song when applying a packet.
const transaction = (value: unknown): value is Transaction =>
  object(value) &&
  exact(value, ["songId", "changes", "reads"]) &&
  identity(value["songId"]) &&
  boundedArray(value["changes"]) &&
  boundedArray(value["reads"]);

const isClientPacket = (value: unknown): value is ClientPacket => {
  if (!object(value)) {
    return false;
  }
  switch (value["type"]) {
    case "hello": {
      return (
        exact(value, ["type", "password", "session", "revision", "pending"]) &&
        text(value["password"], 4096) &&
        optional(value["session"], identity) &&
        optional(value["revision"], index) &&
        (value["pending"] === undefined || array(value["pending"], identity))
      );
    }
    case "submit": {
      return (
        exact(value, ["type", "id", "baseRevision", "transaction", "lock"]) &&
        identity(value["id"]) &&
        index(value["baseRevision"]) &&
        transaction(value["transaction"]) &&
        optional(value["lock"], scope)
      );
    }
    case "sync": {
      return (
        exact(value, ["type", "revision", "pending"]) &&
        index(value["revision"]) &&
        array(value["pending"], identity)
      );
    }
    case "select": {
      return exact(value, ["type", "selection"]) && selection(value["selection"]);
    }
    case "lock": {
      return (
        exact(value, ["type", "requestId", "scope", "acquire"]) &&
        identity(value["requestId"]) &&
        scope(value["scope"]) &&
        typeof value["acquire"] === "boolean"
      );
    }
    default: {
      return false;
    }
  }
};

const accepted = (value: unknown, envelope = false): value is AcceptedTransaction =>
  object(value) &&
  exact(value, [
    ...(envelope ? ["type"] : []),
    "id",
    "editorId",
    "revision",
    "transaction",
    "checksum",
  ]) &&
  identity(value["id"]) &&
  identity(value["editorId"]) &&
  index(value["revision"]) &&
  transaction(value["transaction"]) &&
  identity(value["checksum"]);

const editor = (value: unknown): value is EditorPresence =>
  object(value) &&
  identity(value["id"]) &&
  exact(value, ["id", "color", "selection"]) &&
  text(value["color"], 256) &&
  selection(value["selection"]);

const lock = (value: unknown): value is EditorLock =>
  object(value) &&
  exact(value, ["scope", "editorId"]) &&
  scope(value["scope"]) &&
  identity(value["editorId"]);

const snapshot = (value: Record<string, unknown>): boolean =>
  index(value["revision"]) &&
  object(value["song"]) &&
  array(value["receipts"], (entry): entry is AcceptedTransaction => accepted(entry)) &&
  array(value["changes"], (entry): entry is AcceptedTransaction => accepted(entry));

const presence = (value: Record<string, unknown>): boolean =>
  array(value["editors"], editor) && array(value["locks"], lock);

const isServerPacket = (value: unknown): value is ServerPacket => {
  if (!object(value)) {
    return false;
  }
  switch (value["type"]) {
    case "welcome": {
      return (
        exact(value, [
          "type",
          "session",
          "editorId",
          "resumed",
          "revision",
          "song",
          "receipts",
          "changes",
          "editors",
          "locks",
        ]) &&
        identity(value["session"]) &&
        identity(value["editorId"]) &&
        typeof value["resumed"] === "boolean" &&
        snapshot(value) &&
        presence(value)
      );
    }
    case "snapshot": {
      return exact(value, ["type", "revision", "song", "receipts", "changes"]) && snapshot(value);
    }
    case "accepted": {
      return accepted(value, true);
    }
    case "rejected": {
      return (
        exact(value, ["type", "id", "reason"]) &&
        identity(value["id"]) &&
        text(value["reason"], 4096)
      );
    }
    case "presence": {
      return exact(value, ["type", "editors", "locks"]) && presence(value);
    }
    case "lock-result": {
      return (
        exact(value, ["type", "requestId", "granted"]) &&
        identity(value["requestId"]) &&
        typeof value["granted"] === "boolean"
      );
    }
    case "error": {
      return exact(value, ["type", "reason"]) && text(value["reason"], 4096);
    }
    default: {
      return false;
    }
  }
};

export const decodeClientPacket = (message: string): ClientPacket => {
  const value = decodeWire(message);
  if (!isClientPacket(value)) {
    throw new Error("Invalid client packet.");
  }
  return value;
};

export const decodeServerPacket = (message: string): ServerPacket => {
  const value = decodeWire(message);
  if (!isServerPacket(value)) {
    throw new Error("Invalid server packet.");
  }
  return value;
};
