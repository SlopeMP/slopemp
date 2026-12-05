import { describe, expect, test } from "bun:test";

import { evaluateLane } from "../../src/automation";
import { createNote, createSong, required, validateSong } from "../../src/model";
import type { AutomationLane, Song } from "../../src/model";
import { moveAllNotes } from "../../src/operations";

const lane = (interpolation: AutomationLane["interpolation"]): AutomationLane => ({
  id: interpolation,
  target: "tempo",
  interpolation,
  enabled: true,
  points: [
    { time: 0, value: 100 },
    { time: 2, value: 140 },
    { time: 6, value: 180 },
    { time: 8, value: 120 },
  ],
});
const setup = (lanes: AutomationLane[]): Song => {
  const song = createSong();
  const channel = required(song.channels[0]);
  channel.cells.fill(0);
  channel.cells[0] = 1;
  required(channel.patterns[1]).lanes = lanes;
  required(channel.patterns[1]).notes = [createNote(7, 8, 48)];
  return song;
};
const lanesAt = (song: Song, bar = 0): AutomationLane[] => {
  const channel = required(song.channels[0]);
  return required(channel.patterns[required(channel.cells[bar])]).lanes;
};

describe("moving automation lanes", (): void => {
  for (const interpolation of ["hold", "linear"] satisfies Array<AutomationLane["interpolation"]>) {
    for (const direction of [-1, 1]) {
      test(`${interpolation} repeated wraps ${direction} preserve the rotated curve`, (): void => {
        const original = lane(interpolation);
        const song = setup([original]);
        for (let step = 1; step <= 64; step++) {
          moveAllNotes(song, direction * 0.5, true);
          const moved = required(lanesAt(song)[0]);
          expect(lanesAt(song)).toHaveLength(1);
          expect(moved.id).toBe(original.id);
          expect(moved.points.length).toBeLessThan(40);
          for (let sample = 0; sample < 64; sample++) {
            const at = sample / 8;
            const source = (((at - step * direction * 0.5) % 8) + 8) % 8;
            expect(evaluateLane(moved, at)).toBeCloseTo(required(evaluateLane(original, source)));
          }
          validateSong(song);
        }
      });
    }
  }

  test("multiple source lanes retain metadata and full-bar wraps are identities", (): void => {
    const lanes = [
      lane("linear"),
      { ...lane("hold"), id: "volume", target: "volume", enabled: false, effectId: "effect" },
    ];
    const song = setup(lanes);
    moveAllNotes(song, 8, true);
    expect(lanesAt(song)).toEqual(lanes);
    moveAllNotes(song, -8, true);
    expect(lanesAt(song)).toEqual(lanes);
    moveAllNotes(song, 0.5, true);
    expect(lanesAt(song).map(({ points, ...metadata }) => metadata)).toEqual(
      lanes.map(({ points, ...metadata }) => metadata),
    );
    const pattern = required(required(song.channels[0]).patterns[1]);
    expect(pattern.notes.map(({ start, end }) => [start, end])).toEqual([
      [0, 0.5],
      [7.5, 8],
    ]);
    validateSong(song);
  });

  test("nextBar events rotate without synthesized boundary triggers", (): void => {
    const original = {
      ...lane("hold"),
      target: "nextBar",
      points: [
        { time: 0, value: 1 },
        { time: 7, value: 1 },
      ],
    };
    const song = setup([original]);
    for (let step = 0; step < 32; step++) {
      moveAllNotes(song, 0.5, true);
      expect(lanesAt(song)).toHaveLength(1);
      expect(required(lanesAt(song)[0]).points).toHaveLength(2);
    }
    expect(lanesAt(song)).toEqual([original]);
    validateSong(song);
  });

  test("non-wrapping shifts crop curves into adjacent bars", (): void => {
    const original = lane("linear");
    const song = setup([original]);
    moveAllNotes(song, 0.5, false);
    expect(lanesAt(song, 0)).toHaveLength(1);
    expect(lanesAt(song, 1)).toHaveLength(1);
    expect(evaluateLane(required(lanesAt(song, 0)[0]), 0)).toBeUndefined();
    expect(evaluateLane(required(lanesAt(song, 0)[0]), 7)).toBeCloseTo(
      required(evaluateLane(original, 6.5)),
    );
    expect(evaluateLane(required(lanesAt(song, 1)[0]), 0.25)).toBeCloseTo(
      required(evaluateLane(original, 7.75)),
    );
    expect(evaluateLane(required(lanesAt(song, 1)[0]), 0.75)).toBeUndefined();
    validateSong(song);
  });
});
