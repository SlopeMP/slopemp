import {
  applyTransaction,
  clone,
  createSong,
  createTransaction,
  invertTransaction,
  transactionsConflict,
  validateSong,
} from "@slopemp/song";
import type { Channel, EditPath, Instrument, Note, Song, Transaction } from "@slopemp/song";
import type { EditorLockScope } from "@slopemp/song/protocol";

import type { SongRecipe } from "./model";

// Installed snapshots are immutable, so unchanged branches can be reused across edits.
// This also keeps audio resource/envelope identities stable while notes are edited.
const snapshots = new WeakSet<object>();
export const isSnapshot = (value: object): boolean => snapshots.has(value);

const snapshotEquals = (value: unknown, previous: unknown): boolean => {
  if (Object.is(value, previous)) {
    return true;
  }
  if (
    value === null ||
    previous === null ||
    typeof value !== "object" ||
    typeof previous !== "object" ||
    Array.isArray(value) !== Array.isArray(previous) ||
    (Array.isArray(value) && Array.isArray(previous) && value.length !== previous.length)
  ) {
    return false;
  }
  const fields: Array<[string, unknown]> = Object.entries(value);
  const old = new Map<string, unknown>(Object.entries(previous));
  return (
    fields.length === old.size &&
    fields.every(([key, child]) => old.has(key) && snapshotEquals(child, old.get(key)))
  );
};

const entityId = (value: unknown): string | undefined =>
  value !== null &&
  typeof value === "object" &&
  !Array.isArray(value) &&
  "id" in value &&
  typeof value.id === "string" &&
  value.id.length > 0
    ? value.id
    : undefined;

const indexEntities = (values: readonly unknown[]): Map<string, unknown> | undefined => {
  if (values.length === 0) {
    return undefined;
  }
  const byId = new Map<string, unknown>();
  for (const value of values) {
    const id = entityId(value);
    if (id === undefined || byId.has(id)) {
      return undefined;
    }
    byId.set(id, value);
  }
  return byId;
};

const shareSnapshot = <T>(value: T, previous: T): T => {
  if (Object.is(value, previous)) {
    return previous;
  }
  if (
    value === null ||
    previous === null ||
    typeof value !== "object" ||
    typeof previous !== "object" ||
    Array.isArray(value) !== Array.isArray(previous)
  ) {
    return value;
  }
  if (Object.isFrozen(value)) {
    return snapshotEquals(value, previous) ? previous : value;
  }
  const fields: Array<[string, unknown]> = Object.entries(value);
  const old = new Map<string, unknown>(Object.entries(previous));
  const previousById = Array.isArray(previous) ? indexEntities(previous) : undefined;
  let equal =
    fields.length === old.size &&
    (!Array.isArray(value) || (Array.isArray(previous) && value.length === previous.length));
  for (const [key, child] of fields) {
    const oldChild = old.get(key);
    const id = previousById === undefined ? undefined : entityId(child);
    const prior = previousById !== undefined && id !== undefined ? previousById.get(id) : oldChild;
    const shared = shareSnapshot(child, prior);
    if (!old.has(key) || !Object.is(shared, oldChild)) {
      equal = false;
    }
    if (!Object.is(shared, child)) {
      Object.defineProperty(value, key, {
        value: shared,
        writable: true,
        enumerable: true,
        configurable: true,
      });
    }
  }
  return equal ? previous : value;
};
const freeze = <T>(value: T): T => {
  if (value !== null && typeof value === "object" && !Object.isFrozen(value)) {
    Object.freeze(value);
    snapshots.add(value);
    for (const child of Object.values(value)) {
      freeze(child);
    }
  }
  return value;
};
// Track the initial draft so recipes can insert caller-owned values without freezing them.
const visitObjects = (value: unknown, visit: (object: object) => void): void => {
  if (value !== null && typeof value === "object") {
    visit(value);
    for (const child of Object.values(value)) {
      visitObjects(child, visit);
    }
  }
};
const detachInserted = (value: object, owned: WeakSet<object>): void => {
  const fields: Array<[string, unknown]> = Object.entries(value);
  for (const [key, child] of fields) {
    if (child !== null && typeof child === "object") {
      if (isSnapshot(child)) {
        continue;
      } else if (owned.has(child)) {
        detachInserted(child, owned);
      } else {
        Object.defineProperty(value, key, {
          value: clone(child),
          writable: true,
          enumerable: true,
          configurable: true,
        });
      }
    }
  }
};
type Entry = {
  transaction: Transaction;
  order: number;
  before: (() => void) | null;
  after: (() => void) | null;
  conflicted: boolean;
  snapshots?: { before: Song; after: Song };
};

