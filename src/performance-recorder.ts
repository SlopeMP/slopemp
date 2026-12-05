import { clone, createNote, emptyPattern, required } from "./model";
import type { Note, Song } from "./model";

type CaptureEvent = {
  pitch: number;
  beat: number;
  down: boolean;
  order: number;
};
// Recording captures durations and chords, snapping to rhythm or 24 subdivisions per beat.
// Replace only bars receiving notes, split held notes at barlines, and undo the take as a group.
// Recorded expression is full strength; controllers, pitch wheel and program changes are ignored.
export class PerformanceRecorder {
  private readonly source: Song;
  private readonly channelIndex: number;
  private readonly start: number;
  private readonly snap: boolean;
  private readonly events: CaptureEvent[] = [];
  private readonly held = new Set<number>();
  private serial = 0;
  public constructor(song: Song, channelIndex: number, startBar = 0, snap = false) {
    if (song.channels[channelIndex]?.kind !== "track") {
      throw new Error("Recording requires a track.");
    }
    this.source = clone(song);
    this.channelIndex = channelIndex;
    this.start = startBar * song.beatsPerBar;
    this.snap = snap;
  }
  public noteOn(pitch: number, absoluteBeat: number): void {
    if (!Number.isInteger(pitch) || pitch < 0 || pitch > 108 || this.held.has(pitch)) {
      return;
    }
    this.held.add(pitch);
    this.events.push({
      pitch,
      beat: Math.max(this.start, absoluteBeat),
      down: true,
      order: this.serial++,
    });
  }
  public noteOff(pitch: number, absoluteBeat: number): void {
    if (!this.held.delete(pitch)) {
      return;
    }
    this.events.push({
      pitch,
      beat: Math.max(this.start, absoluteBeat),
      down: false,
      order: this.serial++,
    });
  }
  public finish(absoluteBeat: number): Song {
    for (const pitch of this.held) {
      this.noteOff(pitch, absoluteBeat);
    }
    const song = clone(this.source);
    const track = required(song.channels[this.channelIndex]);
    if (!this.events.some((event) => event.down)) {
      return song;
    }
    const subdivision = this.snap ? song.rhythm : 24;
    const tick = 1 / subdivision;
    const events = this.events
      .map((event) => ({ ...event, beat: Math.round(event.beat * subdivision) / subdivision }))
      .sort((a, b): number => a.beat - b.beat || a.order - b.order);
    const held = new Set<number>();
    const intervals: Array<{
      start: number;
      end: number;
      pitches: number[];
    }> = [];
    let previous = required(events[0]).beat;
    const onsets = new Map<number, number>();
    for (const event of events) {
      if (event.beat > previous && held.size > 0) {
        intervals.push({
          start: previous,
          end: event.beat,
          pitches: [...held].sort((a, b): number => a - b),
        });
      }
      if (event.down) {
        held.add(event.pitch);
        onsets.set(event.pitch, event.beat);
      } else {
        if ((onsets.get(event.pitch) ?? -Infinity) === event.beat) {
          intervals.push({ start: event.beat, end: event.beat + tick, pitches: [event.pitch] });
        }
        held.delete(event.pitch);
        onsets.delete(event.pitch);
      }
      previous = event.beat;
    }
    const byBar = new Map<number, Note[]>();
    for (const interval of intervals) {
      let position = interval.start;
      while (position < interval.end - 1e-9) {
        const bar = Math.floor((position + 1e-9) / song.beatsPerBar);
        const offset = position - bar * song.beatsPerBar;
        const end = Math.min(interval.end, (bar + 1) * song.beatsPerBar);
        const notes = byBar.get(bar) ?? [];
        notes.push({
          ...createNote(offset, end - bar * song.beatsPerBar, interval.pitches),
          continues: position > interval.start,
        });
        byBar.set(bar, notes);
        position = end;
      }
    }
    let lastBar = -1;
    for (const bar of byBar.keys()) {
      lastBar = Math.max(lastBar, bar);
    }
    if (lastBar >= song.barCount) {
      const oldCount = song.barCount;
      song.barCount = lastBar + 1;
      for (const row of song.channels) {
        for (let bar = oldCount; bar < song.barCount; bar++) {
          row.cells.push(0);
        }
      }
    }
    for (const [bar, notes] of byBar) {
      const used = new Set(track.cells);
      const number =
        Array.from({ length: song.patternCount }, (_, i): number => i + 1).find(
          (value) => !used.has(value),
        ) ?? song.patternCount + 1;
      if (number > song.patternCount) {
        song.patternCount = number;
        for (const row of song.channels) {
          row.patterns[number] ??= emptyPattern();
        }
      }
      // Chord interval normalization also retains taps that quantize to the same tick.
      const edges = [...new Set(notes.flatMap((note) => [note.start, note.end]))].sort(
        (a, b): number => a - b,
      );
      const normalized: Note[] = [];
      for (let index = 0; index < edges.length - 1; index++) {
        const start = required(edges[index]);
        const end = required(edges[index + 1]);
        const active = notes.filter((note) => note.start <= start + 1e-9 && note.end >= end - 1e-9);
        const pitches = [...new Set(active.flatMap((note) => note.pitches))];
        if (pitches.length > 0) {
          normalized.push({
            ...createNote(start, end, pitches),
            continues: active.every((note) => note.continues === true),
          });
        }
      }
      track.patterns[number] = { notes: normalized, lanes: [] };
      track.cells[bar] = number;
    }
    return song;
  }
}
