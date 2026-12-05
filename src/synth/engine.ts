/*!
 * Adapted from UltraBox 91b4bc1988e605ba5f5009f557e52ccb33975754.
 * Copyright (c) 2012-2022 John Nesky and contributing authors.
 * SPDX-License-Identifier: MIT
 * See ../../license/ultrabox-MIT.txt for the full license.
 */
import { required } from "../model";
import { type Chord, Config, type Transition } from "./config";
import type { Instrument, Note, Pattern, Song } from "./score";
import { adjacentNotesHaveMatchingPitches, normalizeTempo } from "./score";
import { InstrumentState, type SynthFunction, Tone } from "./tone";
import { computeTone } from "./tone-computer";
import { getInstrumentSynthFunction, mixInstrument } from "./voices";
export { HarmonicsWave, SpectrumWave, SpectrumWaveState } from "./custom-waves";
export {
  Instrument,
  makeNotePin,
  Note,
  type NotePin,
  normalizeTempo,
  Pattern,
  Song,
} from "./score";
export class Synth {
  public samplesPerSecond: number = 44_100;

  public song: Song;

  public liveInputChanged: boolean = false;

  public liveInputPitches: number[] = [];

  public isAtStartOfTick: boolean = true;

  public tickSampleCountdown: number = 0;

  public tempMonoInstrumentSampleBuffer: Float32Array | null = null;

  private prevBar: number | null = null;

  private nextBar: number | null = null;

  private bar: number = 0;

  private beat: number = 0;

  private part: number = 0;

  private tick: number = 0;

  private readonly instrumentState = new InstrumentState();

  private readonly tonePool: Tone[] = [];

  private readonly tempMatchedPitchTones: Array<Tone | null> = [];

  public constructor(song: Song) {
    this.song = song;
  }

  public getTicksIntoBar(): number {
    return (this.beat * Config.partsPerBeat + this.part) * Config.ticksPerPart + this.tick;
  }

  public seek(value: number): void {
    let remainder = Math.max(0, Math.min(this.song.barCount, value));
    this.bar = Math.floor(remainder);
    remainder = this.song.beatsPerBar * (remainder - this.bar);
    this.beat = Math.floor(remainder);
    remainder = Config.partsPerBeat * (remainder - this.beat);
    this.part = Math.floor(remainder);
    remainder = Config.ticksPerPart * (remainder - this.part);
    this.tick = Math.floor(remainder);
    this.tickSampleCountdown = 0;
    this.isAtStartOfTick = true;
    this.prevBar = null;
  }

  public getCurrentPart(): number {
    return this.beat * Config.partsPerBeat + this.part;
  }

  public getInstrumentSynthFunction(instrument: Instrument): SynthFunction {
    return getInstrumentSynthFunction(instrument);
  }
  public reset(): void {
    this.freeAllTones();
    this.instrumentState.reset();
  }