export type HistoryCollaboration = {
  editable: () => boolean;
  submit: (transaction: Transaction, lock?: EditorLockScope) => string | null;
  onError: (message: string) => void;
};

export class History {
  private current: Song;
  private readonly past: Entry[] = [];
  private future: Entry[] = [];
  private readonly listeners = new Set<() => void>();
  private provisional: { transaction: Transaction; song: Song } | null = null;
  private interruptedPreview = false;
  private captureContext: (() => () => void) | null = null;
  private awaitingContext: Entry | null = null;
  private collaboration: HistoryCollaboration | null = null;
  private readonly pending = new Map<string, () => void>();
  private reversal: string | null = null;
  private order = 0;

  public constructor(song = createSong()) {
    validateSong(song);
    this.current = freeze(clone(song));
  }

  public get song(): Song {
    return this.provisional?.song ?? this.current;
  }
  public get committedSong(): Song {
    return this.current;
  }
  public get canUndo(): boolean {
    return this.reversal === null && this.past.length > 0;
  }
  public get canRedo(): boolean {
    return this.reversal === null && this.future.length > 0;
  }
  public get isPreview(): boolean {
    return this.provisional !== null;
  }
  protected get collaborative(): boolean {
    return this.collaboration !== null;
  }
  private get editable(): boolean {
    return this.reversal === null && (this.collaboration?.editable() ?? true);
  }

