import { describe, expect, test } from "bun:test";

import { PlaybackClock } from "../../src/playback-clock";

const block = (
  id: number,
  start: number,
  end: number,
): Parameters<PlaybackClock["enqueue"]>[0] => ({
  id,
  start,
  end,
  duration: 0.1,
  loopStart: 1,
  loopEnd: 4,
});
describe("audible playback clock", () => {
  test("interpolates queued audio and stops advancing during an underrun", () => {
    const clock = new PlaybackClock();
    clock.enqueue(block(0, 0, 0.1));
    clock.enqueue(block(1, 0.1, 0.2));
    clock.consumed(0, 10);
    expect(clock.position(10.05)).toBeCloseTo(0.15);
    expect(clock.position(11)).toBe(0.2);
    clock.consumed(1, 10.1);
    clock.enqueue(block(2, 0.2, 0.3));
    expect(clock.position(11)).toBe(0.2);
    clock.consumed(2, 11.1);
    expect(clock.position(11.2)).toBe(0.3);
  });
  test("consumption timestamps correct scheduling jitter without restarting the next block", () => {
    const clock = new PlaybackClock();
    clock.enqueue(block(0, 0, 0.1));
    clock.enqueue(block(1, 0.1, 0.2));
    clock.consumed(0, 0.12);
    expect(clock.position(0.17)).toBeCloseTo(0.15);
    clock.consumed(1, 0.22);
    expect(clock.position(1)).toBe(0.2);
  });
  test("a late output timestamp cannot rewind a loop wrap already shown by the playhead", () => {
    const clock = new PlaybackClock();
    clock.enqueue(block(0, 3.7, 3.8));
    clock.enqueue(block(1, 3.8, 3.9));
    clock.enqueue(block(2, 3.9, 1.1));
    clock.consumed(0, 0);
    const wrapped = clock.position(0.16);
    expect(wrapped).toBeCloseTo(1.02);

    clock.consumed(1, 0.14);
    expect(clock.position(0.17)).toBe(wrapped);
    expect(clock.position(0.22)).toBeCloseTo(1.06);
  });
  test("loop boundaries wrap in musical time", () => {
    const clock = new PlaybackClock();
    clock.enqueue(block(0, 3.8, 3.9));
    clock.enqueue(block(1, 3.9, 1.1));
    clock.consumed(0, 0);
    expect(clock.position(0.025)).toBeCloseTo(3.95);
    expect(clock.position(0.075)).toBeCloseTo(1.05);
  });
  test("a transport reset holds its position until the new audio reaches output", () => {
    const clock = new PlaybackClock();
    clock.enqueue(block(0, 0, 0.1));
    clock.enqueue(block(1, 0.1, 0.2));
    clock.consumed(0, 0.1);
    clock.reset(2);
    clock.enqueue(block(2, 2, 2.1));
    clock.enqueue(block(3, 2.1, 2.2));
    clock.consumed(1, 1);
    expect(clock.position(2)).toBe(2);
    clock.consumed(2, 2.1);
    expect(clock.position(2.15)).toBeCloseTo(2.15);
  });
});
