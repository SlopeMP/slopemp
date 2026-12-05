import { clamp } from "./model";

export const MIDI_PPQ = 480;
export const MAX_MIDI_TRACKS = 1024;
export const MAX_MIDI_BARS = 4096;
export const boundedMidi = (value: number): number => clamp(Math.round(value), 0, 127);
export const encodeVariableLength = (value: number): number[] => {
  let number = Math.max(0, Math.round(value));
  const bytes = [number & 127];
  while ((number >>>= 7) > 0) {
    bytes.unshift((number & 127) | 128);
  }
  return bytes;
};
export const encodeUint32 = (value: number): number[] => [
  (value >>> 24) & 255,
  (value >>> 16) & 255,
  (value >>> 8) & 255,
  value & 255,
];
export const encodeUint16 = (value: number): number[] => [(value >>> 8) & 255, value & 255];
export type MidiEvent = { time: number; data: number[] };
const midiPriority = (event: MidiEvent): number => {
  const kind = (event.data[0] ?? 0) & 240;
  if (kind === 128) {
    return 0;
  }
  if (kind === 144) {
    return 3;
  }
  return kind === 224 ? 2 : 1;
};
export const encodeMidiTrack = (events: MidiEvent[], end: number): number[] => {
  events.sort((a, b) => a.time - b.time || midiPriority(a) - midiPriority(b));
  let previous = 0;
  const bytes: number[] = [];
  for (const event of events) {
    for (const byte of encodeVariableLength(event.time - previous)) {
      bytes.push(byte);
    }
    for (const byte of event.data) {
      bytes.push(byte);
    }
    previous = event.time;
  }
  for (const byte of encodeVariableLength(Math.max(0, end - previous))) {
    bytes.push(byte);
  }
  bytes.push(255, 47, 0);
  const track = [77, 84, 114, 107];
  for (const byte of encodeUint32(bytes.length)) {
    track.push(byte);
  }
  for (const byte of bytes) {
    track.push(byte);
  }
  return track;
};

export const encodeMidiFile = (tracks: number[][], ppq = MIDI_PPQ): Uint8Array<ArrayBuffer> => {
  const totalTrackBytes = tracks.reduce((total, track) => total + track.length, 0);
  const result = new Uint8Array(14 + totalTrackBytes);
  result.set([77, 84, 104, 100, 0, 0, 0, 6, 0, 1]);
  result.set(encodeUint16(tracks.length), 10);
  result.set(encodeUint16(ppq), 12);
  let offset = 14;
  for (const track of tracks) {
    result.set(track, offset);
    offset += track.length;
  }
  return result;
};
export type MidiReader = {
  readonly length: number;
  offset: () => number;
  setOffset: (next: number) => void;
  setLimit: (next: number) => void;
  resetLimit: () => void;
  read: (length: number) => number;
  text: (length: number) => string;
  vlq: () => number;
};
export const createMidiReader = (bytes: Uint8Array): MidiReader => {
  let offset = 0;
  let limit = bytes.length;
  const read = (length: number): number => {
    if (offset + length > limit) {
      throw new Error("Truncated MIDI file.");
    }
    let number = 0;
    for (let index = 0; index < length; index++) {
      number = number * 256 + (bytes[offset++] ?? 0);
    }
    return number;
  };
  const text = (length: number): string => {
    if (offset + length > limit) {
      throw new Error("Truncated MIDI file.");
    }
    const value = new TextDecoder().decode(bytes.slice(offset, offset + length));
    offset += length;
    return value;
  };
  const vlq = (): number => {
    let value = 0;
    for (let count = 0; count < 4; count++) {
      const byte = read(1);
      value = value * 128 + (byte & 127);
      if (byte < 128) {
        return value;
      }
    }
    throw new Error("Invalid MIDI variable-length value.");
  };
  return {
    length: bytes.length,
    offset: () => offset,
    setOffset: (next: number): void => {
      offset = next;
    },
    setLimit: (next: number): void => {
      limit = next;
    },
    resetLimit: (): void => {
      limit = bytes.length;
    },
    read,
    text,
    vlq,
  };
};
