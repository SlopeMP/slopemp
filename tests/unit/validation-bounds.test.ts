import { describe, expect, test } from "bun:test";

import { createNote, createSong, required, validateSong } from "@slopemp/song";
import { createEnvelope, createInstrument, validateInstrument } from "@slopemp/song/instruments";
import { PRESET_DEFINITIONS, presetInstrument } from "@slopemp/song/presets";

describe("validation bounds", () => {
  test("all factory presets validate on their own and in a song", () => {
    for (const name of Object.keys(PRESET_DEFINITIONS)) {
      const instrument = presetInstrument(name);
      expect(validateInstrument(instrument)).toBe(true);
      const song = createSong();
      required(song.channels[0]).instruments = [instrument];
      expect(() => {
        validateSong(song);
      }).not.toThrow();
    }
  });
  test("rejects excessive song dimensions and collections", () => {
    for (const key of ["barCount", "patternCount"]) {
      const song = createSong();
      Object.assign(song, { [key]: Number.MAX_SAFE_INTEGER });
      expect(() => {
        validateSong(song);
      }).toThrow();
    }
    for (const key of ["channels", "customScale", "resources"]) {
      const song = createSong();
      Object.assign(song, { [key]: Array.from({ length: 4097 }, () => 0) });
      expect(() => {
        validateSong(song);
      }).toThrow();
    }
  });
  test("rejects invalid instrument fields", () => {
    for (const [key, value] of Object.entries({
      type: "toString",
      transition: "toString",
      chords: "nonexistent",
      wave: "nonexistent",
      noise: "toString",
      loopMode: "nonexistent",
      attack: -1,
      arpeggioSpeed: 9,
      rootKey: 128,
      sampleStart: -1,
      harmonics: [],
      spectrum: [],
      drums: [],
    })) {
      const instrument = createInstrument();
      Object.assign(instrument, { [key]: value });
      expect(validateInstrument(instrument)).toBe(false);
    }
    const instrument = createInstrument();
    required(instrument.drums[0]).spectrum.pop();
    expect(validateInstrument(instrument)).toBe(false);
  });
  test("rejects invalid envelope identity and enum values", () => {
    for (const key of ["type", "law", "timeBasis", "target"]) {
      const instrument = createInstrument();
      const envelope = createEnvelope();
      Object.assign(envelope, { [key]: "toString" });
      instrument.envelopes.push(envelope);
      expect(validateInstrument(instrument)).toBe(false);
    }
    for (const id of ["", "duplicate"]) {
      const song = createSong();
      const instrument = required(required(song.channels[0]).instruments[0]);
      const envelope = createEnvelope();
      envelope.id = id;
      instrument.envelopes = [envelope, { ...envelope }];
      expect(() => {
        validateSong(song);
      }).toThrow();
    }
  });
  test("validates SF2 envelope timecent and sustain domains", () => {
    const valid = createInstrument();
    valid.envelopes = [
      {
        ...createEnvelope(),
        id: "sf2-vol",
        type: "Staged / SF2",
        law: "SF2 volume",
        delay: -32_768,
        attack: -12_000,
        hold: 0,
        decay: 1200,
        sustain: 1440,
        release: 8000,
      },
      {
        ...createEnvelope(),
        id: "sf2-mod",
        type: "Staged / SF2",
        law: "SF2 modulation",
        delay: -32_768,
        attack: -6000,
        hold: 1200,
        decay: 2400,
        sustain: 1000,
        release: 32_767,
      },
    ];
    expect(validateInstrument(valid)).toBe(true);

    const badSustain = createInstrument();
    badSustain.envelopes = [
      {
        ...createEnvelope(),
        id: "bad-mod",
        type: "Staged / SF2",
        law: "SF2 modulation",
        sustain: 1001,
      },
    ];
    expect(validateInstrument(badSustain)).toBe(false);

    const badTimecent = createInstrument();
    badTimecent.envelopes = [
      {
        ...createEnvelope(),
        id: "bad-vol",
        type: "Staged / SF2",
        law: "SF2 volume",
        attack: -32_769,
      },
    ];
    expect(validateInstrument(badTimecent)).toBe(false);
  });
  test("rejects duplicate pitches and extreme contours and automation", () => {
    for (const mutation of ["pitches", "interval", "point"]) {
      const song = createSong();
      const pattern = required(required(song.channels[0]).patterns[1]);
      const note = createNote(0, 1, 12);
      pattern.notes.push(note);
      if (mutation === "pitches") {
        note.pitches.push(12);
      }
      if (mutation === "interval") {
        required(note.pins[0]).interval = 1e308;
      }
      if (mutation === "point") {
        pattern.lanes.push({
          id: "lane",
          target: "volume",
          interpolation: "linear",
          enabled: true,
          points: [{ time: 0, value: -1e308 }],
        });
      }
      expect(() => {
        validateSong(song);
      }).toThrow();
    }
  });
});
