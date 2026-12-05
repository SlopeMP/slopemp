import { createTransaction } from "@slopemp/song";
import type { EditPath } from "@slopemp/song";
import { batch, createEffect, createMemo, createSignal, on, onCleanup, onMount } from "solid-js";
import type { JSX } from "solid-js";

import { AppDialogs } from "./app/app-dialogs";
import type { Dialog } from "./app/app-dialogs";
import { SongSidebar } from "./app/song-sidebar";
import { createAssetController } from "./app/use-assets";
import { attachKeyboardShortcuts, createEditorCommands } from "./app/use-commands";
import { createMultiplayerController } from "./app/use-multiplayer";
import { createTransportController } from "./app/use-transport";
import type { EditorStartup } from "./browser-history";
import { ChannelEditor } from "./channel-editor";
import { DeferredTask } from "./deferred-task";
import { colorsForSongChannel } from "./editor-geometry";
import { DrawingLock } from "./editors";
import { Icon } from "./icons";
import { InstrumentPanel } from "./instrument-panel";
import { AutomationPanel } from "./instrument/automation-panel";
import type { Effect, Instrument } from "./instruments";
import { importMidi } from "./midi";
import { clone, required, scales, trackOctave } from "./model";
import type { Channel, Selection, Song, SongRecipe } from "./model";
import { connectionLabel } from "./multiplayer-dialog";
import * as ops from "./operations";
import { PatternEditor } from "./pattern-editor";
import type { TimeSelection } from "./pattern-editor";
import { savePreferences } from "./preferences";
import type { Preferences } from "./preferences";
import * as storage from "./storage";
export type { Dialog } from "./app/app-dialogs";
export type CellPosition = { channel: number; bar: number };
export type GridBounds = Omit<Selection, "timeEnd" | "timeStart">;
export type EditorSelection =
  { kind: "grid"; bounds: GridBounds; end: CellPosition } | { kind: "time"; time: TimeSelection };
