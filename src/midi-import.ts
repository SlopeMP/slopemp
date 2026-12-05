import { createEffect } from "./instruments";
import { createMidiReader, MAX_MIDI_BARS, MAX_MIDI_TRACKS } from "./midi-codec";
import type { MidiReader } from "./midi-codec";
import { programName } from "./midi-programs";
import { createChannel, createNote, createSong, emptyPattern, required, uid } from "./model";
import type { Song } from "./model";
import { presetInstrument } from "./presets";
const parseMidiHeader = (reader: MidiReader): { trackCount: number; division: number } => {
  const { read, text } = reader;
  if (text(4) !== "MThd") {
    throw new Error("The file is not a MIDI song.");
  }
  const headerLength = read(4);
  if (headerLength < 6) {
    throw new Error("Unsupported MIDI format or timing.");
  }
  const headerEnd = reader.offset() + headerLength;
  if (headerEnd > reader.length) {
    throw new Error("Truncated MIDI header.");
  }
  reader.setLimit(headerEnd);
  const format = read(2);
  const trackCount = read(2);
  const division = read(2);
  if (format > 1 || division & 32_768 || division === 0) {
    throw new Error("Unsupported MIDI format or timing.");
  }
  reader.setOffset(headerEnd);
  reader.resetLimit();
  if (
    trackCount > MAX_MIDI_TRACKS ||
    trackCount > Math.floor((reader.length - reader.offset()) / 8)
  ) {
    throw new Error("MIDI file has too many tracks or truncated track headers.");
  }
  return { trackCount, division };
};

