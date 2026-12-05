import { expect, spyOn, test } from "bun:test";

import {
  applyTransportCommand,
  clampBar,
  clampSeekBeat,
  configureRenderer,
  rendererPosition,
  updateLiveAuditions,
  updateTrackConfig,
} from "../../src/audio-transport";
import type { TrackPoolConfig, TransportCommand } from "../../src/audio-transport";
import { createSong, required } from "../../src/model";
import { SongRenderer } from "../../src/song-renderer";

test("clamps bar and beat including non-finite values", () => {
  expect([clampBar(Number.NaN, 4), clampBar(-1, 4), clampBar(9, 4), clampBar(1.9, 4)]).toEqual([
    0, 0, 3, 1,
  ]);
  expect([clampSeekBeat(Number.NaN, 4), clampSeekBeat(-1, 4), clampSeekBeat(9, 4)]).toEqual([
    0,
    0,
    4 - 1 / 24,
  ]);
});

test("applies transport commands and synchronizes only transport changes", () => {
  const song = createSong();
  const channel = required(song.channels[0]);
  const renderer = new SongRenderer(song, 8000, 0);
  const clock = renderer.transportClock;
  const sync = spyOn(renderer, "synchronizeClock");
  const audition = spyOn(renderer, "audition");
  const release = spyOn(renderer, "release");
  const releaseAll = spyOn(renderer, "releaseAll");
  const commands: TransportCommand[] = [
    { type: "song", song },
    { type: "play", bar: 1, recording: true, generation: 1 },
    { type: "pause", bar: 0, generation: 2 },
    { type: "seek", bar: 0, beat: 99, generation: 3 },
    { type: "muted", muted: [channel.id] },
    { type: "audition", channelId: channel.id, pitch: 60 },
    { type: "release", pitch: 60 },
    { type: "releaseAll" },
  ];
  for (const command of commands) {
    const before = sync.mock.calls.length;
    applyTransportCommand(renderer, command, { clock });
    expect(sync.mock.calls.length - before).toBe(
      ["song", "play", "pause", "seek"].includes(command.type) ? 1 : 0,
    );
  }
  expect(audition).not.toHaveBeenCalled();
  expect(release).not.toHaveBeenCalled();
  expect(releaseAll).toHaveBeenCalledTimes(1);
  expect(renderer.muted).toEqual(new Set([channel.id]));
  applyTransportCommand(renderer, { type: "seek", bar: 0, beat: 99, generation: 3 });
  expect(renderer.beat).toBe(song.beatsPerBar - 1 / 24);
  applyTransportCommand(
    renderer,
    { type: "audition", channelId: channel.id, pitch: 60 },
    { channelId: channel.id },
  );
  applyTransportCommand(
    renderer,
    { type: "audition", channelId: "other", pitch: 61 },
    { channelId: channel.id },
  );
  applyTransportCommand(renderer, { type: "release", pitch: 60 }, { channelId: channel.id });
  applyTransportCommand(renderer, { type: "releaseAll" }, { channelId: channel.id });
  expect(audition).toHaveBeenCalledWith(channel, 60);
  expect(release).toHaveBeenCalledTimes(2);
  expect(releaseAll).toHaveBeenCalledTimes(2);
  const before = sync.mock.calls.length;
  applyTransportCommand(renderer, { type: "play", bar: 0, recording: false, generation: 4 });
  expect(sync.mock.calls.length).toBe(before);
});

test("initializes renderers and updates track configuration and auditions", () => {
  const song = createSong();
  const renderer = new SongRenderer(song, 8000, 0);
  const clock = renderer.transportClock;
  configureRenderer(renderer, { beat: 2, playing: true, recording: true, muted: ["one"], clock });
  expect(rendererPosition(renderer)).toEqual({
    bar: renderer.bar,
    beat: renderer.beat,
    clock: renderer.transportClock,
  });
  expect(renderer.playing).toBe(true);
  expect(renderer.recording).toBe(true);
  expect(renderer.muted).toEqual(new Set(["one"]));
  const config: TrackPoolConfig = {
    song,
    sampleRate: 8000,
    bar: 0,
    beat: 0,
    playing: false,
    recording: false,
    muted: [],
    threadCount: 1,
  };
  const nextSong = createSong();
  updateTrackConfig(config, { type: "song", song: nextSong });
  updateTrackConfig(config, { type: "play", bar: 0, recording: true, generation: 1 });
  updateTrackConfig(config, { type: "muted", muted: ["one"] });
  expect([config.song, config.playing, config.recording, config.muted]).toEqual([
    nextSong,
    true,
    true,
    ["one"],
  ]);
  updateTrackConfig(config, { type: "pause", bar: 0, generation: 2 });
  expect(config.playing).toBe(false);
  const live = new Map<number, string>();
  updateLiveAuditions(live, { type: "audition", channelId: "one", pitch: 60 });
  expect(live.get(60)).toBe("one");
  updateLiveAuditions(live, { type: "release", pitch: 60 });
  expect(live.size).toBe(0);
  for (const command of [
    { type: "pause", bar: 0, generation: 1 },
    { type: "releaseAll" },
  ] satisfies TransportCommand[]) {
    live.set(60, "one");
    updateLiveAuditions(live, command);
    expect(live.size).toBe(0);
  }
});