const cellBounds = (channel: number, bar: number): GridBounds => ({
  channelStart: channel,
  channelEnd: channel,
  barStart: bar,
  barEnd: bar,
});
const editorColors = (
  channels: readonly Channel[],
  index: number,
): JSX.CSSProperties & {
  "--note-color": string;
  "--channel-secondary": string;
} => {
  const colors = colorsForSongChannel(channels, index);
  return {
    "--note-color": colors.note,
    "--channel-secondary": colors.secondary,
  };
};
// Fill the viewport with pattern, channel and settings areas; narrow layouts stack them.
// Ordinary dialogs pause/resume playback and return focus to the editor when closed.
// Preferences and Help allow playback; recording disables every control except Stop Recording.
export const App = (initial: EditorStartup): JSX.Element => {
  const [prefs, setPrefs] = createSignal(initial.preferences);
  const { history } = initial;
  const [song, setSong] = createSignal(history.song);
  const songsWithoutNoteEffects = new WeakSet<Song>();
  const scale = createMemo((): string => song().scale);
  const customScale = createMemo((): number[] => song().customScale, undefined, {
    equals: (previous, next): boolean =>
      previous.length === next.length &&
      previous.every((pitch, index): boolean => pitch === next[index]),
  });
  const activeScale = createMemo(
    (): number[] =>
      scale() === "Custom" ? customScale() : (scales[scale()] ?? required(scales["Free"])),
    undefined,
    {
      equals: (previous, next): boolean =>
        previous.length === next.length &&
        previous.every((pitch, index): boolean => pitch === next[index]),
    },
  );
  const resources = createMemo(() => song().resources);
  const [current, setCurrent] = createSignal({
    channel: 0,
    bar: 0,
  });
  const [selectedRange, setSelectedRange] = createSignal<EditorSelection | null>(null);
  const [instrument, setInstrument] = createSignal(0);
  const [copiedEffect, setCopiedEffect] = createSignal<Effect | null>(null);
  const copyEffect = (effect: Effect): void => {
    setCopiedEffect(structuredClone(effect));
  };
  const [muted, setMuted] = createSignal<Set<string>>(new Set<string>());
  const [dialog, setDialog] = createSignal<Dialog>(null);
  const assetDialogOpen = createMemo(() => dialog() === "assets" || dialog() === "favorites");
  const [assetDialogMessage, setAssetDialogMessage] = createSignal("");
  const [status, setStatus] = createSignal(initial.error || initial.favoritesError);
  const [copyUrl, setCopyUrl] = createSignal("");
  let editor: HTMLElement | null = null;
  let stopButton: HTMLButtonElement | null = null;
  let pointer: {
    bar: number;
    beat: number;
  } | null = null;
  const channelIndex = createMemo(() => Math.min(current().channel, song().channels.length - 1));
  const bar = createMemo(() => Math.min(current().bar, song().barCount - 1));
  const channel = createMemo(() => required(song().channels[channelIndex()]));
  const selectedInstrumentIndex = createMemo(() =>
    Math.min(instrument(), Math.max(0, channel().instruments.length - 1)),
  );
  const octave = createMemo(() => trackOctave(channel()));
  const time = createMemo(() => {
    const range = selectedRange();
    return range?.kind === "time" ? range.time : null;
  });
  const gridSelection = createMemo<GridBounds | null>(() => {
    const range = selectedRange();
    if (range?.kind !== "grid") {
      return null;
    }
    return {
      channelStart: Math.min(range.bounds.channelStart, song().channels.length - 1),
      channelEnd: Math.min(range.bounds.channelEnd, song().channels.length - 1),
      barStart: Math.min(range.bounds.barStart, song().barCount - 1),
      barEnd: Math.min(range.bounds.barEnd, song().barCount - 1),
    };
  });
  const selection = createMemo<Selection>(() => {
    const selectedTime = time();
    return {
      ...(gridSelection() ?? cellBounds(channelIndex(), bar())),
      ...(selectedTime
        ? {
            timeStart: selectedTime.start,
            timeEnd: selectedTime.end,
          }
        : null),
    };
  });
  const clearSelection = (): void => {
    setSelectedRange(null);
  };
  const setGridSelection = (bounds: GridBounds, end?: CellPosition): void => {
    setSelectedRange({
      kind: "grid",
      bounds,
      end: end ?? { channel: channelIndex(), bar: bar() },
    });
  };
  const selectTime = (range: TimeSelection | null): void => {
    if (range) {
      setSelectedRange({ kind: "time", time: range });
    } else if (time()) {
      clearSelection();
    }
  };
  const notify = (message: string): void => {
    setStatus(message);
  };
  const [revision, setRevision] = createSignal(0);
  let reconciled = false;
  const {
    client: multiplayerClient,
    state: multiplayer,
    editorLocked,
    trackLocked,
    drawingScope,
    acquireDrawingLock,
    connect: startMultiplayer,
    disconnect: disconnectMultiplayer,
  } = createMultiplayerController({
    history,
    channel,
    bar,
    revision,
    selectedInstrumentIndex,
    notify,
    onJoined: () => {
      selectTime(null);
      setInstrument(0);
    },
    onReconciled: () => {
      reconciled = true;
    },
    onInterruptRecording: () => {
      // eslint-disable-next-line @typescript-eslint/no-use-before-define -- Called after both controllers are initialized.
      transport.stopRecording();
    },
  });
  const { assets, favorites, resourceLoads, changeFavorites, notifyAssets, installLoadedAssets } =
    createAssetController({
      resources,
      initialFavorites: initial.favorites,
      assetDialogOpen,
      notify,
      setAssetDialogMessage: (message) => {
        setAssetDialogMessage(message);
      },
    });
  const launch = (action: () => Promise<unknown>, onFailure?: () => void): void => {
    const run = async (): Promise<void> => {
      try {
        await action();
      } catch (error) {
        onFailure?.();
        setStatus(String(error));
      }
    };
    void run();
  };
  const transport = createTransportController({
    song,
    prefs,
    muted,
    channel,
    channelIndex,
    bar,
    octave,
    activeScale,
    dialogOpen: () => dialog() !== null,
    history,
    multiplayerClient,
    multiplayer,
    editorLocked,
    notify,
    launch,
    followBar: (nextBar) => {
      setCurrent((c) => ({ ...c, bar: nextBar }));
      const range = gridSelection();
      if (range && range.channelStart === range.channelEnd && range.barStart === range.barEnd) {
        setGridSelection(cellBounds(channelIndex(), nextBar));
      }
    },
    selectBar: (nextBar) => {
      // eslint-disable-next-line @typescript-eslint/no-use-before-define -- Called after transport and selection are initialized.
      select(channelIndex(), nextBar);
    },
    clearSelection,
    recordAt: (startBar) => {
      setCurrent({ channel: channelIndex(), bar: startBar });
    },
    focusEditor: () => {
      editor?.focus();
    },
    focusStopButton: () => {
      stopButton?.focus();
    },
  });
  const {
    playing,
    position,
    recording,
    disabled,
    held,
    readPlayhead,
    togglePlay,
    seek,
    pauseForDialog,
    resumeAfterDialog,
    detachEngineForExport,
    audition,
    liveOn,
    liveOff,
    startRecording,
    stopRecording,
    releaseAllOnBlur,
    resetPlayback,
  } = transport;
  const editorState = createMemo(() => ({
    song: song(),
    prefs: prefs(),
    channelIndex: channelIndex(),
    bar: bar(),
    dialog: dialog(),
    recording: recording(),
    playing: playing(),
    position: position(),
    channel: channel(),
  }));
  const committedPattern = createMemo(() => {
    revision();
    const track = history.committedSong.channels.find((entry) => entry.id === channel().id);
    return track?.patterns[track.cells[bar()] ?? 0] ?? null;
  });
  const canUndo = createMemo(() => {
    revision();
    return history.canUndo;
  });
  const canRedo = createMemo(() => {
    revision();
    return history.canRedo;
  });
  const captureContext = (): {
    current: CellPosition;
    time: TimeSelection | null;
    instrument: number;
  } => ({
    current: current(),
    time: time(),
    instrument: instrument(),
  });
  // Preserve a corrupt stored song until the user makes an edit.
  let submittedSave = initial.error ? { song: history.song } : null;
  const persistence = new DeferredTask();
  const persistSession = async (snapshot: Song): Promise<void> => {
    if (submittedSave?.song === snapshot) {
      return;
    }
    const attempt = { song: snapshot };
    submittedSave = attempt;
    const saved = await storage.saveStoredSession(snapshot);
    if (!saved && submittedSave === attempt) {
      submittedSave = null;
      setStatus(
        "Browser storage is unavailable; export a file or copy a song URL to keep your work.",
      );
    }
  };
  const playControl = createMemo(() => {
    if (playing()) {
      return { label: "Pause", title: "Pause the song", icon: "player-pause" } as const;
    }
    return { label: "Play", title: "Play the song", icon: "player-play" } as const;
  });
  const edit = (
    recipe: SongRecipe,
    reads?: EditPath[],
    { suppressNoteEffects = false } = {},
  ): void => {
    if (editorLocked()) {
      return;
    }
    try {
      if (history.execute(recipe, reads) && suppressNoteEffects) {
        songsWithoutNoteEffects.add(history.song);
      }
    } catch (error) {
      setStatus(String(error));
    }
  };
  const persistPreferences = async (next: Preferences): Promise<void> => {
    const saved = await savePreferences(next);
    if (!saved && prefs() === next) {
      setStatus("Browser storage is unavailable; preferences last for this session.");
    }
  };
  const pref = <K extends keyof Preferences>(key: K, value: Preferences[K]): void => {
    const next = { ...prefs(), [key]: value };
    setPrefs(next);
    void persistPreferences(next);
  };
  const resetView = (): void => {
    setMuted(new Set<string>());
    setCurrent({
      channel: 0,
      bar: 0,
    });
    clearSelection();
    setInstrument(0);
    resetPlayback();
  };
  const extend = (t: number, b: number): void => {
    setGridSelection(
      {
        channelStart: Math.min(channelIndex(), t),
        channelEnd: Math.max(channelIndex(), t),
        barStart: Math.min(bar(), b),
        barEnd: Math.max(bar(), b),
      },
      { channel: t, bar: b },
    );
  };
  const select = (t: number, b: number, extendSelection = false): void => {
    if (editorState().recording !== "off") {
      return;
    }
    if (extendSelection) {
      extend(t, b);
      return;
    }
    audition(null);
    setCurrent({
      channel: t,
      bar: b,
    });
    setInstrument(0);
    setGridSelection(cellBounds(t, b));
  };
  const open = (next: Dialog): void => {
    if (recording() !== "off") {
      return;
    }
    if (next !== "preferences" && next !== "help" && next !== "multiplayer") {
      pauseForDialog();
    }
    setDialog(next);
  };
  const closeDialog = (resumePlayback: boolean): void => {
    setAssetDialogMessage("");
    setDialog(null);
    resumeAfterDialog(resumePlayback);
  };
  const close = (): void => {
    closeDialog(true);
  };
  const showAssetDialog = (view: "assets" | "favorites"): void => {
    setAssetDialogMessage("");
    setDialog(view);
  };
  const dismissDialog = (): void => {
    if (dialog() === "favorites") {
      showAssetDialog("assets");
    } else {
      close();
    }
  };
  const copyClipboard = (
    value: Instrument | ops.PatternClipboard,
    kind: "instrument" | "pattern",
  ): void => {
    launch(async () => {
      if (!(await storage.saveClipboard(value, kind))) {
        notify("Clipboard is available for this session; browser storage is unavailable.");
      }
    });
  };
  const pasteClipboard = <T,>(
    pending: Promise<T | null>,
    apply: (draft: Song, data: T) => void,
  ): void => {
    const currentSong = history.song;
    launch(async () => {
      const data = await pending;
      // The destination indexes describe the song at the time of the paste command.
      if (data !== null && history.song === currentSong && !disabled()) {
        edit((draft) => {
          apply(draft, data);
        });
      }
    });
  };
  let songFileInput: HTMLInputElement | null = null;
  const importSong = async (file: File): Promise<void> => {
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      history.replace(
        /\.midi?$/iu.test(file.name) ? importMidi(bytes) : storage.parseSongBytes(bytes),
      );
      resetView();
    } catch (error) {
      setStatus(`Import failed: ${String(error)}`);
    } finally {
      resumeAfterDialog();
    }
  };
  const { mute, copyInstrument, pasteInstrument, editSelection, command } = createEditorCommands({
    notify,
    song,
    selection,
    setMuted,
    setStatus,
    setCopyUrl,
    open,
    openSongFile: () => {
      pauseForDialog();
      songFileInput?.click();
    },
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
    // The dialog resets its offset whenever it opens.
    setOffset: (value) => (typeof value === "function" ? value(0) : value),
    focusEditor: () => editor?.focus(),
  });
  const followReconciledChannel = (next: Song): void => {
    const previous = song().channels;
    if (
      previous.length === next.channels.length &&
      previous.every((entry, index) => entry.id === next.channels[index]?.id)
    ) {
      return;
    }
    const nextIndex = (index: number): number =>
      next.channels.findIndex((entry) => entry.id === previous[index]?.id);
    const index = nextIndex(channelIndex());
    if (index === -1) {
      setCurrent((cell) => ({
        ...cell,
        channel: Math.min(channelIndex(), next.channels.length - 1),
      }));
      clearSelection();
      setInstrument(0);
      return;
    }
    setCurrent((cell) => ({ ...cell, channel: index }));
    const bounds = gridSelection();
    const range = selectedRange();
    if (bounds && range?.kind === "grid") {
      const rows = previous
        .slice(bounds.channelStart, bounds.channelEnd + 1)
        .map((_, offset) => nextIndex(bounds.channelStart + offset));
      const channelStart = Math.min(...rows);
      const channelEnd = Math.max(...rows);
      const end = nextIndex(range.end.channel);
      if (channelStart < 0 || end < 0 || channelEnd - channelStart + 1 !== rows.length) {
        clearSelection();
      } else {
        setGridSelection({ ...bounds, channelStart, channelEnd }, { ...range.end, channel: end });
      }
    }
  };
  onMount(() => {
    let disposed = false;
    onCleanup(() => {
      disposed = true;
    });
    onCleanup(
      history.subscribe(() => {
        // BrowserHistory finishes updating its navigation metadata after notifying.
        // Publish the complete edit together once the current command has finished.
        queueMicrotask(() => {
          if (!disposed) {
            batch(() => {
              const next = history.song;
              if (reconciled) {
                reconciled = false;
                followReconciledChannel(next);
              }
              setSong(next);
              setRevision((value) => value + 1);
            });
          }
        });
      }),
    );
  });
  onMount(() => {
    history.setContextHandlers(
      () => captureContext(),
      (context) => {
        batch(() => {
          setCurrent(context.current);
          setSelectedRange(context.time ? { kind: "time", time: context.time } : null);
          setInstrument(context.instrument);
        });
      },
    );
  });
  createEffect(
    on([song, revision], () => {
      history.updateContext();
    }),
  );
  createEffect(
    on([song, revision], () => {
      if (!history.isPreview) {
        const committedSong = song();
        persistence.schedule(() => {
          void persistSession(committedSong);
        });
      }
    }),
  );
  createEffect(
    on(
      createMemo(() => prefs().songInUrl),
      () => {
        history.setSongInURL(prefs().songInUrl);
      },
    ),
  );
  onMount(() => {
    const flush = (): void => {
      persistence.flush();
    };
    const hidden = (): void => {
      if (document.visibilityState === "hidden") {
        flush();
      }
    };
    globalThis.addEventListener("pagehide", flush);
    document.addEventListener("visibilitychange", hidden);
    onCleanup((): void => {
      flush();
      globalThis.removeEventListener("pagehide", flush);
      document.removeEventListener("visibilitychange", hidden);
    });
  });
  onMount(() => {
    onCleanup(
      history.connect(() => {
        resetView();
      }, notify),
    );
  });
  attachKeyboardShortcuts({
    editorState,
    editorLocked,
    history,
    focusEditor: () => editor?.focus({ preventScroll: true }),
    pointer: () => pointer,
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
  });
  onMount(() => {
    const focusEditor = (event: PointerEvent): void => {
      history.clearPreviewInterruption();
      if (
        event.target instanceof Element &&
        event.target.closest(".pattern-region,.channel-region")
      ) {
        editor?.focus({
          preventScroll: true,
        });
        if (event.target.closest("button") && !event.target.closest(".pattern-header")) {
          event.preventDefault();
        }
      }
    };
    editor?.addEventListener("pointerdown", focusEditor, true);
    onCleanup(() => {
      editor?.removeEventListener("pointerdown", focusEditor, true);
    });
  });
  return (
    <main
      ref={(element) => {
        editor = element;
      }}
      tabIndex={-1}
      class={`editor layout-${prefs().layout} ${disabled() ? "is-recording" : ""}`}
      style={editorColors(song().channels, channelIndex())}
      aria-label="SlopeMP music editor"
    >
      <div class="workspace" inert={editorLocked()}>
        {channel().kind === "track" ? (
          <PatternEditor
            song={song()}
            channel={channel()}
            bar={bar()}
            committedPattern={committedPattern()}
            suppressEditEffects={songsWithoutNoteEffects.has(song())}
            scale={activeScale()}
            allowOutsideScale={prefs().allowOutsideScale}
            leftAlignPiano={prefs().leftAlignPiano}
            disabled={disabled() || trackLocked()}
            playhead={playing() ? readPlayhead : null}
            selection={time()}
            onSelection={selectTime}
            onOctave={(value) => {
              if (value !== octave()) {
                edit((draft) => {
                  required(draft.channels[channelIndex()]).octave = value;
                });
              }
            }}
            onZoom={(n) => {
              edit((draft) => {
                required(draft.channels[channelIndex()]).octaves = n;
              });
            }}
            onAudition={(pitch) => {
              audition(pitch);
            }}
            onPreviewNote={(pitch) => {
              audition(pitch, true);
            }}
            onPointerBeat={(beat) => {
              pointer =
                beat === null
                  ? null
                  : {
                      bar: bar(),
                      beat,
                    };
            }}
            onGesture={(notes, phase) => {
              try {
                if (phase === "cancel") {
                  history.cancelPreview();
                } else if (notes) {
                  const reads: EditPath[] = [
                    ["channels", { id: channel().id }, "cells", bar()],
                    ["key"],
                    ["rhythm"],
                    ["beatsPerBar"],
                  ];
                  const change: SongRecipe = (draft) => {
                    ops.ensurePattern(draft, channelIndex(), bar()).notes = notes;
                  };
                  if (phase === "preview") {
                    history.previewPatternNotes(channelIndex(), bar(), notes, change, reads);
                  } else {
                    edit(change, reads);
                  }
                } else {
                  history.commitPreview();
                }
              } catch (error) {
                history.cancelPreview();
                setStatus(String(error));
              }
            }}
          />
        ) : (
          <section class="pattern-region automation-region" inert={trackLocked()}>
            <AutomationPanel
              copiedEffect={copiedEffect()}
              onCopyEffect={copyEffect}
              channel={channel()}
              song={song()}
              bar={bar()}
              onPreview={(recipe) => {
                if (!recipe) {
                  history.cancelPreview();
                } else {
                  history.previewChannel(channelIndex(), recipe);
                }
              }}
              onEdit={(recipe) => {
                edit((s) => {
                  const ch = s.channels[channelIndex()];
                  if (!ch) {
                    return;
                  }
                  recipe(ch);
                  const capacity = Math.max(
                    s.patternCount,
                    ...Object.keys(ch.patterns).map(Number),
                  );
                  if (capacity > s.patternCount) {
                    ops.setPatternCount(s, capacity);
                  }
                });
              }}
            />
          </section>
        )}
        <aside class="settings-area">
          <fieldset disabled={disabled()} class="instrument-settings" inert={trackLocked()}>
            <DrawingLock.Provider
              value={{ acquire: acquireDrawingLock, interrupted: editorLocked }}
            >
              <InstrumentPanel
                copiedEffect={copiedEffect()}
                onCopyEffect={copyEffect}
                assets={assets()}
                channel={channel()}
                selectedInstrument={selectedInstrumentIndex()}
                onSelectInstrument={(value) => {
                  setInstrument(value);
                }}
                onCopyInstrument={copyInstrument}
                onPasteInstrument={pasteInstrument}
                onEdit={(recipe) => {
                  const scope = drawingScope();
                  if (scope) {
                    history.cancelPreview();
                    const source = history.committedSong;
                    const draft = clone(source);
                    const ch = draft.channels[channelIndex()];
                    if (ch) {
                      recipe(ch);
                      try {
                        history.commit(createTransaction(source, draft), scope);
                      } catch (error) {
                        notify(String(error));
                      }
                    }
                  } else {
                    edit((s) => {
                      const ch = s.channels[channelIndex()];
                      if (ch) {
                        recipe(ch);
                      }
                    });
                  }
                }}
                onPreviewInstrument={(instrumentIndex, recipe) => {
                  if (!recipe) {
                    history.cancelPreview();
                  } else {
                    history.previewInstrument(channelIndex(), instrumentIndex, recipe);
                  }
                }}
                onAddAssets={() => {
                  open("assets");
                }}
                onDialogChange={(opened) => {
                  if (opened) {
                    pauseForDialog();
                  } else {
                    resumeAfterDialog();
                    editor?.focus();
                  }
                }}
              />
            </DrawingLock.Provider>
          </fieldset>
          <SongSidebar
            playing={playing()}
            disabled={disabled()}
            playControl={playControl()}
            recording={recording()}
            position={position()}
            canUndo={canUndo()}
            canRedo={canRedo()}
            song={song()}
            committedSong={history.song}
            stopButtonRef={(element) => {
              stopButton = element;
            }}
            togglePlay={togglePlay}
            stopRecording={stopRecording}
            startRecording={startRecording}
            seek={seek}
            command={command}
            open={open}
            edit={edit}
            onPreviewTempo={(value) => {
              if (value === null) {
                history.cancelPreview();
              } else {
                history.previewFields({ tempo: value });
              }
            }}
            onCommitTempo={() => {
              history.commitPreview();
            }}
          />
        </aside>
      </div>
      <ChannelEditor
        onChannelCount={(kind, count) => {
          clearSelection();
          edit((s) => {
            ops.setChannelCount(s, kind, count);
          });
        }}
        song={song()}
        channel={channelIndex()}
        bar={bar()}
        selection={gridSelection()}
        muted={muted()}
        playhead={playing() ? readPlayhead : null}
        disabled={disabled() || editorLocked()}
        editors={multiplayer().editors}
        localEditor={multiplayer().editorId}
        onSelect={select}
        onRectangle={extend}
        onAssign={(delta) => {
          editSelection((s, target) => {
            ops.assignPattern(
              s,
              target,
              ((channel().cells[bar()] ?? 0) + delta + s.patternCount + 1) % (s.patternCount + 1),
            );
          });
        }}
        onMute={(i) => {
          setMuted((previous) => {
            const next = new Set(previous);
            const { id } = required(song().channels[i]);
            if (next.has(id)) {
              next.delete(id);
            } else {
              next.add(id);
            }
            return next;
          });
        }}
        onLoop={(start, end, phase) => {
          if (phase === "preview") {
            history.previewFields({ loopStart: start, loopEnd: end });
          } else if (phase === "commit") {
            history.commitPreview();
          } else {
            history.cancelPreview();
          }
        }}
        onPointerBar={(b) => {
          pointer =
            b === null
              ? null
              : {
                  bar: Math.floor(b),
                  beat: (b % 1) * song().beatsPerBar,
                };
        }}
      />
      {multiplayer().status !== "offline" ? (
        <button
          type="button"
          class="control multiplayer-status"
          aria-label={`Multiplayer: ${connectionLabel(multiplayer())}`}
          title={multiplayer().address ?? "Multiplayer"}
          onClick={() => {
            open("multiplayer");
          }}
        >
          <Icon name="users" />
        </button>
      ) : null}
      {status() ? (
        <output class="status">
          <span>{status()}</span>
          <button
            type="button"
            class="control small"
            onClick={() => {
              setStatus("");
            }}
            aria-label="Dismiss message"
            title="Hide this message"
          >
            <Icon name="x" />
          </button>
        </output>
      ) : null}
      <input
        ref={(input) => {
          songFileInput = input;
        }}
        hidden
        aria-label="Song file"
        type="file"
        accept=".slopemp,.mid,.midi"
        onCancel={() => {
          resumeAfterDialog();
        }}
        onChange={(event) => {
          const file = event.currentTarget.files?.[0];
          event.currentTarget.value = "";
          if (file) {
            void importSong(file);
          }
        }}
      />
      <AppDialogs
        dialog={dialog()}
        song={song}
        prefs={prefs}
        activeScale={activeScale}
        muted={muted}
        octave={octave}
        disabled={disabled}
        multiplayer={multiplayer}
        startMultiplayer={startMultiplayer}
        disconnectMultiplayer={disconnectMultiplayer}
        assets={assets}
        favorites={favorites}
        assetDialogOpen={assetDialogOpen}
        assetDialogMessage={assetDialogMessage}
        changeFavorites={changeFavorites}
        notifyAssets={notifyAssets}
        installLoadedAssets={installLoadedAssets}
        resourceLoads={resourceLoads}
        copyUrl={copyUrl}
        edit={edit}
        pref={pref}
        close={close}
        finishExport={closeDialog}
        dismissDialog={dismissDialog}
        showAssetDialog={showAssetDialog}
        setStatus={(message) => {
          setStatus(message);
        }}
        detachEngineForExport={detachEngineForExport}
        focusEditor={() => editor?.focus()}
      />
    </main>
  );
};
