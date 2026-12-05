import type { EditPath } from "@slopemp/song";
import { onCleanup, onMount } from "solid-js";
import type { Accessor, Setter } from "solid-js";

import type { CellPosition, Dialog, EditorSelection, GridBounds } from "../app";
import { createBlankSong } from "../browser-history";
import type { BrowserHistory } from "../browser-history";
import type { Instrument } from "../instruments";
import { keyActionForEvent } from "../keybindings";
import { clamp, clone, required } from "../model";
import type { Channel, Resource, Selection, Song, SongRecipe } from "../model";
import * as ops from "../operations";
import { keyboardPitch } from "../preferences";
import type { Preferences } from "../preferences";
import { randomInstrument, randomPreset } from "../random-instruments";
import type { AssetView } from "../resource-identity";
import * as storage from "../storage";

export const editableTarget = (event: KeyboardEvent): boolean => {
  const { target } = event;
  if (!(target instanceof HTMLElement)) {
    return false;
  }
  if (target instanceof HTMLTextAreaElement) {
    return true;
  }
  if (!(target instanceof HTMLInputElement)) {
    return false;
  }
  if (target.type === "range") {
    return [
      "ArrowLeft",
      "ArrowRight",
      "ArrowUp",
      "ArrowDown",
      "Home",
      "End",
      "PageUp",
      "PageDown",
    ].includes(event.key);
  }
  if (target.type === "checkbox") {
    return false;
  }
  if (target.type === "number") {
    if (
      (event.ctrlKey || event.metaKey) &&
      ["a", "c", "v", "x"].includes(event.key.toLowerCase())
    ) {
      return true;
    }
    return (
      /^[0-9]$/u.test(event.key) ||
      [
        "Backspace",
        "Delete",
        "Enter",
        "Home",
        "End",
        "ArrowLeft",
        "ArrowRight",
        "ArrowUp",
        "ArrowDown",
        ".",
        ",",
        "-",
        "+",
      ].includes(event.key)
    );
  }
  return true;
};

export const fileItems = (): string[] => [
  "New Blank Song",
  "Import Song",
  "Export Song",
  "Copy Song URL",
  "Multiplayer",
  ...(typeof navigator.share === "function" ? ["Share Song URL"] : []),
];
export const editItems = [
  "Undo",
  "Redo",
  "Cut",
  "Copy",
  "Paste",
  "Insert Bar",
  "Delete Selected Bars",
  "Delete Selected Channels",
  "Select All",
  "Select Channel",
  "Duplicate Reused Patterns",
  "Simplify Patterns",
  "Move Notes Up",
  "Move Notes Down",
  "Move All Notes Sideways",
  "Change Beats per Bar",
  "Add Assets",
];

