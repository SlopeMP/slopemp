import { createTransaction } from "@slopemp/song";
import type { EditorLockScope } from "@slopemp/song/protocol";
import { createEffect, createMemo, createSignal, on, onCleanup, onMount } from "solid-js";
import type { Accessor } from "solid-js";

import { AudioEngine } from "../audio";
import type { BrowserHistory } from "../browser-history";
import { createMetronome, PerformanceRecorder } from "../midi";
import type { Metronome } from "../midi";
import { MidiInput } from "../midi-input";
import type { Channel, Song } from "../model";
import type { MultiplayerClient, MultiplayerState } from "../multiplayer";
import type { Preferences } from "../preferences";

type TransportController = {
  playing: Accessor<boolean>;
  position: Accessor<{ bar: number; beat: number }>;
  recording: Accessor<"count-in" | "off" | "recording">;
  disabled: Accessor<boolean>;
  held: Map<string, number>;
  readPlayhead: () => number;
  togglePlay: () => void;
  seek: (value: number, beat?: number) => void;
  pauseForDialog: () => void;
  resumeAfterDialog: (resumePlayback?: boolean) => void;
  detachEngineForExport: () => Promise<void>;
  audition: (pitch: number | null, brief?: boolean) => void;
  liveOn: (pitch: number) => void;
  liveOff: (pitch: number) => void;
  startRecording: () => Promise<void>;
  stopRecording: () => void;
  releaseAllOnBlur: () => void;
  resetPlayback: () => void;
};
export const createTransportController = (options: {
  readonly song: Accessor<Song>;
  readonly prefs: Accessor<Preferences>;
  readonly muted: Accessor<Set<string>>;
  readonly channel: Accessor<Channel>;
  readonly channelIndex: Accessor<number>;
  readonly bar: Accessor<number>;
  readonly octave: Accessor<number>;
  readonly activeScale: Accessor<number[]>;
  readonly dialogOpen: Accessor<boolean>;
  readonly history: BrowserHistory;
  readonly multiplayerClient: MultiplayerClient;
  readonly multiplayer: Accessor<MultiplayerState>;
  readonly editorLocked: Accessor<boolean>;
  readonly notify: (message: string) => void;
  readonly launch: (action: () => Promise<unknown>, onFailure?: () => void) => void;
  readonly followBar: (bar: number) => void;
  readonly selectBar: (bar: number) => void;
  readonly clearSelection: () => void;
  readonly recordAt: (bar: number) => void;
  readonly focusEditor: () => void;
  readonly focusStopButton: () => void;
}): TransportController => {
  const {
    song,
    prefs,
    muted,
    channel,
    channelIndex,
    bar,
    octave,
    activeScale,
    history,
    multiplayerClient,
    multiplayer,
    editorLocked,
    notify,
    launch,
  } = options;
  const dialog = options.dialogOpen;
  const [playing, setPlaying] = createSignal(false);
  const [position, setPosition] = createSignal({
    bar: 0,
    beat: 0,
  });
  const [recording, setRecording] = createSignal<"count-in" | "off" | "recording">("off");
  let engine: AudioEngine | null = null;
  let disposed = false;
  const briefAuditionTimers = new Map<number, ReturnType<typeof setTimeout>>();
  const cancelBriefAudition = (pitch: number): void => {
    const timer = briefAuditionTimers.get(pitch);
    if (timer !== undefined) {
      clearTimeout(timer);
      briefAuditionTimers.delete(pitch);
    }
  };
  const clearBriefAuditions = (): void => {
    for (const timer of briefAuditionTimers.values()) {
      clearTimeout(timer);
    }
    briefAuditionTimers.clear();
  };
  const held = new Map<string, number>();
  let metronomeClock: {
    source: Metronome;
    lastBeat: number;
  } | null = null;
  let recordData: {
    recorder: PerformanceRecorder;
    timer: ReturnType<typeof setTimeout> | null;
    source: Song;
    lock: EditorLockScope | undefined;
  } | null = null;
  const [waitingForRecordingLock, setWaitingForRecordingLock] = createSignal(false);
  let resumeOnClose = false;
  const readPlayhead = (): number => engine?.playhead ?? 0;
  const disabled = createMemo(() => recording() !== "off");
  const updatePosition = (nextBar: number, beat: number): void => {
    if (!playing()) {
      return;
    }
    // Update the beat display and follow bars only when the clock advances.
    // The playheads read the audio clock at the display refresh rate.
    const previousPosition = position();
    if (
      nextBar !== previousPosition.bar ||
      Math.floor(beat) !== Math.floor(previousPosition.beat)
    ) {
      setPosition({
        bar: nextBar,
        beat,
      });
    }
    const clock = metronomeClock;
    const absolute = Math.floor(nextBar * song().beatsPerBar + beat);
    if (recording() === "recording" && prefs().metronome && clock && absolute !== clock.lastBeat) {
      clock.lastBeat = absolute;
      clock.source.click(Math.floor(beat) === 0);
    }
    // Follow bar transitions, allowing edits elsewhere until the next bar starts.
    if (prefs().autoFollow && recording() === "off" && nextBar !== previousPosition.bar) {
      options.followBar(nextBar);
    }
  };
  createEffect(
    on([bar, createMemo(() => prefs().autoFollow), playing, recording], () => {
      if (prefs().autoFollow && !playing() && recording() === "off") {
        engine?.seek(bar());
        setPosition({
          bar: bar(),
          beat: 0,
        });
      }
    }),
  );
  const audio = (): AudioEngine => {
    if (disposed) {
      throw new Error("App has been disposed.");
    }
    if (!engine) {
      const value = new AudioEngine(song());
      value.setThreadCount(prefs().audioThreads);
      value.setVolume(prefs().listeningVolume / 100);
      value.setMuted(muted());
      value.onPosition = updatePosition;
      value.onError = (error): void => {
        setPlaying(false);
        notify(String(error));
      };
      engine = value;
    }
    return engine;
  };
  const stopRecording = (): void => {
    clearBriefAuditions();
    const data = recordData;
    if (!data) {
      return;
    }
    if (data.timer !== null) {
      clearTimeout(data.timer);
    }
    const result = data.recorder.finish(engine?.absoluteBeat ?? 0);
    recordData = null;
    engine?.pause();
    engine?.releaseAll();
    held.clear();
    setPlaying(false);
    setRecording("off");
    try {
      const transaction = createTransaction(data.source, result);
      if (
        transaction.changes.length > 0 &&
        (editorLocked() || !history.commit(transaction, data.lock))
      ) {
        notify("The recording could not be committed.");
      }
    } catch (error) {
      notify(`Could not apply the recording. ${String(error)}`);
    } finally {
      if (data.lock) {
        multiplayerClient.releaseLock(data.lock);
      }
    }
    options.focusEditor();
  };
  const togglePlay = (): void => {
    if (recording() !== "off") {
      stopRecording();
      return;
    }
    if (playing()) {
      audio().pause();
      setPlaying(false);
      setPosition((p) => ({
        ...p,
        beat: 0,
      }));
    } else {
      const a = audio();
      a.setSong(song());
      a.setVolume(prefs().listeningVolume / 100);
      a.setMuted(muted());
      launch(
        async () => {
          await a.play(position().bar);
        },
        () => {
          setPlaying(false);
        },
      );
      setPlaying(true);
    }
  };
  const seek = (value: number, beat = 0): void => {
    const next = Math.max(0, Math.min(song().barCount - 1, value));
    audio().seek(next, beat);
    setPosition({
      bar: next,
      beat,
    });
    if (prefs().autoFollow) {
      options.selectBar(next);
    }
  };
  const audition = (pitch: number | null, brief = false): void => {
    if (pitch === null) {
      clearBriefAuditions();
      engine?.releaseAll();
      return;
    }
    if (recording() !== "off" && !brief) {
      return;
    }
    if (!brief || !playing()) {
      cancelBriefAudition(pitch);
      audio().setSong(song());
      audio().setVolume(prefs().listeningVolume / 100);
      launch(async () => {
        await audio().audition(channel(), pitch);
      });
      if (brief) {
        briefAuditionTimers.set(
          pitch,
          setTimeout(() => {
            briefAuditionTimers.delete(pitch);
            engine?.release(pitch);
          }, 160),
        );
      }
    }
  };
  const liveOn = (pitch: number): void => {
    const r = { channel: channel(), prefs: prefs(), recording: recording(), song: song() };
    if (
      r.channel.kind !== "track" ||
      (r.prefs.filterRecording && !activeScale().includes(pitch % 12))
    ) {
      return;
    }
    cancelBriefAudition(pitch);
    if (r.recording === "off") {
      audio().setSong(r.song);
    }
    audio().setVolume(r.prefs.listeningVolume / 100);
    launch(async () => {
      await audio().audition(r.channel, pitch);
    });
    if (recordData && r.recording === "recording") {
      recordData.recorder.noteOn(pitch, audio().absoluteBeat);
    }
  };
  const liveOff = (pitch: number): void => {
    engine?.release(pitch);
    if (recordData && engine) {
      recordData.recorder.noteOff(pitch, engine.absoluteBeat);
    }
  };
  const captureRecording = (lock?: EditorLockScope): void => {
    const startBar = position().bar;
    options.recordAt(startBar);
    options.clearSelection();
    audio().pause();
    setPlaying(false);
    history.cancelPreview();
    const source = history.committedSong;
    const data: NonNullable<typeof recordData> = {
      recorder: new PerformanceRecorder(source, channelIndex(), startBar, prefs().snapRecording),
      timer: null,
      source,
      lock,
    };
    recordData = data;
    const capture = (): void => {
      setRecording("recording");
      audio().setSong(song());
      launch(async () => {
        await audio().play(startBar, true);
        for (const pitch of held.values()) {
          data.recorder.noteOn(pitch, startBar * song().beatsPerBar);
        }
      }, stopRecording);
      setPlaying(true);
    };
    if (prefs().countIn) {
      setRecording("count-in");
      data.timer = setTimeout(capture, (song().beatsPerBar * 60_000) / song().tempo);
    } else {
      capture();
    }
    requestAnimationFrame(() => {
      options.focusStopButton();
    });
  };
  const startRecording = async (): Promise<void> => {
    if (
      dialog() ||
      channel().kind !== "track" ||
      recording() !== "off" ||
      editorLocked() ||
      waitingForRecordingLock()
    ) {
      return;
    }
    if (multiplayer().status !== "connected") {
      captureRecording();
      return;
    }
    const scope = { channelId: channel().id };
    setWaitingForRecordingLock(true);
    const granted = await multiplayerClient.acquireLock(scope);
    setWaitingForRecordingLock(false);
    if (!granted) {
      notify("This track is locked by another editor.");
    } else if (channel().id !== scope.channelId || dialog() || editorLocked()) {
      multiplayerClient.releaseLock(scope);
    } else {
      captureRecording(scope);
    }
  };
  createEffect(
    on(song, () => {
      engine?.setSong(song());
    }),
  );
  createEffect(
    on(
      createMemo(() => prefs().listeningVolume),
      () => {
        engine?.setVolume(prefs().listeningVolume / 100);
      },
    ),
  );
  createEffect(
    on(
      createMemo(() => prefs().audioThreads),
      () => {
        engine?.setThreadCount(prefs().audioThreads);
      },
    ),
  );
  createEffect(
    on(muted, () => {
      engine?.setMuted(muted());
    }),
  );
  onMount(() => {
    if (!Reflect.has(navigator, "mediaSession")) {
      return;
    }
    const session = navigator.mediaSession;
    const actions = {
      play: (): void => {
        if (!playing() && !disabled() && !dialog()) {
          togglePlay();
        }
      },
      pause: (): void => {
        if (playing()) {
          togglePlay();
        }
      },
    };
    const actionsList: ReadonlyArray<"pause" | "play"> = ["play", "pause"];
    for (const action of actionsList) {
      try {
        session.setActionHandler(action, actions[action]);
      } catch {
        // A browser can expose Media Session without supporting every action.
        continue;
      }
      onCleanup(() => {
        session.setActionHandler(action, null);
      });
    }
    createEffect(() => {
      session.playbackState = playing() ? "playing" : "paused";
    });
    onCleanup(() => {
      session.playbackState = "none";
    });
  });
  onCleanup(() => {
    disposed = true;
    if (recordData && recordData.timer !== null) {
      clearTimeout(recordData.timer);
    }
    recordData = null;
    clearBriefAuditions();
    const activeEngine = engine;
    engine = null;
    const closeEngine = async (): Promise<void> => {
      try {
        await activeEngine?.close();
      } catch {
        // Disposal is best-effort after the editor is gone.
      }
    };
    void closeEngine();
  });
  createEffect(
    on(
      [
        recording,
        createMemo(() => prefs().metronome),
        createMemo(() => song().tempo),
        createMemo(() => song().beatsPerBar),
      ],
      () => {
        if (recording() === "off" || (recording() === "recording" && !prefs().metronome)) {
          return;
        }
        const metronome = createMetronome();
        metronomeClock = {
          source: metronome,
          lastBeat: Math.floor(engine?.absoluteBeat ?? 0),
        };
        metronome.click(true);
        let count = 0;
        const timer =
          recording() === "count-in"
            ? setInterval(() => {
                count++;
                metronome.click(count % song().beatsPerBar === 0);
              }, 60_000 / song().tempo)
            : null;
        onCleanup((): void => {
          if (timer !== null) {
            clearInterval(timer);
          }
          metronomeClock = null;
          void metronome.close();
        });
      },
    ),
  );
  createEffect(
    on([createMemo(() => channel().id), createMemo(() => song().key), octave], () => {
      clearBriefAuditions();
      engine?.releaseAll();
      held.clear();
    }),
  );
  createEffect(
    on(
      createMemo(() => prefs().midi),
      () => {
        if (!prefs().midi) {
          return;
        }
        const input = new MidiInput(
          (pitch, down) => {
            if (down) {
              liveOn(pitch);
            } else {
              liveOff(pitch);
            }
          },
          () => song().key,
        );
        launch(async () => {
          await input.enable();
        });
        onCleanup((): void => {
          input.disable();
        });
      },
    ),
  );
  const pauseForDialog = (): void => {
    resumeOnClose = playing();
    if (playing()) {
      audio().pause();
      setPlaying(false);
    }
  };
  const resumeAfterDialog = (resumePlayback = true): void => {
    const shouldResume = resumePlayback && resumeOnClose;
    resumeOnClose = false;
    if (shouldResume) {
      launch(async () => {
        await audio().play(position().bar);
      });
      setPlaying(true);
    }
  };
  const detachEngineForExport = async (): Promise<void> => {
    const playback = engine;
    engine = null;
    await playback?.close();
  };
  const releaseAllOnBlur = (): void => {
    for (const pitch of held.values()) {
      liveOff(pitch);
    }
    held.clear();
    clearBriefAuditions();
    engine?.releaseAll();
  };
  const resetPlayback = (): void => {
    setPosition({ bar: 0, beat: 0 });
    engine?.pause();
    setPlaying(false);
  };
  return {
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
  };
};