  public synthesize(
    outputDataL: Float64Array,
    outputDataR: Float64Array,
    outputBufferLength: number,
    playSong: boolean = true,
  ): boolean {
    const { instrumentState } = this;
    const song: Song = this.song;
    const { instrument } = song;

    song.tempo = normalizeTempo(song.tempo);
    const samplesPerTick: number = this.getSamplesPerTick();
    let sounded = false;
    if (
      !Number.isFinite(this.tickSampleCountdown) ||
      this.tickSampleCountdown <= 0 ||
      this.tickSampleCountdown > samplesPerTick
    ) {
      this.tickSampleCountdown = samplesPerTick;
      this.isAtStartOfTick = true;
    }
    if (playSong) {
      if (this.beat >= song.beatsPerBar) {
        this.beat = 0;
        this.part = 0;
        this.tick = 0;
        this.tickSampleCountdown = samplesPerTick;
        this.isAtStartOfTick = true;
        this.prevBar = this.bar;
        this.bar = this.getNextBar();
      }
      if (this.bar >= song.barCount) {
        this.bar = 0;
      }
    }
    if (
      this.tempMonoInstrumentSampleBuffer === null ||
      this.tempMonoInstrumentSampleBuffer.length < outputBufferLength
    ) {
      this.tempMonoInstrumentSampleBuffer = new Float32Array(outputBufferLength);
    }
    let bufferIndex: number = 0;
    while (bufferIndex < outputBufferLength) {
      this.nextBar = this.getNextBar();
      if (this.nextBar >= song.barCount) {
        this.nextBar = null;
      }
      const samplesLeftInBuffer: number = outputBufferLength - bufferIndex;
      const samplesLeftInTick: number = Math.ceil(this.tickSampleCountdown);
      const runLength: number = Math.min(samplesLeftInTick, samplesLeftInBuffer);
      if (!this.isAtStartOfTick && this.liveInputChanged) {
        this.determineLiveInputTones(song, samplesPerTick);
      }
      if (this.isAtStartOfTick) {
        this.determineCurrentActiveTones(song, samplesPerTick, playSong);
        this.determineLiveInputTones(song, samplesPerTick);
        let tonesPlayedInThisInstrument: number =
          instrumentState.activeTones.length + instrumentState.liveInputTones.length;
        for (let i: number = 0; i < instrumentState.releasedTones.length; i++) {
          const tone: Tone = required(instrumentState.releasedTones[i]);
          if (tone.ticksSinceReleased >= Math.abs(instrument.getFadeOutTicks())) {
            this.freeReleasedTone(instrumentState, i);
            i--;
            continue;
          }
          const shouldFadeOutFast: boolean =
            tonesPlayedInThisInstrument >= Config.maximumTonesPerChannel;
          this.computeTone(song, samplesPerTick, tone, true, shouldFadeOutFast);
          tonesPlayedInThisInstrument++;
        }
        if (instrumentState.awake) {
          if (!instrumentState.computed) {
            instrumentState.compute(
              instrument,
              Math.ceil(samplesPerTick),
              this.getInstrumentSynthFunction(instrument),
            );
          }
          instrumentState.computed = false;
        }
      }
      for (const tone of instrumentState.activeTones) {
        this.playTone(bufferIndex, runLength, tone);
      }
      for (const tone of instrumentState.liveInputTones) {
        this.playTone(bufferIndex, runLength, tone);
      }
      for (const tone of instrumentState.releasedTones) {
        this.playTone(bufferIndex, runLength, tone);
      }
      if (instrumentState.awake) {
        sounded = true;
        mixInstrument(
          required(this.tempMonoInstrumentSampleBuffer),
          outputDataL,
          outputDataR,
          bufferIndex,
          runLength,
          instrumentState,
        );
      }
      bufferIndex += runLength;
      this.isAtStartOfTick = false;
      this.tickSampleCountdown -= runLength;
      if (this.tickSampleCountdown <= 0) {
        this.isAtStartOfTick = true;

        for (let i: number = 0; i < instrumentState.releasedTones.length; i++) {
          const tone: Tone = required(instrumentState.releasedTones[i]);
          if (tone.isOnLastTick) {
            this.freeReleasedTone(instrumentState, i);
            i--;
          } else {
            tone.ticksSinceReleased++;
          }
        }
        if (instrumentState.deactivateAfterThisTick) {
          instrumentState.deactivate();
        }
        instrumentState.tonesAddedInThisTick = false;
        instrumentState.arpTime += instrument.arpeggioSpeed;
        instrumentState.envelopeTime++;

        this.tick++;
        this.tickSampleCountdown += samplesPerTick;
        if (this.tick === Config.ticksPerPart) {
          this.tick = 0;
          this.part++;

          if (this.part === Config.partsPerBeat) {
            this.part = 0;
            if (playSong) {
              this.beat++;
              if (this.beat === song.beatsPerBar) {
                this.beat = 0;
                this.prevBar = this.bar;
                this.bar = this.getNextBar();
                if (this.bar >= song.barCount) {
                  this.bar = 0;
                }
              }
            }
          }
        }
      }
      instrumentState.arpTime %= 2520 * Config.ticksPerArpeggio;
      instrumentState.envelopeTime %=
        Config.partsPerBeat * Config.ticksPerPart * this.song.beatsPerBar;
    }
    return sounded;
  }