type CommandOptions = {
  song: Accessor<Song>;
  notify: (message: string) => void;
  selection: Accessor<Selection>;
  setMuted: Setter<Set<string>>;
  setStatus: Setter<string>;
  setCopyUrl: Setter<string>;
  open: (dialog: Dialog) => void;
  openSongFile: () => void;
  channel: Accessor<Channel>;
  selectedInstrumentIndex: Accessor<number>;
  copyClipboard: (value: Instrument | ops.PatternClipboard, kind: "instrument" | "pattern") => void;
  channelIndex: Accessor<number>;
  pasteClipboard: <T>(pending: Promise<T | null>, apply: (draft: Song, data: T) => void) => void;
  clearSelection: () => void;
  edit: (
    recipe: SongRecipe,
    reads?: EditPath[],
    options?: { suppressNoteEffects?: boolean },
  ) => void;
  recording: Accessor<"count-in" | "off" | "recording">;
  editorLocked: Accessor<boolean>;
  gridSelection: Accessor<GridBounds | null>;
  history: BrowserHistory;
  prefs: Accessor<Preferences>;
  favorites: Accessor<Resource[]>;
  resetView: () => void;
  setGridSelection: (bounds: GridBounds, end?: CellPosition) => void;
  bar: Accessor<number>;
  setOffset: Setter<number>;
  focusEditor: () => void;
};
type EditorCommands = {
  mute: (kind: "all" | "exclude" | "selected" | "solo") => void;
  shareUrl: (share?: boolean) => Promise<void>;
  copyInstrument: () => void;
  pasteInstrument: () => void;
  editSelection: (
    apply: (draft: Song, target: Selection) => void,
    options?: { keepTimeSelection?: boolean; suppressNoteEffects?: boolean },
  ) => void;
  command: (name: string) => void;
};
export const createEditorCommands = (options: CommandOptions): EditorCommands => {
  const {
    song,
    selection,
    notify,
    setMuted,
    setStatus,
    setCopyUrl,
    open,
    openSongFile,
    channel,
    selectedInstrumentIndex,
    copyClipboard,
    channelIndex,
    pasteClipboard,
    clearSelection,
    edit,
    recording,
    editorLocked,
    gridSelection,
    history,
    prefs,
    favorites,
    resetView,
    setGridSelection,
    bar,
    setOffset,
    focusEditor,
  } = options;
  const cellBounds = (trackIndex: number, barIndex: number): GridBounds => ({
    channelStart: trackIndex,
    channelEnd: trackIndex,
    barStart: barIndex,
    barEnd: barIndex,
  });
  const mute = (kind: "all" | "exclude" | "selected" | "solo"): void => {
    const selected = song().channels.filter(
      (_, i) => i >= selection().channelStart && i <= selection().channelEnd,
    );
    setMuted((previous) => {
      const next = new Set(previous);
      if (kind === "all") {
        return previous.size > 0 ? new Set<string>() : new Set(song().channels.map((t) => t.id));
      }
      if (kind === "selected") {
        const shouldMute = selected.some((t) => !previous.has(t.id));
        for (const t of selected) {
          if (shouldMute) {
            next.add(t.id);
          } else {
            next.delete(t.id);
          }
        }
        return next;
      }
      const desired = new Set(
        song()
          .channels.filter((t) =>
            kind === "solo" ? t.kind === "track" && !selected.includes(t) : selected.includes(t),
          )
          .map((t) => t.id),
      );
      return desired.size === previous.size && [...desired].every((id) => previous.has(id))
        ? new Set<string>()
        : desired;
    });
  };
  const shareUrl = async (share = false): Promise<void> => {
    const url = storage.songURL(song());
    if (share && typeof navigator.share === "function") {
      try {
        await navigator.share({
          title: "SlopeMP song",
          url,
        });
      } catch (error) {
        if (!(error instanceof DOMException && error.name === "AbortError")) {
          setStatus(String(error));
        }
      }
      return;
    }
    try {
      await navigator.clipboard.writeText(url);
      setStatus("Song URL copied.");
    } catch {
      setCopyUrl(url);
      open("copy-url");
    }
  };
  const copyInstrument = (): void => {
    const selected = channel().instruments[selectedInstrumentIndex()];
    if (selected) {
      copyClipboard(selected, "instrument");
    }
  };
  const pasteInstrument = (): void => {
    const track = channelIndex();
    const index = selectedInstrumentIndex();
    pasteClipboard(storage.loadClipboard("instrument"), (draft, data) => {
      const { instruments } = required(draft.channels[track]);
      const target = instruments[index];
      if (target) {
        instruments[index] = { ...clone(data), id: target.id };
      }
    });
  };
  const editSelection = (
    apply: (draft: Song, target: Selection) => void,
    { keepTimeSelection = false, suppressNoteEffects = false } = {},
  ): void => {
    const target = selection();
    if (!keepTimeSelection || target.timeStart === undefined) {
      clearSelection();
    }
    edit(
      (draft) => {
        apply(draft, target);
      },
      undefined,
      { suppressNoteEffects },
    );
  };
  const command = (name: string): void => {
    if (recording() !== "off" || (editorLocked() && name !== "Multiplayer")) {
      return;
    }
    switch (name) {
      case "Multiplayer": {
        open("multiplayer");
        return;
      }
      case "Undo":
      case "Redo": {
        if (gridSelection()) {
          clearSelection();
        }
        if (name === "Undo") {
          history.undo();
        } else {
          history.redo();
        }
        break;
      }
      case "New Blank Song": {
        history.replace(createBlankSong(prefs(), favorites()));
        resetView();
        break;
      }
      case "Import Song": {
        openSongFile();
        break;
      }
      case "Export Song": {
        open("export");
        break;
      }
      case "Copy Song URL": {
        void shareUrl();
        break;
      }
      case "Share Song URL": {
        void shareUrl(true);
        break;
      }
      case "Copy": {
        copyClipboard(ops.copyPatterns(song(), selection()), "pattern");
        clearSelection();
        break;
      }
      case "Cut": {
        copyClipboard(ops.copyPatterns(song(), selection()), "pattern");
        editSelection((draft, target) => {
          ops.cutPatterns(draft, target);
        });
        break;
      }
      case "Paste": {
        const destination = selection();
        clearSelection();
        pasteClipboard(storage.loadClipboard(), (draft, data) => {
          const warnings = ops.pastePatterns(draft, destination, data);
          if (warnings.length > 0) {
            notify(warnings.join(" "));
          }
        });
        break;
      }
      case "Insert Bar": {
        editSelection(ops.insertBars);
        break;
      }
      case "Insert Channel Below": {
        clearSelection();
        edit((s) => {
          ops.insertChannelBelow(s, channelIndex());
        });
        break;
      }
      case "Delete Selected Bars": {
        editSelection(ops.deleteBars);
        break;
      }
      case "Delete Selected Channels": {
        editSelection(ops.deleteChannels);
        break;
      }
      case "Select All": {
        const selected = gridSelection();
        const lastBar = song().barCount - 1;
        const lastChannel = song().channels.length - 1;
        if (
          selected?.barStart === 0 &&
          selected.barEnd === lastBar &&
          selected.channelStart === 0 &&
          selected.channelEnd === lastChannel
        ) {
          clearSelection();
        } else {
          setGridSelection({
            channelStart: 0,
            channelEnd: lastChannel,
            barStart: 0,
            barEnd: lastBar,
          });
        }
        break;
      }
      case "Select Channel": {
        const selected = gridSelection();
        const { channelStart, channelEnd } = selected ?? cellBounds(channelIndex(), bar());
        const lastBar = song().barCount - 1;
        const wholeChannel = selected?.barStart === 0 && selected.barEnd === lastBar;
        if (wholeChannel && channelStart === channelEnd) {
          clearSelection();
        } else {
          setGridSelection({
            channelStart,
            channelEnd,
            barStart: wholeChannel ? bar() : 0,
            barEnd: wholeChannel ? bar() : lastBar,
          });
        }
        break;
      }
      case "Duplicate Reused Patterns": {
        editSelection(ops.duplicateReusedPatterns);
        break;
      }
      case "Simplify Patterns": {
        const reads: EditPath[] = [["patternCount"]];
        for (const { id } of song().channels) {
          reads.push(
            ["channels", { id }, "cells"],
            ["channels", { id }, "patterns"],
            ["channels", { id }, "instruments"],
          );
        }
        edit(ops.simplifyPatterns, reads);
        break;
      }
      case "Move Notes Up":
      case "Move Notes Down": {
        editSelection(
          (s, target) => {
            ops.transpose(s, target, name === "Move Notes Up" ? 1 : -1, prefs().allowOutsideScale);
          },
          { keepTimeSelection: true, suppressNoteEffects: true },
        );
        break;
      }
      case "Change Beats per Bar": {
        open("beats-per-bar");
        break;
      }
      case "Move All Notes Sideways": {
        setOffset(0);
        open("sideways");
        break;
      }
      case "Add Assets": {
        open("assets");
        break;
      }
      case "Snap Notes To Scale": {
        editSelection(ops.snapToScale, { keepTimeSelection: true });
        break;
      }
      case "Snap Notes To Rhythm": {
        editSelection(ops.snapToRhythm, { keepTimeSelection: true });
        break;
      }
      case "Detect Key": {
        edit((s) => {
          ops.detectKey(s);
        });
        break;
      }
    }
    if (
      ![
        "Import Song",
        "Export Song",
        "Add Assets",
        "Move All Notes Sideways",
        "Change Beats per Bar",
      ].includes(name)
    ) {
      focusEditor();
    }
  };
  return { mute, shareUrl, copyInstrument, pasteInstrument, editSelection, command };
};

