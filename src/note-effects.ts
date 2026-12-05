import type { Note } from "./model";
import { evaluatePin } from "./operations";

export type NoteRibbonSnapshot = { key: string; note: Note; pitch: number };
type Contact = NoteRibbonSnapshot & { beat: number; interval: number; volume: number };
type Slide = Contact & { progress: number };

export const closedNotePath = (path: string): string =>
  path.replace(/^(M ([^ ]+ [^ ]+) .*)L \2 z$/u, "$1z");

const ribbonKey = (note: Note, pitch: number): string => JSON.stringify([note.id, pitch]);
const ribbons = (notes: readonly Note[]): NoteRibbonSnapshot[] =>
  notes.flatMap((note) =>
    note.pitches.map((pitch) => ({ key: ribbonKey(note, pitch), note, pitch })),
  );

export const diffNoteRibbons = (
  previous: readonly Note[],
  next: readonly Note[],
): { added: NoteRibbonSnapshot[]; removed: NoteRibbonSnapshot[] } => {
  const before = ribbons(previous);
  const after = ribbons(next);
  const beforeKeys = new Set(before.map(({ key }) => key));
  const afterKeys = new Set(after.map(({ key }) => key));
  return {
    added: after.filter(({ key }) => !beforeKeys.has(key)),
    removed: before.filter(({ key }) => !afterKeys.has(key)),
  };
};

export const beatAtPosition = (position: number, beatsPerBar: number): number =>
  (((position % 1) + 1) % 1) * beatsPerBar;

export type PlaybackLoop = { start: number; end: number };

export const stepPlayheadNotes = (
  notes: readonly Note[],
  beatsPerBar: number,
  previousPosition: number | null,
  currentPosition: number,
  previouslyActiveKeys: ReadonlySet<string>,
  loop?: PlaybackLoop,
): { hits: Contact[]; slides: Slide[]; activeKeys: Set<string> } => {
  const currentBeat = beatAtPosition(currentPosition, beatsPerBar);
  const previousBeat =
    previousPosition === null ? null : beatAtPosition(previousPosition, beatsPerBar);
  const previousBar = previousPosition === null ? null : Math.floor(previousPosition);
  const currentBar = Math.floor(currentPosition);
  const barChanged = previousBar !== null && currentBar !== previousBar;
  const wrapped = previousPosition === null || barChanged || currentPosition < previousPosition;
  const sequentialBarWrap = previousBar !== null && currentBar === previousBar + 1;
  const loopWrap =
    previousPosition !== null &&
    previousBar !== null &&
    (loop
      ? previousBar === loop.end - 1 &&
        currentBar === loop.start &&
        (currentBar !== previousBar || currentPosition < previousPosition)
      : currentPosition < previousPosition && currentBar <= previousBar);
  const crossedFromBarStart =
    previousPosition !== null &&
    previousBeat !== null &&
    (sequentialBarWrap || loopWrap) &&
    1 - previousBeat / beatsPerBar + currentBeat / beatsPerBar <= 0.25;
  const hits: Contact[] = [];
  const slides: Slide[] = [];
  const activeKeys = new Set<string>();
  for (const note of notes) {
    const active = currentBeat >= note.start && currentBeat < note.end;
    const crossed = crossedFromBarStart
      ? note.start <= currentBeat
      : !wrapped && previousBeat !== null && previousBeat < note.start && currentBeat >= note.start;
    if (!active && !crossed) {
      continue;
    }
    const elapsed = currentBeat - note.start;
    const pin = active ? evaluatePin(note, elapsed) : null;
    const attack = note.start === 0 && note.continues === true ? null : evaluatePin(note, 0);
    for (const pitch of note.pitches) {
      const key = ribbonKey(note, pitch);
      if (pin) {
        activeKeys.add(key);
        slides.push({
          key,
          note,
          pitch,
          beat: currentBeat,
          progress: elapsed / Math.max(1e-6, note.end - note.start),
          interval: pin.interval,
          volume: pin.volume,
        });
      }
      if (attack && (crossed || (active && (wrapped || !previouslyActiveKeys.has(key))))) {
        hits.push({
          key,
          note,
          pitch,
          beat: note.start,
          interval: attack.interval,
          volume: attack.volume,
        });
      }
    }
  }
  return { hits, slides, activeKeys };
};
