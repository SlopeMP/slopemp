import { clamp } from "./audio-math";
import type { AudioResourceUpdate } from "./audio-resources";
import type { Song } from "./model";
import type { AudioBlock } from "./playback-clock";
import type { RendererClock, SongRenderer } from "./song-renderer";

// lib.dom does not declare the dedicated worker global.
declare const DedicatedWorkerGlobalScope: typeof EventTarget;
export const isDedicatedWorker = (): boolean =>
  typeof DedicatedWorkerGlobalScope !== "undefined" &&
  globalThis instanceof DedicatedWorkerGlobalScope;

export type AudioState = {
  bar: number;
  beat: number;
  playing: boolean;
};

export type AudioCommand =
  | {
      type: "init";
      song: Song;
      sampleRate: number;
      threadCount: number;
      bar: number;
      beat: number;
      playing: boolean;
      recording: boolean;
      muted: string[];
      volume: number;
      output: SharedArrayBuffer;
      generation: number;
    }
  | { type: "audition"; channelId: string; pitch: number }
  | { type: "muted"; muted: string[] }
  | { type: "pause"; bar: number; generation: number }
  | { type: "play"; bar: number; recording: boolean; generation: number }
  | { type: "release"; pitch: number }
  | { type: "releaseAll" }
  | { type: "resource"; update: AudioResourceUpdate }
  | { type: "seek"; bar: number; beat: number; generation: number }
  | { type: "song"; song: Song }
  | { type: "threads"; threadCount: number }
  | { type: "volume"; volume: number };

export type AudioReply =
  | {
      type: "block";
      generation: number;
      block: AudioBlock;
      state: AudioState;
    }
  | { type: "consumed"; generation: number; id: number; time: number }
  | { type: "error"; message: string }
  | { type: "ready" };

export type StereoBlock = { left: Float32Array; right: Float32Array };
export type TrackStem = StereoBlock & { channelId: string };
export type TrackPosition = { bar: number; beat: number; clock?: RendererClock };
export type TrackPoolConfig = TrackPosition & {
  song: Song;
  sampleRate: number;
  playing: boolean;
  recording: boolean;
  muted: string[];
  threadCount: number;
  sequence?: number[];
};
export type TrackOutputConfig = {
  buffer: ArrayBuffer | SharedArrayBuffer;
  frames: number;
  trackIds: readonly string[];
};
export type TrackUpdate = Exclude<AudioCommand, { type: "init" | "threads" | "volume" }>;
export type TransportCommand = Exclude<TrackUpdate, { type: "resource" }>;
export type TransportCommandOptions = {
  channelId?: string | undefined;
  clock?: RendererClock | undefined;
};
export type RendererInitState = {
  beat: number;
  playing: boolean;
  recording: boolean;
  muted: readonly string[];
  clock?: RendererClock | undefined;
};

export const clampBar = (bar: number, barCount: number): number =>
  clamp(Math.floor(bar), 0, barCount - 1);
export const clampSeekBeat = (beat: number, beatsPerBar: number): number =>
  clamp(beat, 0, beatsPerBar - 1 / 24);
export const isClockSyncCommand = (command: TransportCommand): boolean =>
  command.type === "song" ||
  command.type === "play" ||
  command.type === "pause" ||
  command.type === "seek";
export const rendererPosition = (renderer: SongRenderer): TrackPosition => ({
  bar: renderer.bar,
  beat: renderer.beat,
  clock: renderer.transportClock,
});
export const configureRenderer = (renderer: SongRenderer, state: RendererInitState): void => {
  renderer.beat = state.beat;
  if (state.clock) {
    renderer.synchronizeClock(state.clock);
  }
  renderer.playing = state.playing;
  renderer.recording = state.recording;
  renderer.muted = new Set(state.muted);
};
export const updateTrackConfig = (config: TrackPoolConfig, command: TrackUpdate): void => {
  if (command.type === "song") {
    config.song = command.song;
  } else if (command.type === "play") {
    config.playing = true;
    config.recording = command.recording;
  } else if (command.type === "pause") {
    config.playing = false;
  } else if (command.type === "muted") {
    config.muted = command.muted;
  }
};
export const updateLiveAuditions = (live: Map<number, string>, command: TransportCommand): void => {
  if (command.type === "audition") {
    live.set(command.pitch, command.channelId);
  } else if (command.type === "release") {
    live.delete(command.pitch);
  } else if (command.type === "pause" || command.type === "releaseAll") {
    live.clear();
  }
};
export const applyTransportCommand = (
  renderer: SongRenderer,
  command: TransportCommand,
  options: TransportCommandOptions = {},
): void => {
  switch (command.type) {
    case "song": {
      renderer.song = command.song;
      if (renderer.bar >= command.song.barCount) {
        renderer.seek(command.song.barCount - 1);
      }
      break;
    }
    case "play": {
      renderer.seek(command.bar);
      renderer.recording = command.recording;
      renderer.playing = true;
      break;
    }
    case "pause": {
      renderer.playing = false;
      renderer.releaseAll();
      renderer.seek(command.bar);
      break;
    }
    case "seek": {
      renderer.seek(command.bar);
      renderer.beat = clampSeekBeat(command.beat, renderer.song.beatsPerBar);
      break;
    }
    case "muted": {
      renderer.muted = new Set(command.muted);
      break;
    }
    case "audition": {
      if (options.channelId !== undefined) {
        if (command.channelId === options.channelId) {
          const channel = renderer.song.channels.find((item) => item.id === options.channelId);
          if (channel) {
            renderer.audition(channel, command.pitch);
          }
        } else {
          renderer.release(command.pitch);
        }
      }
      break;
    }
    case "release": {
      if (options.channelId !== undefined) {
        renderer.release(command.pitch);
      }
      break;
    }
    case "releaseAll": {
      if (options.channelId !== undefined) {
        renderer.releaseAll();
      }
      break;
    }
  }
  if (options.clock && isClockSyncCommand(command)) {
    renderer.synchronizeClock(options.clock);
  }
};