// MIDI-file import replaces the song and interprets timing, velocities, bends and programs.
// Live MIDI input instead performs into the selected channel and records only when capturing.
export const importMidi = (input: ArrayBuffer | Uint8Array): Song => {
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
  const reader = createMidiReader(bytes);
  const { read, text, vlq } = reader;
  const { trackCount, division } = parseMidiHeader(reader);
  const notes: Array<{
    channel: number;
    start: number;
    end: number;
    pitch: number;
    velocity: number;
  }> = [];
  const controllers = new Map<number, Array<{ beat: number; controller: number; value: number }>>();
  const bendSensitivity = new Map<
    number,
    { semitones: number; cents: number; msb: number; lsb: number }
  >();
  const programs = new Map<number, number>();
  const names = new Map<number, string>();
  const tempos: Array<{
    beat: number;
    tempo: number;
  }> = [];
  const bends = new Map<
    number,
    Array<{
      beat: number;
      value: number;
    }>
  >();
  let meter = 8;
  let key = 0;
  const parseMidiTrack = (): void => {
    if (text(4) !== "MTrk") {
      throw new Error("Invalid MIDI track header.");
    }
    const length = read(4);
    const end = reader.offset() + length;
    if (end > bytes.length) {
      throw new Error("Truncated MIDI track.");
    }
    reader.setLimit(end);
    let tick = 0;
    let status = 0;
    let name = "";
    const held = new Map<
      string,
      {
        start: number;
        velocity: number;
      }
    >();
    while (reader.offset() < end) {
      tick += vlq();
      let command = read(1);
      if (command < 128) {
        reader.setOffset(reader.offset() - 1);
        command = status;
      } else if (command < 240) {
        status = command;
      }
      if (command === 0) {
        throw new Error("Invalid MIDI running status.");
      }
      if (command === 255) {
        status = 0;
        const kind = read(1);
        const size = vlq();
        const begin = reader.offset();
        if (begin + size > end) {
          throw new Error("Invalid MIDI meta event.");
        }
        if (kind === 81 && size === 3) {
          const microseconds = read(3);
          if (microseconds > 0) {
            tempos.push({
              beat: tick / division,
              tempo: Math.max(1, Math.min(300, 60_000_000 / microseconds)),
            });
          }
        } else if (kind === 88 && size >= 2) {
          const numerator = read(1);
          const denominator = 2 ** read(1);
          meter = Math.max(1, Math.min(64, Math.round((numerator * 4) / denominator)));
        } else if (kind === 89 && size >= 2) {
          const sharps = read(1);
          const signed = sharps > 127 ? sharps - 256 : sharps;
          const minor = read(1);
          key = (((signed * 7 + (minor ? 9 : 0)) % 12) + 12) % 12;
        } else if (kind === 3) {
          name = text(size);
        }
        reader.setOffset(begin + size);
        if (kind === 47) {
          break;
        }
      } else if (command === 240 || command === 247) {
        status = 0;
        const size = vlq();
        if (reader.offset() + size > end) {
          throw new Error("Invalid MIDI system event.");
        }
        reader.setOffset(reader.offset() + size);
      } else if (command >= 240) {
        throw new Error("Unsupported MIDI system status.");
      } else {
        const kind = command & 240;
        const channel = command & 15;
        const first = read(1);
        const second = kind === 192 || kind === 208 ? 0 : read(1);
        const id = `${channel}-${first}`;
        const beat = tick / division;
        if (kind === 144 && second > 0) {
          const previous = held.get(id);
          if (previous) {
            notes.push({
              channel,
              pitch: first,
              start: previous.start,
              end: beat,
              velocity: previous.velocity,
            });
          }
          held.set(id, { start: beat, velocity: second });
          if (name) {
            names.set(channel, name);
          }
        } else if (kind === 128 || kind === 144) {
          const note = held.get(id);
          if (note) {
            notes.push({
              channel,
              pitch: first,
              start: note.start,
              end: Math.max(note.start + 1 / 24, beat),
              velocity: note.velocity,
            });
            held.delete(id);
          }
        } else if (kind === 192) {
          programs.set(channel, first);
        } else if (kind === 176) {
          if (first === 7 || first === 11 || first === 10) {
            const values = controllers.get(channel) ?? [];
            values.push({ beat, controller: first, value: second });
            controllers.set(channel, values);
          }
          const sensitivity = bendSensitivity.get(channel) ?? {
            semitones: 2,
            cents: 0,
            msb: 127,
            lsb: 127,
          };
          if (first === 101) {
            sensitivity.msb = second;
          }
          if (first === 100) {
            sensitivity.lsb = second;
          }
          if (sensitivity.msb === 0 && sensitivity.lsb === 0) {
            if (first === 6) {
              sensitivity.semitones = second;
            }
            if (first === 38) {
              sensitivity.cents = second;
            }
          }
          bendSensitivity.set(channel, sensitivity);
        } else if (kind === 224) {
          const array = bends.get(channel) ?? [];
          const sensitivity = bendSensitivity.get(channel);
          const range = (sensitivity?.semitones ?? 2) + (sensitivity?.cents ?? 0) / 100;
          const displacement = (second << 7) + first - 8192;
          array.push({ beat, value: (displacement / (displacement < 0 ? 8192 : 8191)) * range });
          bends.set(channel, array);
        }
      }
    }
    reader.resetLimit();
    for (const [id, note] of held) {
      const [channel, pitch] = id.split("-").map(Number);
      notes.push({
        channel: required(channel),
        pitch: required(pitch),
        start: note.start,
        end: Math.max(note.start + 1 / 24, tick / division),
        velocity: note.velocity,
      });
    }
    reader.setOffset(end);
  };
  for (let trackIndex = 0; trackIndex < trackCount; trackIndex++) {
    parseMidiTrack();
  }
  if (notes.length === 0) {
    throw new Error("The MIDI file has no notes.");
  }
  const lastNoteEnd = notes.reduce((latest, note) => Math.max(latest, note.end), 0);
  const barCount = Math.max(1, Math.ceil(lastNoteEnd / meter));
  if (barCount > MAX_MIDI_BARS) {
    throw new Error("MIDI song exceeds the 4096-bar import limit.");
  }
  const song = createSong();
  song.key = key;
  song.tempo = Math.round(tempos.find((tempo) => tempo.beat === 0)?.tempo ?? 150);
  song.beatsPerBar = meter;
  song.barCount = barCount;
  song.loopStart = 0;
  song.loopEnd = song.barCount;
  song.patternCount = Math.max(8, song.barCount);
  song.channels = [];
  const buildImportedTrack = (channel: number): void => {
    const track = createChannel("track", song.barCount, song.patternCount);
    track.name = names.get(channel) ?? `MIDI ${channel + 1}`;
    track.cells.fill(0);
    track.instruments = [
      presetInstrument(
        channel === 9 ? "standard drumset" : programName(programs.get(channel) ?? 0),
      ),
    ];
    const pitchBends = (bends.get(channel) ?? []).toSorted((a, b) => a.beat - b.beat);
    const controls = (controllers.get(channel) ?? []).toSorted((a, b) => a.beat - b.beat);
    const controlAt = (controller: number, beat: number, fallback: number): number =>
      controls.findLast((value) => value.controller === controller && value.beat <= beat)?.value ??
      fallback;
    const importedInstrument = required(track.instruments[0]);
    importedInstrument.volume = 1;
    const pan = controlAt(10, 0, 64);
    if (pan !== 64) {
      const effect = createEffect("Pan");
      effect.parameters["position"] = ((pan - 64) / 64) * 100;
      importedInstrument.effects.push(effect);
    }
    const channelNotes = notes.filter((note) => note.channel === channel);
    for (let bar = 0; bar < song.barCount; bar++) {
      const begin = bar * meter;
      const end = begin + meter;
      const intersections = channelNotes.filter((note) => note.start < end && note.end > begin);
      if (intersections.length === 0) {
        continue;
      }
      const boundaries = [
        ...new Set(
          intersections.flatMap((note) => [Math.max(begin, note.start), Math.min(end, note.end)]),
        ),
      ].sort((a, b): number => a - b);
      const pattern = emptyPattern();
      for (let index = 0; index < boundaries.length - 1; index++) {
        const start = required(boundaries[index]);
        const finish = required(boundaries[index + 1]);
        const active = intersections.filter(
          (note) => note.start <= start + 1e-9 && note.end >= finish - 1e-9,
        );
        const pitches = [
          ...new Set(
            active
              .map((note) =>
                channel === 9 ? (note.pitch - 35 + 120) % 12 : note.pitch - 12 - song.key,
              )
              .filter((pitch) => pitch >= 0 && pitch <= 108),
          ),
        ];
        if (pitches.length === 0) {
          continue;
        }
        const strength =
          active.reduce((maximum, item) => Math.max(maximum, item.velocity), 0) / 127;
        const note = createNote(start - begin, finish - begin, pitches);
        note.continues = start === begin && active.every((item) => item.start < begin);
        const contourTimes = [
          ...new Set([
            start,
            finish,
            ...pitchBends
              .filter((bend) => bend.beat > start && bend.beat < finish)
              .map((bend) => bend.beat),
            ...controls
              .filter(
                (control) =>
                  (control.controller === 7 || control.controller === 11) &&
                  control.beat > start &&
                  control.beat < finish,
              )
              .map((control) => control.beat),
          ]),
        ].sort((a, b) => a - b);
        note.pins = contourTimes.map((at) => {
          const moment = at === finish ? Math.max(start, finish - 1e-9) : at;
          return {
            time: at - start,
            interval: pitchBends.findLast((bend) => bend.beat <= moment)?.value ?? 0,
            volume: Math.max(
              0,
              Math.min(
                3,
                ((((strength * controlAt(7, moment, 100)) / 127) * controlAt(11, moment, 127)) /
                  127) *
                  3,
              ),
            ),
          };
        });
        pattern.notes.push(note);
      }
      track.patterns[bar + 1] = pattern;
      track.cells[bar] = bar + 1;
    }
    song.channels.push(track);
  };
  for (const channel of new Set(notes.map((note) => note.channel))) {
    buildImportedTrack(channel);
  }
  if (tempos.some((tempo) => tempo.beat > 0)) {
    const track = createChannel("automation", song.barCount, song.patternCount);
    track.name = "MIDI tempo";
    track.cells.fill(0);
    for (let bar = 0; bar < song.barCount; bar++) {
      const start = bar * meter;
      const end = start + meter;
      let base = song.tempo;
      for (const tempo of tempos) {
        if (tempo.beat <= start) {
          base = tempo.tempo;
        }
      }
      const points = [
        { time: 0, value: base },
        ...tempos
          .filter((tempo) => tempo.beat > start && tempo.beat < end)
          .map((tempo) => ({ time: tempo.beat - start, value: tempo.tempo })),
        { time: meter, value: base },
      ];
      required(points.at(-1)).value = required(points.at(-2)).value;
      track.patterns[bar + 1] = {
        notes: [],
        lanes: [{ id: uid(), target: "tempo", enabled: true, interpolation: "hold", points }],
      };
      track.cells[bar] = bar + 1;
    }
    song.channels.push(track);
  }
  return song;
};