  public freeAllTones(): void {
    const { activeTones, releasedTones, liveInputTones } = this.instrumentState;
    for (const tones of [activeTones, releasedTones, liveInputTones]) {
      while (tones.length > 0) {
        this.freeTone(required(tones.pop()));
      }
    }
  }

  public setLiveInputPitches(pitches: number[]): void {
    const previousPitches = this.liveInputPitches;
    this.liveInputPitches = pitches;
    this.liveInputChanged = true;
    const { instrumentState, song } = this;
    const tones = instrumentState.liveInputTones;
    // Process releases on the event itself, so an off/on pair between render
    // calls cannot reuse the previous attack, even for seamless transitions.
    for (let index = tones.length - 1; index >= 0; index--) {
      const tone = required(tones[index]);
      const held = song.instrument.getChord().singleTone
        ? pitches.some((pitch) => previousPitches.includes(pitch))
        : pitches.includes(required(tone.pitches[0]));
      if (held) {
        continue;
      }
      tones.splice(index, 1);
      this.releaseTone(instrumentState, tone);
      if (!this.isAtStartOfTick) {
        this.computeTone(song, this.getSamplesPerTick(), tone, true, false);
      }
    }
  }

  private getNextBar(): number {
    const nextBar = this.bar + 1;
    return nextBar === this.song.loopStart + this.song.loopLength ? this.song.loopStart : nextBar;
  }

  private freeTone(tone: Tone): void {
    this.tonePool.push(tone);
  }

  private newTone(): Tone {
    const tone = this.tonePool.pop() ?? new Tone();
    tone.freshlyAllocated = true;
    return tone;
  }

  private releaseTone(instrumentState: InstrumentState, tone: Tone): void {
    // The newest releases keep priority when the instrument exceeds its tone limit.
    instrumentState.releasedTones.unshift(tone);
    tone.atNoteStart = false;
    tone.passedEndOfNote = true;
  }

  private freeReleasedTone(instrumentState: InstrumentState, toneIndex: number): void {
    const [tone] = instrumentState.releasedTones.splice(toneIndex, 1);
    this.freeTone(required(tone));
  }

  private determineLiveInputTones(song: Song, samplesPerTick: number): void {
    const { instrumentState } = this;
    const { instrument } = song;
    const pitches: number[] = this.liveInputPitches;
    const toneList = instrumentState.liveInputTones;
    let toneCount: number = 0;
    if (pitches.length > 0) {
      if (instrument.getChord().singleTone) {
        const tone = this.reuseTone(toneList, toneCount, instrumentState, false);
        toneCount++;
        for (let i: number = 0; i < pitches.length; i++) {
          tone.pitches[i] = required(pitches[i]);
        }
        tone.pitchCount = pitches.length;
        tone.chordSize = 1;
        tone.nextNote = null;
        tone.prevNote = null;
        tone.note = null;
        tone.atNoteStart = tone.freshlyAllocated;
        tone.forceContinueAtStart = false;
        tone.forceContinueAtEnd = false;
        this.computeTone(song, samplesPerTick, tone, false, false);
      } else {
        this.matchTonesByPitch(toneList, pitches);
        for (const element of pitches) {
          let tone = this.tempMatchedPitchTones[toneCount];
          this.tempMatchedPitchTones[toneCount] = null;
          if (tone && (tone.pitchCount !== 1 || tone.pitches[0] !== element)) {
            this.releaseTone(instrumentState, tone);
            tone = null;
          }
          tone ??= this.newTone();
          toneList.push(tone);
          toneCount++;
          tone.pitches[0] = required(element);
          tone.pitchCount = 1;
          tone.chordSize = pitches.length;
          tone.nextNote = null;
          tone.prevNote = null;
          tone.note = null;
          tone.atNoteStart = tone.freshlyAllocated;
          tone.forceContinueAtStart = false;
          tone.forceContinueAtEnd = false;
          this.computeTone(song, samplesPerTick, tone, false, false);
        }
      }
    }

    while (toneList.length > toneCount) {
      this.releaseTone(instrumentState, required(toneList.pop()));
    }
    this.clearTempMatchedPitchTones(toneCount, instrumentState);

    this.liveInputChanged = false;
  }

