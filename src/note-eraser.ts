import type { Note } from "./model";
import { evaluatePin } from "./operations";

export type EraserPoint = { beat: number; pitch: number };

export const eraseAlong = (notes: Note[], from: EraserPoint, to: EraserPoint): Note[] => {
  const [left, right] = from.beat <= to.beat ? [from, to] : [to, from];
  const vertical = left.beat === right.beat;
  const pitchAt = (beat: number): number =>
    left.pitch + ((beat - left.beat) / (right.beat - left.beat)) * (right.pitch - left.pitch);

  let changed = false;
  const remaining: Note[] = [];
  for (const note of notes) {
    if (right.beat < note.start || left.beat >= note.end) {
      remaining.push(note);
      continue;
    }
    const start = Math.max(left.beat, note.start);
    const end = Math.min(right.beat, note.end);
    const beats = [
      start,
      ...note.pins.map((pin) => note.start + pin.time).filter((beat) => beat > start && beat < end),
      end,
    ];
    // Between pins both the pointer path and pitch bend are linear, so extrema occur at endpoints.
    const offsets = vertical
      ? [left.pitch, right.pitch].map(
          (pitch) => pitch - evaluatePin(note, start - note.start).interval,
        )
      : beats.map((beat) => pitchAt(beat) - evaluatePin(note, beat - note.start).interval);
    const low = Math.min(...offsets) - 0.5;
    const high = Math.max(...offsets) + 0.5;
    const pitches = note.pitches.filter((pitch) => pitch < low || pitch > high);
    if (pitches.length === note.pitches.length) {
      remaining.push(note);
      continue;
    }
    changed = true;
    if (pitches.length > 0) {
      remaining.push({ ...note, pitches });
    }
  }
  return changed ? remaining : notes;
};