type ShortcutOptions = Pick<
  EditorCommands,
  "command" | "copyInstrument" | "editSelection" | "mute" | "pasteInstrument"
> &
  Pick<CommandOptions, "clearSelection" | "edit" | "editorLocked" | "history" | "open"> & {
    editorState: Accessor<{
      song: Song;
      prefs: Preferences;
      channelIndex: number;
      bar: number;
      dialog: Dialog;
      recording: "count-in" | "off" | "recording";
      playing: boolean;
      position: { bar: number; beat: number };
      channel: Channel;
    }>;
    focusEditor: () => void;
    pointer: () => { bar: number; beat: number } | null;
    stopRecording: () => void;
    startRecording: () => Promise<void>;
    seek: (bar: number, beat?: number) => void;
    togglePlay: () => void;
    octave: Accessor<number>;
    activeScale: Accessor<number[]>;
    held: Map<string, number>;
    liveOn: (pitch: number) => void;
    liveOff: (pitch: number) => void;
    selectedRange: Accessor<EditorSelection | null>;
    extend: (channel: number, bar: number) => void;
    select: (channel: number, bar: number) => void;
    instrument: Accessor<number>;
    assets: Accessor<AssetView[]>;
    releaseAllOnBlur: () => void;
  };
export const attachKeyboardShortcuts = (options: ShortcutOptions): void => {
  const {
    editorState,
    editorLocked,
    history,
    focusEditor,
    pointer,
    stopRecording,
    startRecording,
    seek,
    togglePlay,
    octave,
    activeScale,
    held,
    liveOn,
    liveOff,
    selectedRange,
    extend,
    select,
    editSelection,
    command,
    copyInstrument,
    pasteInstrument,
    mute,
    edit,
    instrument,
    assets,
    open,
    clearSelection,
    releaseAllOnBlur,
  } = options;
  let digitEntry = { value: 0, cell: "" };
  onMount(() => {
    const blur = releaseAllOnBlur;
    const down = (event: KeyboardEvent): void => {
      const r = editorState();
      if (!editorLocked()) {
        history.clearPreviewInterruption();
      }
      if (r.dialog) {
        return;
      }
      if (
        editorLocked() ||
        event.defaultPrevented ||
        editableTarget(event) ||
        (event.target instanceof Element && event.target.closest("dialog,[role=dialog]"))
      ) {
        return;
      }
      const mod = event.ctrlKey || event.metaKey;
      const keyAction = keyActionForEvent(event, r.prefs.keyBindings);
      if (keyAction === "play" || keyAction === "record" || keyAction === "playPointer") {
        event.preventDefault();
        focusEditor();
        if (event.repeat) {
          return;
        }
        if (r.recording !== "off") {
          stopRecording();
        } else if (keyAction === "record") {
          void startRecording();
        } else if (keyAction === "playPointer") {
          const target = pointer();
          if (!target) {
            return;
          }
          seek(target.bar, target.beat);
          if (!r.playing) {
            togglePlay();
          }
        } else {
          togglePlay();
        }
        return;
      }
      if (!keyAction && r.prefs.unboundKeysPlayNotes && !mod && !event.altKey) {
        const pitch = keyboardPitch(
          event.code,
          r.prefs.keyboardLayout,
          octave(),
          r.song.key,
          activeScale(),
        );
        if (pitch !== null && !held.has(event.code)) {
          event.preventDefault();
          held.set(event.code, pitch);
          liveOn(pitch);
        }
      }
      if (r.recording !== "off" || !keyAction) {
        return;
      }
      event.preventDefault();
      const directions: Record<string, readonly [-1 | 0 | 1, -1 | 0 | 1]> = {
        moveUp: [-1, 0],
        moveDown: [1, 0],
        moveLeft: [0, -1],
        moveRight: [0, 1],
        extendUp: [-1, 0],
        extendDown: [1, 0],
        extendLeft: [0, -1],
        extendRight: [0, 1],
      };
      const direction = directions[keyAction];
      if (direction) {
        const [dt, db] = direction;
        if (keyAction.startsWith("extend")) {
          const range = selectedRange();
          const end = range?.kind === "grid" ? range.end : { channel: r.channelIndex, bar: r.bar };
          extend(
            clamp(end.channel + dt, 0, r.song.channels.length - 1),
            clamp(end.bar + db, 0, r.song.barCount - 1),
          );
        } else {
          select(
            (r.channelIndex + dt + r.song.channels.length) % r.song.channels.length,
            (r.bar + db + r.song.barCount) % r.song.barCount,
          );
        }
        return;
      }
      if (keyAction === "channelUp" || keyAction === "channelDown") {
        editSelection((s, target) => {
          ops.moveChannels(s, target, keyAction === "channelUp" ? -1 : 1);
        });
        return;
      }
      if (keyAction.startsWith("pattern")) {
        const n = Number(keyAction.slice(-1));
        const entry = digitEntry;
        const cell = `${r.channelIndex}:${r.bar}`;
        const combined =
          entry.cell === cell && entry.value === (r.channel.cells[r.bar] ?? 0)
            ? entry.value * 10 + n
            : n;
        const value = combined <= r.song.patternCount ? combined : n;
        digitEntry = {
          value,
          cell,
        };
        if (value <= r.song.patternCount) {
          editSelection((s, target) => {
            ops.assignPattern(s, target, value);
          });
        }
        return;
      }
      digitEntry = {
        value: 0,
        cell: "",
      };
      const commands: Record<string, string> = {
        import: "Import Song",
        export: "Export Song",
        undo: "Undo",
        redo: "Redo",
        copy: "Copy",
        cut: "Cut",
        paste: "Paste",
        insertBar: "Insert Bar",
        insertChannel: "Insert Channel Below",
        deleteBars: "Delete Selected Bars",
        deleteChannels: "Delete Selected Channels",
        selectAll: "Select All",
        selectChannel: "Select Channel",
        duplicate: "Duplicate Reused Patterns",
        simplifyPatterns: "Simplify Patterns",
        assets: "Add Assets",
        beatsPerBar: "Change Beats per Bar",
      };
      const action = commands[keyAction];
      if (action !== undefined) {
        command(action);
      } else if (keyAction === "copyInstrument") {
        copyInstrument();
      } else if (keyAction === "pasteInstrument") {
        pasteInstrument();
      } else if (["transposeUp", "transposeDown", "octaveUp", "octaveDown"].includes(keyAction)) {
        editSelection(
          (s, target) => {
            ops.transpose(
              s,
              target,
              keyAction.endsWith("Up") ? 1 : -1,
              r.prefs.allowOutsideScale,
              keyAction.startsWith("octave"),
            );
          },
          { keepTimeSelection: true, suppressNoteEffects: true },
        );
      } else if (keyAction === "muteSelected" || keyAction === "muteAll") {
        mute(keyAction === "muteAll" ? "all" : "selected");
      } else if (keyAction === "solo" || keyAction === "exclude") {
        mute(keyAction);
      } else if (keyAction === "randomPreset" || keyAction === "randomInstrument") {
        edit((s) => {
          const t = required(s.channels[r.channelIndex]);
          const old = t.instruments[instrument()];
          if (old) {
            t.instruments[instrument()] =
              keyAction === "randomInstrument"
                ? randomInstrument(old, Math.random, assets())
                : randomPreset(old, assets());
          }
        });
      } else if (keyAction === "channelSettings") {
        open("channel-settings");
      } else if (keyAction === "previousBar") {
        seek(r.position.bar - 1);
      } else if (keyAction === "nextBar") {
        seek(r.position.bar + 1);
      } else if (keyAction === "clearSelection") {
        clearSelection();
      }
    };
    const up = (event: KeyboardEvent): void => {
      const pitch = held.get(event.code);
      if (pitch !== undefined) {
        liveOff(pitch);
        held.delete(event.code);
      }
    };
    globalThis.addEventListener("keydown", down);
    globalThis.addEventListener("keyup", up);
    globalThis.addEventListener("blur", blur);
    onCleanup((): void => {
      globalThis.removeEventListener("keydown", down);
      globalThis.removeEventListener("keyup", up);
      globalThis.removeEventListener("blur", blur);
    });
  });
};