  private matchTonesByPitch(toneList: Tone[], notePitches: number[]): void {
    while (this.tempMatchedPitchTones.length < Math.max(notePitches.length, toneList.length)) {
      this.tempMatchedPitchTones.push(null);
    }
    let unmatched = 0;
    for (const tone of toneList) {
      const pitch = required(tone.pitches[0]) + tone.lastInterval;
      const match = notePitches.indexOf(pitch);
      if (match === -1) {
        toneList[unmatched++] = tone;
      } else {
        this.tempMatchedPitchTones[match] = tone;
      }
    }
    // Keep unmatched tones in their original order for reuse at the other pitches.
    for (let i = 0; i < unmatched; i++) {
      const slot = this.tempMatchedPitchTones.indexOf(null);
      if (slot === -1) {
        break;
      }
      this.tempMatchedPitchTones[slot] = required(toneList[i]);
    }
    toneList.length = 0;
  }

  private determineCurrentActiveTones(song: Song, samplesPerTick: number, playSong: boolean): void {
    const { instrumentState } = this;
    const { instrument } = song;
    const pattern: Pattern | null = song.getPattern(this.bar);
    const currentPart: number = this.getCurrentPart();
    const currentTick: number = this.tick + Config.ticksPerPart * currentPart;
    let note: Note | null = null;
    let prevNote: Note | null = null;
    let nextNote: Note | null = null;
    if (playSong && pattern !== null) {
      for (const element of pattern.notes) {
        if (required(element).end <= currentPart) {
          prevNote = required(element);
        } else if (required(element).start <= currentPart && required(element).end > currentPart) {
          note = required(element);
        } else if (required(element).start > currentPart) {
          nextNote = required(element);
          break;
        }
      }
      if (note !== null) {
        if (prevNote !== null && prevNote.end !== note.start) {
          prevNote = null;
        }
        if (nextNote !== null && nextNote.start !== note.end) {
          nextNote = null;
        }
      }
    }
    const toneList = instrumentState.activeTones;
    let toneCount: number = 0;
    if (note !== null) {
      let prevNoteForThisInstrument: Note | null = prevNote;
      let nextNoteForThisInstrument: Note | null = nextNote;
      const partsPerBar: number = Config.partsPerBeat * song.beatsPerBar;
      const transition: Transition = instrument.getTransition();
      const chord: Chord = instrument.getChord();
      let forceContinueAtStart: boolean = false;
      let forceContinueAtEnd: boolean = false;
      let tonesInPrevNote: number = 0;
      let tonesInNextNote: number = 0;
      if (note.start === 0) {
        const prevPattern: Pattern | null =
          this.prevBar === null ? null : song.getPattern(this.prevBar);
        if (prevPattern !== null) {
          const lastNote: Note | null =
            (prevPattern.notes.length <= 0 ? null : prevPattern.notes.at(-1)) ?? null;
          if (lastNote?.end === partsPerBar) {
            const patternForcesContinueAtStart: boolean =
              note.continuesLastPattern && adjacentNotesHaveMatchingPitches(lastNote, note);
            if (patternForcesContinueAtStart || transition.includeAdjacentPatterns) {
              prevNoteForThisInstrument = lastNote;
              tonesInPrevNote = chord.singleTone ? 1 : prevNoteForThisInstrument.pitches.length;
              forceContinueAtStart = patternForcesContinueAtStart;
            }
          }
        }
      } else if (prevNoteForThisInstrument !== null) {
        tonesInPrevNote = chord.singleTone ? 1 : prevNoteForThisInstrument.pitches.length;
      }
      if (note.end === partsPerBar) {
        const nextPattern: Pattern | null =
          this.nextBar === null ? null : song.getPattern(this.nextBar);
        if (nextPattern !== null) {
          const firstNote: Note | null =
            (nextPattern.notes.length <= 0 ? null : nextPattern.notes[0]) ?? null;
          if (firstNote?.start === 0) {
            const nextPatternForcesContinueAtStart: boolean =
              firstNote.continuesLastPattern && adjacentNotesHaveMatchingPitches(note, firstNote);
            if (nextPatternForcesContinueAtStart || transition.includeAdjacentPatterns) {
              nextNoteForThisInstrument = firstNote;
              tonesInNextNote = chord.singleTone ? 1 : nextNoteForThisInstrument.pitches.length;
              forceContinueAtEnd = nextPatternForcesContinueAtStart;
            }
          }
        }
      } else if (nextNoteForThisInstrument !== null) {
        tonesInNextNote = chord.singleTone ? 1 : nextNoteForThisInstrument.pitches.length;
      }
      if (chord.singleTone) {
        const atNoteStart: boolean = Config.ticksPerPart * note.start === currentTick;
        const tone = this.reuseTone(
          toneList,
          toneCount,
          instrumentState,
          atNoteStart &&
            ((!transition.isSeamless && !forceContinueAtStart) ||
              prevNoteForThisInstrument === null),
        );
        toneCount++;
        for (let i: number = 0; i < note.pitches.length; i++) {
          tone.pitches[i] = required(note.pitches[i]);
        }
        tone.pitchCount = note.pitches.length;
        tone.chordSize = 1;
        tone.note = note;
        tone.noteStartPart = note.start;
        tone.noteEndPart = note.end;
        tone.prevNote = prevNoteForThisInstrument;
        tone.nextNote = nextNoteForThisInstrument;
        tone.prevNotePitchIndex = 0;
        tone.nextNotePitchIndex = 0;
        tone.atNoteStart = atNoteStart;
        tone.passedEndOfNote = false;
        tone.forceContinueAtStart = forceContinueAtStart;
        tone.forceContinueAtEnd = forceContinueAtEnd;
        this.computeTone(song, samplesPerTick, tone, false, false);
      } else {
        if (
          ((transition.isSeamless && !transition.slides && chord.strumParts === 0) ||
            forceContinueAtStart) &&
          Config.ticksPerPart * note.start === currentTick &&
          prevNoteForThisInstrument !== null
        ) {
          this.matchTonesByPitch(toneList, note.pitches);
        }
        let strumOffsetParts: number = 0;
        for (let i: number = 0; i < note.pitches.length; i++) {
          let prevNoteForThisTone: Note | null =
            tonesInPrevNote > i ? prevNoteForThisInstrument : null;
          let noteForThisTone: Note = note;
          let nextNoteForThisTone: Note | null =
            tonesInNextNote > i ? nextNoteForThisInstrument : null;
          let noteStartPart: number = noteForThisTone.start + strumOffsetParts;
          let passedEndOfNote: boolean = false;
          if (noteStartPart > currentPart) {
            if (
              toneList.length > i &&
              (transition.isSeamless || forceContinueAtStart) &&
              prevNoteForThisTone !== null
            ) {
              nextNoteForThisTone = noteForThisTone;
              noteForThisTone = prevNoteForThisTone;
              prevNoteForThisTone = null;
              noteStartPart = noteForThisTone.start + strumOffsetParts;
              passedEndOfNote = true;
            } else {
              break;
            }
          }
          let noteEndPart: number = noteForThisTone.end;
          if ((transition.isSeamless || forceContinueAtStart) && nextNoteForThisTone !== null) {
            noteEndPart = Math.min(partsPerBar, noteEndPart + strumOffsetParts);
          }
          if ((!transition.continues && !forceContinueAtStart) || prevNoteForThisTone === null) {
            strumOffsetParts += chord.strumParts;
          }
          const atNoteStart: boolean = Config.ticksPerPart * noteStartPart === currentTick;
          const matched = this.tempMatchedPitchTones[toneCount];
          const tone =
            matched ??
            this.reuseTone(
              toneList,
              toneCount,
              instrumentState,
              atNoteStart &&
                ((!transition.isSeamless && !forceContinueAtStart) || prevNoteForThisTone === null),
            );
          if (matched) {
            this.tempMatchedPitchTones[toneCount] = null;
            toneList.push(tone);
          }
          toneCount++;
          tone.pitches[0] = required(noteForThisTone.pitches[i]);
          tone.pitchCount = 1;
          tone.chordSize = noteForThisTone.pitches.length;
          tone.note = noteForThisTone;
          tone.noteStartPart = noteStartPart;
          tone.noteEndPart = noteEndPart;
          tone.prevNote = prevNoteForThisTone;
          tone.nextNote = nextNoteForThisTone;
          tone.prevNotePitchIndex = i;
          tone.nextNotePitchIndex = i;
          tone.atNoteStart = atNoteStart;
          tone.passedEndOfNote = passedEndOfNote;
          tone.forceContinueAtStart = forceContinueAtStart && prevNoteForThisTone !== null;
          tone.forceContinueAtEnd = forceContinueAtEnd && nextNoteForThisTone !== null;
          this.computeTone(song, samplesPerTick, tone, false, false);
        }
      }
    }
    while (toneList.length > toneCount) {
      const tone: Tone = required(toneList.pop());
      if (!tone.isOnLastTick) {
        this.releaseTone(instrumentState, tone);
      } else {
        this.freeTone(tone);
      }
    }
    this.clearTempMatchedPitchTones(toneCount, instrumentState);
  }

