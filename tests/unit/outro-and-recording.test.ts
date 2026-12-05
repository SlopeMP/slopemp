import { expect, test } from "bun:test";

import { AudioEngine, SongRenderer } from "../../src/audio";
import { createInstrument } from "../../src/instruments";
import { clone, createChannel, createNote, createSong, required } from "../../src/model";
import type { Song } from "../../src/model";

const makeSong = (type: string): Song => {
  const song = createSong();
  song.tempo = 150;
  song.beatsPerBar = 1;
  song.barCount = 4;
  song.loopStart = 0;
  song.loopEnd = 2;
  const channel = required(song.channels[0]);
  song.channels = [channel];
  channel.cells = [1, 2, 3, 4];
  channel.instruments = [{ ...createInstrument(type), release: -0.1 }];
  for (let bar = 0; bar < 4; bar++) {
    const note = createNote(0, 1, bar < 2 ? 36 + bar * 12 : 60);
    note.continues = bar === 3;
    required(channel.patterns[bar + 1]).notes = [note];
  }
  return song;
};

for (const type of ["Custom chip wave", "chip wave"]) {
  test(`outro tied bars play in order for ${type}`, (): void => {
    const song = makeSong(type);
    const outro = new SongRenderer(song, 8000, 2);
    const expected = new SongRenderer(song, 8000, 0, [2, 3]);
    for (let frame = 0; frame < 6300; frame++) {
      expect(outro.sample()[0]).toBeCloseTo(expected.sample()[0], 6);
    }
    expect(outro.bar).toBe(3);
    for (let frame = 0; frame < 101; frame++) {
      outro.sample();
    }
    expect(outro.bar).toBe(0);
    const loop = new SongRenderer(song, 8000, 1);
    for (let frame = 0; frame < 3200; frame++) {
      loop.sample();
    }
    expect(loop.bar).toBe(0);
  });
}

test("recording keeps native and FM tracks aligned beyond the loop and silent beyond the song", (): void => {
  const song = makeSong("chip wave");
  const fm = createChannel("track", 2, song.patternCount);
  fm.cells = [1, 2, 3, 4];
  fm.instruments = [createInstrument("FM (n-op)")];
  for (let bar = 0; bar < 4; bar++) {
    required(fm.patterns[bar + 1]).notes = [createNote(0, 1, 48 + bar)];
  }
  song.channels.push(fm);
  const referenceSong = clone(song);
  referenceSong.loopEnd = referenceSong.barCount;
  const recording = new SongRenderer(song, 8000);
  recording.recording = true;
  const reference = new SongRenderer(referenceSong, 8000);
  for (let frame = 0; frame < 12_800; frame++) {
    expect(recording.sample()[0]).toBeCloseTo(reference.sample()[0], 6);
  }
  expect(recording.bar).toBe(4);
  let peak = 0;
  for (let frame = 0; frame < 3200; frame++) {
    const sample = recording.sample();
    if (frame > 1200) {
      peak = Math.max(peak, Math.abs(sample[0]));
    }
  }
  expect(recording.bar).toBe(5);
  expect(peak).toBeLessThan(0.00001);
});

test("pause clamps a recording position beyond the song", (): void => {
  const song = makeSong("chip wave");
  const engine = new AudioEngine(song);
  Object.defineProperty(engine, "playhead", { value: 5.5 });
  engine.pause();
  expect(engine.bar).toBe(3);
  expect(engine.beat).toBe(0);
});

test("next-bar automation visits subsequent outro bars", (): void => {
  const song = makeSong("chip wave");
  const automation = createChannel("automation", 2, song.patternCount);
  automation.cells = [0, 0, 1, 0];
  required(automation.patterns[1]).lanes = [
    {
      id: "jump",
      target: "nextBar",
      enabled: true,
      interpolation: "hold",
      points: [{ time: 0.5, value: 1 }],
    },
  ];
  song.channels.push(automation);
  const renderer = new SongRenderer(song, 8000, 2);
  for (let frame = 0; frame < 1700; frame++) {
    renderer.sample();
  }
  expect(renderer.bar).toBe(3);
  for (let frame = 0; frame < 3000; frame++) {
    renderer.sample();
  }
  expect(renderer.bar).toBe(3);
});
