import { evaluateAutomation } from "./audio";
import { exportSequence } from "./formats";
import type { ExportOptions } from "./formats";
import { boundedMidi, encodeMidiFile, encodeMidiTrack, encodeVariableLength } from "./midi-codec";
import type { MidiEvent } from "./midi-codec";
import { midiProgram } from "./midi-programs";
import { notesTie, required } from "./model";
import type { Note, Song } from "./model";
import { evaluatePin } from "./operations";
type MidiSpan = { bar: number; start: number; end: number; times: number[] };
const midiSampleTimes = (song: Song, bar: number, end: number): number[] => {
  const times = new Set<number>([0]);
  for (let tick = 1; tick / 24 < end; tick++) {
    times.add(tick / 24);
  }
  for (const track of song.channels) {
    const pattern = track.patterns[track.cells[bar] ?? 0];
    for (const lane of pattern?.lanes ?? []) {
      for (const point of lane.points) {
        if (point.time < end) {
          times.add(point.time);
        }
      }
      const last = lane.points.at(-1)?.time;
      if (last !== undefined && last + 1 / 480 < end) {
        times.add(last + 1 / 480);
      }
    }
    for (const note of pattern?.notes ?? []) {
      for (const time of [note.start, note.end]) {
        if (time < end) {
          times.add(time);
        }
      }
      for (const pin of note.pins) {
        const time = note.start + pin.time;
        if (time < end) {
          times.add(time);
        }
      }
    }
  }
  return [...times].filter((time) => time >= 0).sort((a, b) => a - b);
};
const midiSpans = (song: Song, sequence: number[]): MidiSpan[] => {
  let start = 0;
  return sequence.map((bar) => {
    let end = song.beatsPerBar;
    for (const track of song.channels) {
      if (track.kind !== "automation" || track.target.kind !== "song" || !track.enabled) {
        continue;
      }
      for (const lane of track.patterns[track.cells[bar] ?? 0]?.lanes ?? []) {
        if (
          !lane.enabled ||
          (lane.effectId !== undefined && lane.effectId !== "") ||
          lane.target !== "nextBar"
        ) {
          continue;
        }
        for (const point of lane.points) {
          end = Math.min(end, Math.max(1 / 24, point.time));
        }
      }
    }
    const span = { bar, start, end, times: midiSampleTimes(song, bar, end) };
    start += end;
    return span;
  });
};
const midiKeySignature = (song: Song): number[] => {
  const minor = song.scale.toLowerCase().includes("minor");
  const relativeMajor = (song.key + (minor ? 3 : 0)) % 12;
  const accidentals = required([0, -5, 2, -3, 4, -1, 6, 1, -4, 3, -2, 5][relativeMajor]);
  return [accidentals & 255, minor ? 1 : 0];
};
const noteEvents = (
  song: Song,
  track: Song["channels"][number],
  span: MidiSpan,
  channel: number,
  tiedStart = false,
  tiedEnd = false,
  pitchOffset = 0,
): MidiEvent[] => {
  const events: MidiEvent[] = [];
  const instrument = required(track.instruments[0]);
  const percussion = instrument.type === "drumset";
  for (const note of track.patterns[track.cells[span.bar] ?? 0]?.notes ?? []) {
    if (note.start >= span.end) {
      continue;
    }
    const offset = note.start === 0 ? pitchOffset : 0;
    for (const [index, rawPitch] of note.pitches.entries()) {
      const raw = rawPitch - offset;
      const pitch = boundedMidi(percussion ? 35 + (raw % 12) : raw + song.key + 12);
      const start =
        span.start + note.start + (instrument.chords === "strum" ? index / song.rhythm / 2 : 0);
      const end = span.start + Math.min(note.end, span.end);
      if (start >= end) {
        continue;
      }
      const add = (onset: number, finish: number): void => {
        if (!(tiedStart && note.start === 0)) {
          events.push({ time: Math.round(onset * 480), data: [144 | channel, pitch, 100] });
        }
        if (!(tiedEnd && note.end === song.beatsPerBar)) {
          events.push({ time: Math.round(finish * 480), data: [128 | channel, pitch, 0] });
        }
      };
      if (
        instrument.chords === "arpeggio" &&
        note.pitches.length > 1 &&
        instrument.arpeggioSpeed > 0
      ) {
        const step = 1 / song.rhythm / instrument.arpeggioSpeed;
        for (let beat = start + index * step; beat < end; beat += step * note.pitches.length) {
          add(beat, Math.min(end, beat + step));
        }
      } else {
        add(start, end);
      }
    }
  }
  return events;
};
const buildMasterTrack = (song: Song, spans: MidiSpan[], duration: number): number[] => {
  const master: MidiEvent[] = [
    { time: 0, data: [255, 88, 4, song.beatsPerBar, 2, 24, 8] },
    { time: 0, data: [255, 89, 2, ...midiKeySignature(song)] },
  ];
  let previousTempo = -1;
  for (const span of spans) {
    for (const beat of span.times) {
      const microseconds = Math.round(
        60_000_000 / Math.max(1, Math.min(300, evaluateAutomation(song, span.bar, beat).tempo)),
      );
      if (microseconds === previousTempo) {
        continue;
      }
      previousTempo = microseconds;
      master.push({
        time: Math.round((span.start + beat) * 480),
        data: [
          255,
          81,
          3,
          (microseconds >>> 16) & 255,
          (microseconds >>> 8) & 255,
          microseconds & 255,
        ],
      });
    }
  }
  return encodeMidiTrack(master, Math.round(duration * 480));
};
// MIDI exports performed notes, tempo/meter/key, supported expression and pitch bends.
// Timbres and audio effects are approximations; articulation becomes performed note events.
export const exportMidi = (song: Song, options: ExportOptions = {}): Uint8Array<ArrayBuffer> => {
  const sequence = exportSequence(song, options);
  const spans = midiSpans(song, sequence);
  const duration = spans.reduce((total, span) => total + span.end, 0);
  const tracks: number[][] = [buildMasterTrack(song, spans, duration)];
  let melodic = 0;
  for (const track of song.channels) {
    if (track.kind !== "track") {
      continue;
    }
    const instrument = required(track.instruments[0]);
    const percussion = instrument.type === "drumset";
    let channel = 9;
    if (!percussion) {
      channel = melodic++ % 15;
      if (channel >= 9) {
        channel++;
      }
    }
    const pan = [...instrument.effects, ...track.effects].findLast(
      (effect) => effect.enabled && effect.type === "Pan",
    )?.parameters["position"];
    const position = typeof pan === "number" ? pan : 0;
    const title = new TextEncoder().encode(track.name);
    const events: MidiEvent[] = [
      { time: 0, data: [255, 3, ...encodeVariableLength(title.length), ...title] },
      { time: 0, data: [192 | channel, midiProgram(instrument.preset || instrument.name)] },
      { time: 0, data: [176 | channel, 10, boundedMidi(64 + (position / 100) * 64)] },
    ];
    let tiedPitchOffset = 0;
    let previousNote: Note | null = null;
    let previousEnd = 0;
    const contours = spans.flatMap((span) => {
      const notes = track.patterns[track.cells[span.bar] ?? 0]?.notes ?? [];
      const [first] = notes;
      if (
        previousNote &&
        first &&
        instrument.chords !== "arpeggio" &&
        previousEnd === song.beatsPerBar &&
        notesTie(previousNote, first, song.beatsPerBar)
      ) {
        tiedPitchOffset += previousNote.pins.at(-1)?.interval ?? 0;
      } else {
        tiedPitchOffset = 0;
      }
      const values = notes.flatMap((note) =>
        note.pins.map((pin) => Math.abs(pin.interval + (note.start === 0 ? tiedPitchOffset : 0))),
      );
      previousNote = notes.at(-1) ?? null;
      previousEnd = span.end;
      if (previousNote !== first) {
        tiedPitchOffset = 0;
      }
      return values;
    });
    const bendRange = Math.max(
      2,
      Math.min(127, Math.ceil(contours.reduce((maximum, value) => Math.max(maximum, value), 0))),
    );
    if (!percussion) {
      for (const [controller, value] of [
        [101, 0],
        [100, 0],
        [6, bendRange],
        [38, 0],
        [101, 127],
        [100, 127],
      ]) {
        events.push({ time: 0, data: [176 | channel, required(controller), required(value)] });
      }
    }
    let previousVolume = -1;
    let previousExpression = -1;
    let previousBend = -1;
    let pitchOffset = 0;
    for (const [spanIndex, span] of spans.entries()) {
      const previousSpan = spans[spanIndex - 1];
      const nextSpan = spans[spanIndex + 1];
      const previous =
        previousSpan && track.patterns[track.cells[previousSpan.bar] ?? 0]?.notes.at(-1);
      const first = track.patterns[track.cells[span.bar] ?? 0]?.notes[0];
      const last = track.patterns[track.cells[span.bar] ?? 0]?.notes.at(-1);
      const next = nextSpan && track.patterns[track.cells[nextSpan.bar] ?? 0]?.notes[0];
      const sustain = instrument.chords !== "arpeggio";
      const tiedStart =
        sustain &&
        previous !== undefined &&
        first !== undefined &&
        previousSpan?.end === song.beatsPerBar &&
        notesTie(previous, first, song.beatsPerBar);
      const tiedEnd =
        sustain &&
        last !== undefined &&
        next !== undefined &&
        span.end === song.beatsPerBar &&
        notesTie(last, next, song.beatsPerBar);
      pitchOffset = tiedStart ? pitchOffset + (previous.pins.at(-1)?.interval ?? 0) : 0;
      for (const event of noteEvents(song, track, span, channel, tiedStart, tiedEnd, pitchOffset)) {
        events.push(event);
      }
      const notes = track.patterns[track.cells[span.bar] ?? 0]?.notes ?? [];
      for (const beat of span.times) {
        const time = Math.round((span.start + beat) * 480);
        const globals = evaluateAutomation(song, span.bar, beat);
        const volume = boundedMidi(((instrument.volume * globals.volume) / 100) * 127);
        if (volume !== previousVolume) {
          events.push({ time, data: [176 | channel, 7, volume] });
          previousVolume = volume;
        }
        const note = notes.find((value) => value.start <= beat && value.end > beat);
        const contour = note ? evaluatePin(note, beat - note.start) : { interval: 0, volume: 3 };
        const expression = boundedMidi((contour.volume / 3) * 127);
        if (expression !== previousExpression) {
          events.push({ time, data: [176 | channel, 11, expression] });
          previousExpression = expression;
        }
        if (percussion) {
          continue;
        }
        const semitones = Math.max(
          -bendRange,
          Math.min(bendRange, contour.interval + (note?.start === 0 ? pitchOffset : 0)),
        );
        const bend = 8192 + Math.round((semitones / bendRange) * (semitones < 0 ? 8192 : 8191));
        if (bend !== previousBend) {
          events.push({ time, data: [224 | channel, bend & 127, (bend >>> 7) & 127] });
          previousBend = bend;
        }
      }
      if (last !== first) {
        pitchOffset = 0;
      }
    }
    tracks.push(encodeMidiTrack(events, Math.round(duration * 480)));
  }
  return encodeMidiFile(tracks);
};