  private reuseTone(list: Tone[], index: number, state: InstrumentState, restart: boolean): Tone {
    const previous = list[index];
    if (previous) {
      if (!restart) {
        return previous;
      }
      if (previous.isOnLastTick) {
        this.freeTone(previous);
      } else {
        this.releaseTone(state, previous);
      }
    }
    const tone = this.newTone();
    list[index] = tone;
    return tone;
  }
  private clearTempMatchedPitchTones(toneCount: number, instrumentState: InstrumentState): void {
    for (let i: number = toneCount; i < this.tempMatchedPitchTones.length; i++) {
      const oldTone: Tone | null = this.tempMatchedPitchTones[i] ?? null;
      if (oldTone !== null) {
        if (oldTone.isOnLastTick) {
          this.freeTone(oldTone);
        } else {
          this.releaseTone(instrumentState, oldTone);
        }
        this.tempMatchedPitchTones[i] = null;
      }
    }
  }

  private playTone(bufferIndex: number, runLength: number, tone: Tone): void {
    const { instrumentState } = this;
    if (instrumentState.synthesizer !== null) {
      required(instrumentState.synthesizer)(
        required(this.tempMonoInstrumentSampleBuffer),
        bufferIndex,
        runLength,
        tone,
        instrumentState,
      );
    }
    tone.envelopeComputer.clearEnvelopes();
  }

  private computeTone(
    song: Song,
    samplesPerTick: number,
    tone: Tone,
    released: boolean,
    shouldFadeOutFast: boolean,
  ): void {
    computeTone(
      {
        song,
        samplesPerTick,
        samplesPerSecond: this.samplesPerSecond,
        instrumentState: this.instrumentState,
        bar: this.bar,
        tick: this.tick,
        ticksIntoBar: this.getTicksIntoBar(),
        currentPart: this.getCurrentPart(),
      },
      tone,
      released,
      shouldFadeOutFast,
    );
  }

  private getSamplesPerTick(): number {
    const beatsPerMinute: number = this.song.tempo;
    return this.getSamplesPerTickSpecificBPM(beatsPerMinute);
  }

  private getSamplesPerTickSpecificBPM(beatsPerMinute: number): number {
    const beatsPerSecond: number = normalizeTempo(beatsPerMinute) / 60;
    const partsPerSecond: number = Config.partsPerBeat * beatsPerSecond;
    const tickPerSecond: number = Config.ticksPerPart * partsPerSecond;
    const samplesPerTick = this.samplesPerSecond / tickPerSecond;
    return Number.isFinite(samplesPerTick) && samplesPerTick > 0 ? samplesPerTick : 1;
  }
}