  public subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };
  public setContextHandlers<T>(capture: () => T, restore: (context: T) => void): void {
    this.captureContext = () => {
      const value = clone(capture());
      return (): void => {
        restore(clone(value));
      };
    };
  }
  public updateContext(): void {
    if (!this.provisional && this.awaitingContext) {
      this.awaitingContext.after = this.captureContext?.() ?? null;
      this.awaitingContext = null;
    }
  }

  public beginCollaboration(song: Song, collaboration: HistoryCollaboration): void {
    this.collaboration = collaboration;
    this.restore(song);
  }

  public endCollaboration(song: Song): void {
    this.collaboration = null;
    this.restore(song);
  }

  public reconcile(song: Song, remote: readonly Transaction[] | null = []): void {
    if (remote === null) {
      // The authoritative song arrived without the revisions needed to verify local history.
      this.restore(song);
      return;
    }
    if (remote.length > 0) {
      for (const entry of [...this.past, ...this.future]) {
        if (remote.some((transaction) => transactionsConflict(entry.transaction, transaction))) {
          entry.conflicted = true;
        }
      }
    }
    this.current = this.install(clone(song));
    const preview = this.provisional;
    if (preview) {
      try {
        if (remote.some((transaction) => transactionsConflict(preview.transaction, transaction))) {
          throw new Error("The preview dependencies changed.");
        }
        preview.song = this.install(
          applyTransaction(this.current, preview.transaction),
          preview.song,
        );
      } catch {
        this.suspendPreview();
        this.collaboration?.onError(
          "A server edit interrupted the current preview. Start the gesture again.",
        );
      }
    }
    this.notify();
  }

  public settle(id: string, accepted: boolean): void {
    const rollback = this.pending.get(id);
    this.pending.delete(id);
    const reversed = this.reversal === id;
    if (reversed) {
      this.reversal = null;
    }
    if (!accepted) {
      rollback?.();
    }
    if (reversed || (!accepted && rollback !== undefined)) {
      this.notify();
    }
  }

  public execute(recipe: SongRecipe, reads: EditPath[] = []): boolean {
    if (!this.editable) {
      return false;
    }
    if (this.interruptedPreview) {
      this.clearPreviewInterruption();
      return false;
    }
    this.cancelPreview();
    const candidate = clone(this.current);
    recipe(candidate);
    return this.commit(createTransaction(this.current, candidate, reads));
  }

  public replace(song: Song): boolean {
    if (!this.editable) {
      return false;
    }
    this.cancelPreview();
    return this.commit(createTransaction(this.current, song));
  }

  public commit(transaction: Transaction, lock?: EditorLockScope): boolean {
    if (!this.editable || transaction.changes.length === 0) {
      return false;
    }
    const context = this.captureContext?.() ?? null;
    const entry: Entry = {
      transaction,
      order: this.order++,
      before: context,
      after: context,
      conflicted: false,
    };
    const before = this.current;
    const oldFuture = this.future;
    const nextFuture: Entry[] = [];
    if (
      this.apply(
        transaction,
        () => {
          this.removeEntry(this.past, entry);
          this.removeEntry(this.future, entry);
          if (this.future === nextFuture) {
            this.future = oldFuture;
          }
        },
        lock,
      ) === false
    ) {
      return false;
    }
    if (!this.collaboration) {
      entry.snapshots = { before, after: this.current };
    }
    this.awaitingContext = entry;
    this.past.push(entry);
    if (this.past.length > 100) {
      this.past.shift();
    }
    this.future = nextFuture;
    this.onCommit();
    this.notify();
    return true;
  }

  public undo(): boolean {
    return this.reverse(false);
  }

  public redo(): boolean {
    return this.reverse(true);
  }

  public preview(recipe: SongRecipe, reads: EditPath[] = []): boolean {
    if (!this.editable || this.interruptedPreview) {
      return false;
    }
    const candidate = clone(this.current);
    const owned = new WeakSet<object>();
    visitObjects(candidate, (value) => {
      owned.add(value);
    });
    recipe(candidate);
    detachInserted(candidate, owned);
    return this.installPreview(candidate, reads);
  }

  public previewFields(
    patch: Partial<Pick<Song, "loopEnd" | "loopStart" | "tempo" | "volume">>,
    reads: EditPath[] = [],
  ): boolean {
    if (!this.editable || this.interruptedPreview) {
      return false;
    }
    return this.installPreview({ ...this.current, ...patch }, reads);
  }

  public previewChannel(
    channelIndex: number,
    recipe: (channel: Channel) => void,
    reads: EditPath[] = [],
  ): boolean {
    if (!this.editable || this.interruptedPreview) {
      return false;
    }
    const source = this.current.channels[channelIndex];
    if (!source) {
      throw new Error("Channel not found.");
    }
    const channel = clone(source);
    const owned = new WeakSet<object>();
    visitObjects(channel, (value) => {
      owned.add(value);
    });
    recipe(channel);
    detachInserted(channel, owned);
    const channels = [...this.current.channels];
    channels[channelIndex] = channel;
    return this.installPreview({ ...this.current, channels }, reads);
  }

  public previewInstrument(
    channelIndex: number,
    instrumentIndex: number,
    recipe: (instrument: Instrument) => void,
    reads: EditPath[] = [],
  ): boolean {
    if (!this.editable || this.interruptedPreview) {
      return false;
    }
    const channel = this.current.channels[channelIndex];
    const source = channel?.instruments[instrumentIndex];
    if (!channel || !source) {
      throw new Error("Instrument not found.");
    }
    const instrument = clone(source);
    const owned = new WeakSet<object>();
    visitObjects(instrument, (value) => {
      owned.add(value);
    });
    recipe(instrument);
    detachInserted(instrument, owned);
    const instruments = [...channel.instruments];
    instruments[instrumentIndex] = instrument;
    const channels = [...this.current.channels];
    channels[channelIndex] = { ...channel, instruments };
    return this.installPreview({ ...this.current, channels }, reads);
  }

  public previewPatternNotes(
    channelIndex: number,
    bar: number,
    notes: Note[],
    fallback?: SongRecipe,
    reads: EditPath[] = [],
  ): boolean {
    if (!this.editable || this.interruptedPreview) {
      return false;
    }
    const channel = this.current.channels[channelIndex];
    if (!channel) {
      throw new Error("Channel not found.");
    }
    const number = channel.cells[bar];
    const pattern = number === undefined ? undefined : channel.patterns[number];
    if (number === undefined || number <= 0 || !pattern) {
      return fallback ? this.preview(fallback, reads) : false;
    }
    const nextNotes = notes.map((note) => (isSnapshot(note) ? note : clone(note)));
    const patterns = { ...channel.patterns, [number]: { ...pattern, notes: nextNotes } };
    const channels = [...this.current.channels];
    channels[channelIndex] = { ...channel, patterns };
    return this.installPreview({ ...this.current, channels }, reads);
  }

  public commitPreview(): boolean {
    if (this.reversal !== null) {
      return false;
    }
    const preview = this.provisional;
    if (!preview) {
      this.interruptedPreview = false;
      return false;
    }
    this.provisional = null;
    try {
      if (this.commit(preview.transaction)) {
        return true;
      }
    } catch (error) {
      this.notify();
      throw error;
    }
    this.notify();
    return false;
  }

  public suspendPreview(): void {
    if (this.provisional) {
      this.cancelPreview();
      this.interruptedPreview = true;
    }
  }

  public clearPreviewInterruption(): void {
    this.interruptedPreview = false;
  }

  public cancelPreview(): void {
    if (this.reversal !== null) {
      return;
    }
    this.clearPreviewInterruption();
    if (this.provisional) {
      this.provisional = null;
      this.notify();
    }
  }

  protected restore(song: Song): void {
    validateSong(song);
    this.current = this.install(clone(song));
    this.past.length = 0;
    this.future = [];
    this.pending.clear();
    this.reversal = null;
    this.provisional = null;
    this.interruptedPreview = false;
    this.awaitingContext = null;
    this.notify();
  }

  protected onCommit(): void {
    // The browser editor stores committed edits in its navigation history.
  }

  private installPreview(candidate: Song, reads: EditPath[]): boolean {
    validateSong(candidate);
    const transaction = createTransaction(this.current, candidate, reads);
    this.provisional = { transaction, song: this.install(candidate) };
    this.notify();
    return transaction.changes.length > 0;
  }

  private reverse(redo: boolean): boolean {
    this.cancelPreview();
    if (!this.editable || this.reversal !== null) {
      return false;
    }
    const from = redo ? this.future : this.past;
    const to = redo ? this.past : this.future;
    const entry = from.at(-1);
    if (!entry) {
      return false;
    }
    const action = redo ? "Redo" : "Undo";
    try {
      if (entry.conflicted) {
        throw new Error("Another editor changed data required by this edit.");
      }
      const transaction = redo ? entry.transaction : invertTransaction(entry.transaction);
      const rollback = (): void => {
        this.removeEntry(to, entry);
        from.push(entry);
        if (!redo) {
          from.sort((left, right) => left.order - right.order);
        }
      };
      const result = this.apply(
        transaction,
        rollback,
        undefined,
        redo ? entry.snapshots?.after : entry.snapshots?.before,
      );
      if (result === false) {
        return false;
      }
      this.reversal = typeof result === "string" ? result : null;
    } catch (error) {
      if (!this.collaboration) {
        throw error;
      }
      this.collaboration.onError(`${action} conflicts with the current song. ${String(error)}`);
      from.pop();
      this.notify();
      return false;
    }
    from.pop();
    to.push(entry);
    this.awaitingContext = null;
    (redo ? entry.after : entry.before)?.();
    this.notify();
    return true;
  }

  private removeEntry(entries: Entry[], entry: Entry): void {
    const index = entries.indexOf(entry);
    if (index !== -1) {
      entries.splice(index, 1);
    }
  }

  private apply(
    transaction: Transaction,
    rollback: () => void,
    lock?: EditorLockScope,
    previous?: Song,
  ): string | false | true {
    const song = applyTransaction(this.current, transaction);
    const submission = this.collaboration?.submit(transaction, lock);
    if (submission === null) {
      return false;
    }
    if (submission !== undefined) {
      this.pending.set(submission, rollback);
    }
    this.current = this.install(song, previous);
    return submission ?? true;
  }

  private install(song: Song, previous = this.current): Song {
    // Empty transactions return the already installed immutable snapshot.
    if (isSnapshot(song)) {
      return song;
    }
    // Callers detach external songs; recipes and nonempty transactions own their drafts.
    return freeze(shareSnapshot(song, previous));
  }

  private notify(): void {
    for (const listener of this.listeners) {
      listener();
    }
  }
}
