import {
  clearEffectState,
  editableEffectParameter,
  numberParameter,
  prepareEffectProcessor,
} from "./audio-effects";
import { envelopeValue } from "./audio-envelopes";
import { clamp, finite, TAU } from "./audio-math";
import type { Stereo } from "./audio-math";
import {
  defaultNoteContour,
  makeVoice,
  prepareVoiceParameters,
  readNoteContour,
  sourceSample,
  voiceEnvelopeValue,
  voiceParameter,
} from "./audio-voices";
import type { EnvelopeVoice, NoteContour, Voice, VoiceSlot } from "./audio-voices";
import {
  applyGlobalLane,
  AutomationBlock,
  evaluateAutomation,
  evaluateLane,
  initialGlobals,
} from "./automation";
import type { EffectiveGlobals } from "./automation";
import { Chorus } from "./chorus";
import { MAX_INSTRUMENT_VOLUME } from "./instruments";
import type { Effect, Envelope, Instrument } from "./instruments";
import { notesTie, required } from "./model";
import type { AutomationLane, Channel, Note, Song } from "./model";
import { StereoReverb } from "./reverb";
import { createNativeSynth, usesUpstreamSynth } from "./synth/adapter";
import type { NativeSynth } from "./synth/adapter";
// Envelope targets use stable instrument/effect/parameter identities, including filter points.
// Repeated effects have independent targets; view expansion never changes evaluation order.
const noPitches: number[] = [];
type EffectNote = {
  voice: EnvelopeVoice;
  note: Note | undefined;
  visit: number;
  frame: number;
  beatOffset: number;
  livePitches: readonly number[];
  liveNoteIds: readonly number[];
};
type SoundFontSend = {
  chorus?: Chorus;
  reverb?: StereoReverb;
};
type RuntimeEffect = Effect & {
  render?: ReturnType<typeof prepareEffectProcessor> | undefined;
};
type EffectEnvelopeBinding = { envelope: Envelope; parameter: string };
type RenderEffect = {
  source: Effect;
  id: string;
  runtime: RuntimeEffect;
  bindings: readonly EffectEnvelopeBinding[];
  skipped: boolean;
  syncRate: number | undefined;
  syncPhase: number;
};
type RenderEffectChain = {
  channelId: string;
  instrument: Instrument | undefined;
  envelopes: Envelope[] | undefined;
  steps: RenderEffect[];
  block: number;
};
export type RendererClock = {
  bar: number;
  beat: number;
  seconds: number;
  elapsedBeat: number;
  visitTicks: number;
  barVisit: number;
  fired: string[];
  sampleFrame: number;
  sequenceIndex: number;
};
export type RenderFrame = {
  bar: number;
  beat: number;
  seconds: number;
  elapsedBeat: number;
  barVisit: number;
  sequenceIndex: number;
  playing: boolean;
  globals: EffectiveGlobals;
};
export type RenderPlan = {
  frames: RenderFrame[];
  end: RendererClock;
  playing: boolean;
};
type PlayingWindow = { from: number; through: number };

const playingWindows = (plan: RenderPlan): ReadonlyMap<number, PlayingWindow> => {
  const windows = new Map<number, PlayingWindow>();
  for (const { bar, beat, playing } of plan.frames) {
    if (playing) {
      const window = windows.get(bar);
      if (window) {
        window.from = Math.min(window.from, beat);
        window.through = Math.max(window.through, beat);
      } else {
        windows.set(bar, { from: beat, through: beat });
      }
    }
  }
  return windows;
};
const nativeControlRuns = ({ frames }: RenderPlan): number[] => {
  const runs = [0];
  let [previous] = frames;
  for (let index = 1; index < frames.length; index++) {
    const frame = required(frames[index]);
    if (
      previous?.playing !== frame.playing ||
      previous.barVisit !== frame.barVisit ||
      previous.globals.tempo !== frame.globals.tempo
    ) {
      runs.push(index);
    }
    previous = frame;
  }
  runs.push(frames.length);
  return runs;
};
export type StemPlan = {
  plan: RenderPlan;
  readonly windows: ReadonlyMap<number, PlayingWindow>;
  readonly nativeRuns: readonly number[];
};
// These queries are shared by all stems on a worker, and only built for tracks
// that have to inspect the score or run native synthesis.
export const prepareStemPlan = (plan: RenderPlan): StemPlan => {
  let windows: ReadonlyMap<number, PlayingWindow> | null = null;
  let nativeRuns: readonly number[] | null = null;
  return {
    plan,
    get windows(): ReadonlyMap<number, PlayingWindow> {
      return (windows ??= playingWindows(plan));
    },
    get nativeRuns(): readonly number[] {
      return (nativeRuns ??= nativeControlRuns(plan));
    },
  };
};
export type SongRendererOptions = {
  channelIds?: ReadonlySet<string>;
  master?: boolean;
};
type NativeCache = {
  signature: string;
  native: NativeSynth;
  barVisit: number;
  nextBeat: number;
};
type NativeBuffers = {
  left: Float64Array;
  right: Float64Array;
};
type NativeBlock = NativeBuffers & {
  channel: Channel;
  instrumentId: string;
  sounded: boolean;
};
type RenderChannel = {
  channel: Channel;
  note: Note | undefined;
  noteFrom: number;
  noteUntil: number;
  block: number;
};
export class SongRenderer {
  public song: Song;
  public readonly sampleRate: number;
  public recording = false;
  public bar = 0;
  public beat = 0;
  public seconds = 0;
  public playing = true;
  public muted: ReadonlySet<string> = new Set();
  private readonly voices = new Map<string, Voice>();
  private readonly effectNotes = new Map<string, EffectNote>();
  private readonly instrumentVoices = new Map<string, Voice[]>();
  private sampleFrame = 0;
  private activeVoiceCount = 0;
  private renderBlock = 0;
  private activeRenderBlock = 0;
  private barVisit = 0;
  private readonly scheduledNotes = new Map<
    string,
    {
      note: Note;
      bar: number;
      transition: string;
      visit: number;
      frame: number;
      beatOffset: number;
      slots: Map<number, VoiceSlot>;
    }
  >();
  private readonly live = new Map<number, Channel>();
  private liveNoteId = 0;
  private readonly liveNoteIds = new Map<number, number>();
  private readonly livePitches = new Map<string, number[]>();
  private effectiveTempo = 150;
  private elapsedBeat = 0;
  private readonly sequence: number[] | null = null;
  private sequenceIndex = 0;
  private readonly fired = new Set<string>();
  private visitTicks = 0;
  private readonly runtimeEffects = new Map<string, RuntimeEffect>();
  private readonly effectChains = new WeakMap<Effect[], RenderEffectChain>();
  private readonly soundFontSends = new Map<string, SoundFontSend>();
  private readonly upstreamRenderers = new Map<string, NativeCache>();
  private nativeBlock: NativeBlock | null = null;
  private nativeBuffers: NativeBuffers | null = null;
  private nativeBlockFrame = 0;
  private upstreamSong: Song | null = null;
  private pitchChannels: Channel[] = [];
  private readonly soundingChannels = new Set<string>();
  private readonly noteContour: NoteContour = { ...defaultNoteContour };
  private readonly automation = new Map<string, Channel[]>();
  private globalAutomation: Channel[] = [];
  private automationBlock: AutomationBlock | undefined;
  private readonly targetAutomation = new WeakMap<Channel | Instrument, Channel[]>();
  private readonly effectEnvelopes = new WeakMap<
    Instrument,
    {
      envelopes: Envelope[];
      bindings: Map<string, Array<{ envelope: Envelope; parameter: string }>>;
    }
  >();
  // Synchronous block rendering consumes each pair before the next sample.
  // Direct sample() calls still return independently owned output arrays.
  private readonly blockOutput: Stereo = [0, 0];
  private readonly blockInput: Stereo = [0, 0];
  private readonly channelMix: Stereo = [0, 0];
  private readonly instrumentMix: Stereo = [0, 0];
  private renderChannels: RenderChannel[] = [];
  private renderBar = -1;
  private renderPlaying = false;
  private readonly channelIds: ReadonlySet<string> | undefined;
  private readonly renderMaster: boolean;
  public constructor(
    song: Song,
    sampleRate = 44_100,
    startBar = 0,
    sequence?: number[],
    options: SongRendererOptions = {},
  ) {
    this.channelIds = options.channelIds;
    this.renderMaster = options.master ?? true;
    this.song = song;
    this.sampleRate = sampleRate;
    this.bar = startBar;
    if (sequence) {
      this.sequence = sequence;
      this.bar = sequence[0] ?? 0;
    }
  }
  public get transportClock(): RendererClock {
    return {
      bar: this.bar,
      beat: this.beat,
      seconds: this.seconds,
      elapsedBeat: this.elapsedBeat,
      visitTicks: this.visitTicks,
      barVisit: this.barVisit,
      fired: [...this.fired],
      sampleFrame: this.sampleFrame,
      sequenceIndex: this.sequenceIndex,
    };
  }
  public synchronizeClock(clock: RendererClock): void {
    this.bar = clock.bar;
    this.beat = clock.beat;
    this.seconds = clock.seconds;
    this.elapsedBeat = clock.elapsedBeat;
    this.visitTicks = clock.visitTicks;
    this.barVisit = clock.barVisit;
    this.sampleFrame = clock.sampleFrame;
    this.sequenceIndex = clock.sequenceIndex;
    this.fired.clear();
    for (const event of clock.fired) {
      this.fired.add(event);
    }
    this.renderBar = -1;
  }
  public audition(channel: Channel, pitch: number): void {
    this.live.set(pitch, channel);
    this.liveNoteIds.set(pitch, ++this.liveNoteId);
    this.refreshLivePitches();
    this.renderBar = -1;
  }
  public release(pitch: number): void {
    this.live.delete(pitch);
    this.liveNoteIds.delete(pitch);
    this.refreshLivePitches();
    this.renderBar = -1;
  }
  public releaseAll(): void {
    this.live.clear();
    this.liveNoteIds.clear();
    this.refreshLivePitches();
    for (const voice of this.voices.values()) {
      if (voice.live) {
        this.removeVoice(voice);
      }
    }
  }
  public seek(bar: number): void {
    this.bar = clamp(Math.floor(bar), 0, this.song.barCount - 1);
    this.beat = 0;
    this.voices.clear();
    this.instrumentVoices.clear();
    this.scheduledNotes.clear();
    this.effectNotes.clear();
    this.fired.clear();
    this.visitTicks = 0;
    this.reset();
  }
  public reset(): void {
    for (const effect of this.runtimeEffects.values()) {
      clearEffectState(effect);
      effect.render = undefined;
    }
    this.runtimeEffects.clear();
    this.soundFontSends.clear();
    this.voices.clear();
    this.instrumentVoices.clear();
    this.scheduledNotes.clear();
    this.effectNotes.clear();
    this.upstreamRenderers.clear();
    this.nativeBuffers = null;
    this.soundingChannels.clear();
    this.renderBar = -1;
  }
  public sample(input?: Stereo, planned?: RenderFrame): Stereo {
    if (this.upstreamSong !== this.song) {
      this.refreshSong();
    }
    if (planned) {
      this.bar = planned.bar;
      this.beat = planned.beat;
      this.seconds = planned.seconds;
      this.elapsedBeat = planned.elapsedBeat;
      this.barVisit = planned.barVisit;
      this.sequenceIndex = planned.sequenceIndex;
      this.playing = planned.playing;
    }
    if (this.renderBar !== this.bar || this.renderPlaying !== this.playing) {
      this.renderChannels = [];
      for (const channel of this.pitchChannels) {
        if (
          (this.playing &&
            (channel.patterns[channel.cells[this.bar] ?? 0]?.notes.length ?? 0) > 0) ||
          this.soundingChannels.has(channel.id) ||
          this.livePitches.has(channel.id)
        ) {
          this.renderChannels.push({
            channel,
            note: undefined,
            noteFrom: 0,
            noteUntil: 0,
            block: 0,
          });
        }
      }
      this.renderBar = this.bar;
      this.renderPlaying = this.playing;
    }
    const globals = planned?.globals ?? this.frameGlobals();
    this.effectiveTempo = globals.tempo;
    const reuse = this.activeRenderBlock !== 0;
    let output: Stereo = input ?? (reuse ? this.blockOutput : [0, 0]);
    if (input === undefined) {
      output[0] = 0;
      output[1] = 0;
    }
    const frame = ++this.sampleFrame;
    this.activeVoiceCount = 0;
    for (const track of input === undefined ? this.renderChannels : []) {
      const { channel } = track;
      let [mixLeft, mixRight] = output;
      this.soundingChannels.add(channel.id);
      let note: Note | null | undefined = this.playing ? null : undefined;
      let contour: NoteContour | null = null;
      let channelOutput: Stereo = reuse ? this.channelMix : [0, 0];
      channelOutput[0] = 0;
      channelOutput[1] = 0;
      let hasChannelProcessing: boolean | null = null;
      const livePitches = this.livePitches.get(channel.id) ?? noPitches;
      for (const instrument of channel.instruments) {
        let instrumentOutput: Stereo = reuse ? this.instrumentMix : [0, 0];
        instrumentOutput[0] = 0;
        instrumentOutput[1] = 0;
        const nativeSource = usesUpstreamSynth(instrument);
        if (nativeSource) {
          const pastSong = this.recording && !this.sequence && this.bar >= this.song.barCount;
          if (pastSong && livePitches.length === 0 && !this.upstreamRenderers.has(instrument.id)) {
            continue;
          }
          hasChannelProcessing ??=
            channel.effects.some((effect) => effect.enabled) ||
            (this.targetAutomation.get(channel)?.some((auto) => auto.enabled) ?? false);
          let cached = this.upstreamRenderers.get(instrument.id);
          if (!cached) {
            if (
              (channel.patterns[channel.cells[this.bar] ?? 0]?.notes.length ?? 0) === 0 &&
              livePitches.length === 0
            ) {
              continue;
            }
            cached = this.nativeRenderer(channel, instrument);
          }
          const block = this.nativeBlock;
          if (block?.instrumentId === instrument.id) {
            instrumentOutput = [
              block.left[this.nativeBlockFrame] ?? 0,
              block.right[this.nativeBlockFrame] ?? 0,
            ];
          } else {
            if (!pastSong) {
              this.synchronizeNativeBar(cached, this.barVisit, this.bar, this.sequenceIndex);
            }
            instrumentOutput = cached.native.runtime.sample(
              this.playing && !pastSong,
              livePitches,
              globals.tempo,
            );
            cached.nextBeat = this.beat + globals.tempo / 60 / this.sampleRate;
          }
        } else {
          const activeBefore = this.activeVoiceCount;
          if (note === null) {
            note = this.findActiveNote(track);
          }
          if (note) {
            if (!contour) {
              contour = this.noteContour;
              readNoteContour(note, this.beat, contour);
            }
            let scheduled = this.scheduledNotes.get(instrument.id);
            if (
              scheduled?.note.id !== note.id ||
              scheduled.bar !== this.bar ||
              scheduled.visit !== this.barVisit ||
              scheduled.transition !== instrument.transition
            ) {
              const tied =
                scheduled?.visit === this.barVisit - 1 &&
                scheduled.frame === frame - 1 &&
                notesTie(scheduled.note, note, this.song.beatsPerBar);
              const slots = new Map<number, VoiceSlot>();
              let beatOffset = 0;
              if (tied && scheduled) {
                const interval = scheduled.note.pins.at(-1)?.interval ?? 0;
                for (const [pitch, slot] of scheduled.slots) {
                  slots.set(pitch + interval, slot);
                }
                beatOffset = scheduled.beatOffset + scheduled.note.end - scheduled.note.start;
              }
              scheduled = {
                note,
                bar: this.bar,
                visit: this.barVisit,
                frame,
                transition: instrument.transition,
                slots,
                beatOffset,
              };
              this.scheduledNotes.set(instrument.id, scheduled);
            }
            // Song edits clone note objects; their stable IDs preserve a tied
            // voice's inherited IDs and cumulative envelope beat offset.
            scheduled.note = note;
            scheduled.frame = frame;
            const { slots, beatOffset } = scheduled;
            let { pitches } = note;
            if (instrument.chords === "arpeggio" && pitches.length > 1) {
              const speed = instrument.arpeggioSpeed;
              const step = Math.floor(
                (beatOffset + this.beat - note.start) * this.song.rhythm * speed,
              );
              const index =
                pitches.length === 2 && !instrument.fastTwoNote
                  ? Math.floor(step / 2) % 2
                  : step % pitches.length;
              pitches = [pitches[index] ?? required(pitches[0])];
            }
            for (let index = 0; index < pitches.length; index++) {
              const pitch = required(pitches[index]);
              if (
                instrument.chords === "strum" &&
                beatOffset + this.beat - note.start < index / this.song.rhythm / 2
              ) {
                continue;
              }
              let slot = slots.get(pitch);
              if (slot === undefined) {
                const id =
                  instrument.transition === "continue" || instrument.transition === "slide"
                    ? JSON.stringify([channel.id, instrument.id, pitch])
                    : JSON.stringify([
                        channel.id,
                        instrument.id,
                        this.barVisit,
                        this.bar,
                        note.id,
                        pitch,
                      ]);
                slot = { id, voice: undefined };
                slots.set(pitch, slot);
              }
              const pair = this.synth(
                channel,
                instrument,
                pitch,
                slot.id,
                note,
                globals,
                beatOffset,
                contour,
                slot,
              );
              instrumentOutput[0] += pair[0];
              instrumentOutput[1] += pair[1];
            }
          }
          for (const pitch of livePitches) {
            const id = `live-${required(this.liveNoteIds.get(pitch))}-${instrument.id}`;
            const pair = this.synth(channel, instrument, pitch, id, undefined, globals);
            instrumentOutput[0] += pair[0];
            instrumentOutput[1] += pair[1];
          }
          const voices = this.instrumentVoices.get(instrument.id);
          // Held and live notes already rendered these voices. Scan only when
          // the instrument still has voices that could contribute release tails.
          if (voices && voices.length > this.activeVoiceCount - activeBefore) {
            for (const voice of voices) {
              if (
                voice.activeFrame === frame ||
                voice.soundFont?.finished === true ||
                (instrument.release < 0 && !voice.live)
              ) {
                continue;
              }
              voice.released ??= voice.age;
              const elapsed = voice.age - voice.released;
              const release = Math.max(0.003, instrument.release);
              if (elapsed >= release) {
                continue;
              }
              const { pitch } = voice;
              if (!Number.isFinite(pitch)) {
                continue;
              }
              const pair = this.synth(channel, instrument, pitch, voice.id, undefined, globals);
              const fade = (1 - elapsed / release) ** 2;
              instrumentOutput[0] += pair[0] * fade;
              instrumentOutput[1] += pair[1] * fade;
            }
          }
          if (instrument.type === "SoundFont" && instrument.presetEffects) {
            this.mixSoundFontSends(instrument, voices, instrumentOutput);
          }
        }
        if (instrument.effects.length > 0) {
          instrumentOutput = this.chain(
            instrumentOutput,
            instrument.effects,
            channel,
            instrument,
            this.effectEnvelopeVoice(track, instrument, livePitches),
          );
        }
        instrumentOutput = this.auto(instrumentOutput, this.targetAutomation.get(instrument));
        // Upstream rounds the running stereo sum once per instrument, not
        // each instrument in isolation. Preserve the unrounded mix contribution.
        if (nativeSource && hasChannelProcessing === false) {
          mixLeft = Math.fround(mixLeft + instrumentOutput[0]);
          mixRight = Math.fround(mixRight + instrumentOutput[1]);
        } else {
          channelOutput[0] = Math.fround(channelOutput[0] + instrumentOutput[0]);
          channelOutput[1] = Math.fround(channelOutput[1] + instrumentOutput[1]);
        }
      }
      channelOutput = this.chain(channelOutput, channel.effects, channel);
      channelOutput = this.auto(channelOutput, this.targetAutomation.get(channel));
      // Gate the mix after advancing the track's voices, native transport and effects.
      if (!this.muted.has(channel.id)) {
        output[0] = Math.fround(mixLeft + channelOutput[0]);
        output[1] = Math.fround(mixRight + channelOutput[1]);
      }
    }
    // Voices that rendered this frame remain in both indexes.
    if (this.voices.size > this.activeVoiceCount) {
      for (const voice of this.voices.values()) {
        if (voice.activeFrame !== frame) {
          voice.released ??= voice.age;
          this.removeVoice(voice);
        }
      }
    }
    if (this.renderMaster) {
      output = this.auto(output, this.automation.get("song"));
      const gain = globals.volume / 100;
      const left = Math.fround(Math.fround(output[0]) * gain);
      const right = Math.fround(Math.fround(output[1]) * gain);
      if (reuse) {
        output[0] = left;
        output[1] = right;
      } else {
        output = [left, right];
      }
    }
    if (!planned) {
      this.advanceClock(globals.tempo);
    }
    return output;
  }
  // Prepare one shared clock/global-automation pass for every track worker.
  // Synth voices and effect histories remain untouched here.
  public preparePlan(frames: number, stopAtEnd = false): RenderPlan {
    if (this.upstreamSong !== this.song) {
      this.refreshSong();
    }
    const previous = this.automationBlock;
    this.automationBlock = this.prepareAutomationBlock();
    try {
      const planned: RenderFrame[] = [];
      const fixedGlobals = this.globalAutomation.length === 0 ? this.frameGlobals() : undefined;
      for (let frame = 0; frame < frames; frame++) {
        if (stopAtEnd && !this.playing) {
          break;
        }
        const globals = fixedGlobals ?? this.frameGlobals();
        planned.push({
          bar: this.bar,
          beat: this.beat,
          seconds: this.seconds,
          elapsedBeat: this.elapsedBeat,
          barVisit: this.barVisit,
          sequenceIndex: this.sequenceIndex,
          playing: this.playing,
          globals,
        });
        this.advanceClock(globals.tempo);
      }
      return { frames: planned, end: this.transportClock, playing: this.playing };
    } finally {
      this.automationBlock = previous;
    }
  }
  public process(left: Float32Array, right: Float32Array, plan?: RenderPlan): void {
    this.processBlock(left, right, false, plan);
  }
  // Apply song effects and volume once to the combined stems.
  public processMix(left: Float32Array, right: Float32Array, plan?: RenderPlan): void {
    this.processBlock(left, right, true, plan);
  }
  // Return false only when the entire block was known to produce silence.
  public processStem(left: Float32Array, right: Float32Array, block: StemPlan): boolean {
    return this.processBlock(left, right, false, block.plan, block);
  }
  public skipSilentStem(block: StemPlan): boolean {
    if (this.renderMaster || this.voices.size > 0 || this.livePitches.size > 0) {
      return false;
    }
    if (this.upstreamSong !== this.song) {
      this.refreshSong();
    }
    if (this.upstreamRenderers.size > 0 || this.pitchChannels.length !== 1) {
      return false;
    }
    const channel = required(this.pitchChannels[0]);
    const hasEffects = this.hasTrackEffects(channel);
    if (hasEffects && this.soundingChannels.has(channel.id)) {
      return false;
    }
    // Native runtimes start at the first frame of a populated bar. Effects
    // can also generate output before its first note or after its last one.
    const needsWholeBar = hasEffects || channel.instruments.some(usesUpstreamSynth);
    for (const [bar, { from, through }] of block.windows) {
      const notes = channel.patterns[channel.cells[bar] ?? 0]?.notes;
      if (notes && notes.length > 0) {
        if (needsWholeBar || notes.some((note) => note.start <= through && note.end > from)) {
          return false;
        }
        // The scalar renderer would visit this channel during the rest. Keep
        // that history in case an edit later adds an effect to the channel.
        this.soundingChannels.add(channel.id);
      }
    }
    this.finishRenderPlan(block.plan, block.plan.frames.length);
    return true;
  }
  private hasTrackEffects(channel: Channel): boolean {
    const hasEffects = (target: Channel | Instrument): boolean =>
      target.effects.length > 0 ||
      this.targetAutomation.get(target)?.some((auto) => auto.effects.length > 0) === true;
    return (
      hasEffects(channel) ||
      channel.instruments.some(
        (instrument) =>
          hasEffects(instrument) || (instrument.type === "SoundFont" && instrument.presetEffects),
      )
    );
  }
  private findActiveNote(track: RenderChannel): Note | undefined {
    const { beat, activeRenderBlock } = this;
    if (
      activeRenderBlock !== 0 &&
      track.block === activeRenderBlock &&
      beat >= track.noteFrom &&
      beat < track.noteUntil
    ) {
      return track.note;
    }
    const { channel } = track;
    const notes = channel.patterns[channel.cells[this.bar] ?? 0]?.notes;
    let until = Infinity;
    let active: Note | null = null;
    if (notes) {
      for (const note of notes) {
        if (beat >= note.start && beat < note.end) {
          active = note;
          until = Math.min(until, note.end);
          break;
        }
        // An earlier entry may become active before the current note ends.
        if (note.start > beat && note.start < until) {
          until = note.start;
        }
      }
    }
    track.note = active ?? undefined;
    track.noteFrom = beat;
    track.noteUntil = until;
    track.block = activeRenderBlock;
    return track.note;
  }
  private prepareAutomationBlock(): AutomationBlock | undefined {
    if (this.automation.size > 0) {
      return new AutomationBlock(
        this.automation.get("song") ?? [],
        this.globalAutomation,
        this.muted,
      );
    }
    return undefined;
  }
  private frameGlobals(): EffectiveGlobals {
    if (this.playing && this.globalAutomation.length > 0) {
      if (!this.automationBlock) {
        return evaluateAutomation(
          this.song,
          this.bar,
          this.beat,
          this.muted,
          this.globalAutomation,
        );
      }
      const result = initialGlobals(this.song);
      for (const { target, read } of this.automationBlock.forBar(this.bar).lanes) {
        const value = read(this.beat);
        if (value !== undefined) {
          applyGlobalLane(result, target, value);
        }
      }
      return result;
    }
    return initialGlobals(this.song);
  }
  private fireNextBar(lane: AutomationLane): boolean {
    let fired = false;
    for (const point of lane.points) {
      if (point.time <= this.beat && point.time >= 0) {
        const id = `${lane.id}-${point.time}`;
        if (!this.fired.has(id)) {
          this.fired.add(id);
          fired = true;
        }
      }
    }
    return fired;
  }
  private nextBarFromAutomation(): boolean {
    let nextBar = false;
    if (this.automationBlock) {
      for (const lane of this.automationBlock.forBar(this.bar).nextBar) {
        nextBar = this.fireNextBar(lane) || nextBar;
      }
    } else {
      for (const channel of this.automation.get("song") ?? []) {
        if (channel.enabled && !this.muted.has(channel.id)) {
          for (const lane of channel.patterns[channel.cells[this.bar] ?? 0]?.lanes ?? []) {
            if (lane.enabled && lane.target === "nextBar") {
              nextBar = this.fireNextBar(lane) || nextBar;
            }
          }
        }
      }
    }
    return nextBar;
  }
  private advanceClock(tempo: number): void {
    if (this.playing) {
      const nextBar =
        this.visitTicks >= (this.sampleRate * 60) / tempo / 24 && this.nextBarFromAutomation();
      this.beat += tempo / 60 / this.sampleRate;
      this.visitTicks++;
      if (nextBar || this.beat >= this.song.beatsPerBar - 1e-9) {
        this.advance();
      }
    }
    this.seconds += 1 / this.sampleRate;
    this.elapsedBeat += tempo / 60 / this.sampleRate;
  }
  private processBlock(
    left: Float32Array,
    right: Float32Array,
    mix: boolean,
    plan?: RenderPlan,
    stem?: StemPlan,
  ): boolean {
    if (plan && plan.frames.length !== left.length) {
      throw new Error("Audio render plan length does not match the output block.");
    }
    // Edits cannot interleave a synchronous block. Share graph preparation;
    // note scheduling, envelopes and target automation still advance every sample.
    if (this.upstreamSong !== this.song) {
      this.refreshSong();
    }
    const previousAutomation = this.automationBlock;
    this.automationBlock = this.prepareAutomationBlock();
    const previous = this.activeRenderBlock;
    const previousNative = this.nativeBlock;
    const previousNativeFrame = this.nativeBlockFrame;
    this.activeRenderBlock = ++this.renderBlock;
    try {
      // With no song effects, scale the mixed block directly from the volume plan.
      if (
        mix &&
        plan &&
        this.renderMaster &&
        this.pitchChannels.length === 0 &&
        this.voices.size === 0 &&
        this.automation
          .get("song")
          ?.some(
            (channel) =>
              channel.enabled && !this.muted.has(channel.id) && channel.effects.length > 0,
          ) !== true
      ) {
        for (let i = 0; i < left.length; i++) {
          const { globals } = required(plan.frames[i]);
          const gain = globals.volume / 100;
          left[i] = (left[i] ?? 0) * gain;
          right[i] = (right[i] ?? 0) * gain;
        }
        this.finishRenderPlan(plan, left.length);
        return true;
      }
      this.nativeBlock = !mix && plan ? this.prepareNativeBlock(plan, previous === 0, stem) : null;
      if (plan) {
        const sounded = this.copyNativeStem(left, right, plan);
        if (sounded !== null) {
          return sounded;
        }
      }
      for (let i = 0; i < left.length; i++) {
        this.nativeBlockFrame = i;
        const input = mix ? this.blockInput : undefined;
        if (input) {
          input[0] = left[i] ?? 0;
          input[1] = right[i] ?? 0;
        }
        const pair = this.sample(input, plan?.frames[i]);
        [left[i], right[i]] = pair;
      }
      if (plan) {
        this.finishRenderPlan(plan);
      }
      return true;
    } finally {
      this.automationBlock = previousAutomation;
      this.activeRenderBlock = previous;
      this.nativeBlock = previousNative;
      this.nativeBlockFrame = previousNativeFrame;
    }
  }
  private finishRenderPlan(plan: RenderPlan, skippedFrames = 0): void {
    // The clock plan advances no voices. Preserve the stem's sample counter
    // and account for frames that bypassed the per-sample renderer.
    const sampleFrame = this.sampleFrame + skippedFrames;
    this.synchronizeClock(plan.end);
    this.sampleFrame = sampleFrame;
    this.playing = plan.playing;
  }
  private nativeRenderer(
    channel: Channel,
    instrument: Instrument,
    bar = this.bar,
    beat = this.beat,
    sequenceIndex = this.sequenceIndex,
    barVisit = this.barVisit,
  ): NativeCache {
    let cached = this.upstreamRenderers.get(instrument.id);
    if (!cached) {
      const native = createNativeSynth(
        this.song,
        channel,
        instrument,
        this.sampleRate,
        envelopeValue,
        this.sequence ?? undefined,
      );
      const seekBar = this.sequence ? sequenceIndex : Math.min(bar, this.song.barCount - 1);
      native.runtime.seek(seekBar + beat / this.song.beatsPerBar);
      cached = {
        signature: this.nativeSignature(channel, instrument),
        native,
        barVisit,
        nextBeat: beat,
      };
      this.configureNativeLoop(cached, bar);
      this.upstreamRenderers.set(instrument.id, cached);
    }
    return cached;
  }
  private configureNativeLoop(cached: NativeCache, bar: number): void {
    let { loopEnd } = this.song;
    if (this.sequence) {
      loopEnd = this.sequence.length;
    } else if (this.recording) {
      loopEnd = this.song.barCount + 1;
    } else if (bar >= this.song.loopEnd) {
      loopEnd = this.song.barCount;
    }
    cached.native.runtime.setLoop(
      this.sequence || this.recording ? 0 : this.song.loopStart,
      loopEnd,
    );
  }
  private synchronizeNativeBar(
    cached: NativeCache,
    barVisit: number,
    bar: number,
    sequenceIndex: number,
  ): void {
    if (cached.barVisit !== barVisit) {
      this.configureNativeLoop(cached, bar);
      // The native score advances full bars itself. Only an early transport
      // transition needs a jump, including a loop back to the same source bar.
      if (cached.nextBeat < this.song.beatsPerBar - 1e-9) {
        cached.native.runtime.jumpToBar(this.sequence ? sequenceIndex : bar);
      }
      cached.barVisit = barVisit;
    }
  }
  private prepareNativeBlock(
    plan: RenderPlan,
    reuseBuffers: boolean,
    stem?: StemPlan,
  ): NativeBlock | null {
    if (this.upstreamSong !== this.song) {
      this.refreshSong();
    }
    // Independent track stems can batch their native source without changing
    // inter-instrument random draw order. Mixed/layered renderers stay scalar.
    if (this.renderMaster || this.pitchChannels.length !== 1) {
      return null;
    }
    const channel = required(this.pitchChannels[0]);
    const [instrument] = channel.instruments;
    if (channel.instruments.length !== 1 || !instrument || !usesUpstreamSynth(instrument)) {
      return null;
    }
    const pitches = this.livePitches.get(channel.id) ?? noPitches;
    const start = this.upstreamRenderers.has(instrument.id)
      ? 0
      : plan.frames.findIndex(
          (frame) =>
            pitches.length > 0 ||
            (frame.playing &&
              (channel.patterns[channel.cells[frame.bar] ?? 0]?.notes.length ?? 0) > 0),
        );
    if (start < 0 || start >= plan.frames.length) {
      return null;
    }
    const runs = stem?.nativeRuns ?? nativeControlRuns(plan);
    let firstRun = 0;
    while (required(runs[firstRun + 1]) <= start) {
      firstRun++;
    }
    // Continuous control ramps cannot share a fixed-control native run.
    if ((plan.frames.length - start) / (runs.length - 1 - firstRun) < 32) {
      return null;
    }
    const first = required(plan.frames[start]);
    const cached = this.nativeRenderer(
      channel,
      instrument,
      first.bar,
      first.beat,
      first.sequenceIndex,
      first.barVisit,
    );
    let buffers = reuseBuffers ? this.nativeBuffers : null;
    if (!buffers || buffers.left.length < plan.frames.length) {
      buffers = {
        left: new Float64Array(plan.frames.length),
        right: new Float64Array(plan.frames.length),
      };
      if (reuseBuffers) {
        this.nativeBuffers = buffers;
      }
    }
    const { left, right } = buffers;
    if (start > 0) {
      left.fill(0, 0, start);
      right.fill(0, 0, start);
    }
    let sounded = false;
    for (let run = firstRun; run < runs.length - 1; run++) {
      const from = run === firstRun ? start : required(runs[run]);
      const to = required(runs[run + 1]);
      const frame = required(plan.frames[from]);
      const pastSong = this.recording && !this.sequence && frame.bar >= this.song.barCount;
      if (!pastSong) {
        this.synchronizeNativeBar(cached, frame.barVisit, frame.bar, frame.sequenceIndex);
      }
      sounded =
        cached.native.runtime.process(
          left.subarray(from, to),
          right.subarray(from, to),
          frame.playing && !pastSong,
          pitches,
          frame.globals.tempo,
        ) || sounded;
      const last = required(plan.frames[to - 1]);
      cached.nextBeat = last.beat + last.globals.tempo / 60 / this.sampleRate;
    }
    return { channel, instrumentId: instrument.id, left, right, sounded };
  }
  private copyNativeStem(
    left: Float32Array,
    right: Float32Array,
    plan: RenderPlan,
  ): boolean | null {
    const block = this.nativeBlock;
    if (!block || block.channel.effects.length > 0 || this.voices.size > 0) {
      return null;
    }
    const cached = this.upstreamRenderers.get(block.instrumentId);
    const [instrument] = block.channel.instruments;
    if (!cached || !instrument || instrument.effects.length > 0) {
      return null;
    }
    for (const target of [block.channel, instrument]) {
      if (
        this.targetAutomation
          .get(target)
          ?.some(
            (channel) =>
              channel.enabled && !this.muted.has(channel.id) && channel.effects.length > 0,
          ) === true
      ) {
        return null;
      }
    }
    // The embedded synth already applies instrument gain and source envelopes.
    // A dry single-source stem needs no per-sample editor graph traversal.
    const audible = block.sounded && !this.muted.has(block.channel.id);
    if (audible) {
      for (let frame = 0; frame < left.length; frame++) {
        left[frame] = (block.left[frame] ?? 0) + 0;
        right[frame] = (block.right[frame] ?? 0) + 0;
      }
    } else {
      left.fill(0);
      right.fill(0);
    }
    this.finishRenderPlan(plan, left.length);
    this.soundingChannels.add(block.channel.id);
    return audible;
  }
  private nativeSignature(channel: Channel, instrument: Instrument): string {
    const { key, beatsPerBar, tempo, patternCount, barCount } = this.song;
    return JSON.stringify([
      key,
      beatsPerBar,
      tempo,
      patternCount,
      barCount,
      channel.cells,
      channel.patterns,
      instrument,
    ]);
  }
  private refreshSong(): void {
    this.pitchChannels = [];
    this.automation.clear();
    const retained = new Set<string>();
    for (const channel of this.song.channels) {
      if (channel.kind === "automation") {
        const { kind, channelId, instrumentId } = channel.target;
        const key =
          kind === "song" ? kind : `${kind}:${kind === "channel" ? channelId : instrumentId}`;
        const channels = this.automation.get(key) ?? [];
        channels.push(channel);
        this.automation.set(key, channels);
        continue;
      }
      if (this.channelIds !== undefined && !this.channelIds.has(channel.id)) {
        continue;
      }
      this.pitchChannels.push(channel);
      for (const instrument of channel.instruments) {
        const cached = this.upstreamRenderers.get(instrument.id);
        if (cached && usesUpstreamSynth(instrument)) {
          const signature = this.nativeSignature(channel, instrument);
          if (cached.signature !== signature) {
            createNativeSynth(
              this.song,
              channel,
              instrument,
              this.sampleRate,
              envelopeValue,
              this.sequence ?? undefined,
              cached.native,
            );
            cached.signature = signature;
          }
          this.configureNativeLoop(cached, this.bar);
          retained.add(instrument.id);
        }
      }
    }
    const instruments = new Set<string>();
    const sendsToRetain = new Set<string>();
    const effectsToRetain = new Set<string>();
    for (const channel of this.song.channels) {
      if (
        channel.kind !== "automation" &&
        this.channelIds !== undefined &&
        !this.channelIds.has(channel.id)
      ) {
        continue;
      }
      const retainEffects = (owner: string, effects: Effect[]): void => {
        for (const effect of effects) {
          effectsToRetain.add(JSON.stringify([owner, effect.id]));
        }
      };
      retainEffects(JSON.stringify(["channel", channel.id]), channel.effects);
      for (const instrument of channel.instruments) {
        instruments.add(instrument.id);
        retainEffects(
          JSON.stringify(["instrument", channel.id, instrument.id]),
          instrument.effects,
        );
        if (instrument.type === "SoundFont" && instrument.presetEffects) {
          sendsToRetain.add(instrument.id);
        }
      }
    }
    for (const [key, effect] of this.runtimeEffects) {
      if (!effectsToRetain.has(key)) {
        clearEffectState(effect);
        effect.render = undefined;
        this.runtimeEffects.delete(key);
      }
    }
    for (const id of this.soundFontSends.keys()) {
      if (!sendsToRetain.has(id)) {
        this.soundFontSends.delete(id);
      }
    }
    for (const id of this.scheduledNotes.keys()) {
      if (!instruments.has(id)) {
        this.scheduledNotes.delete(id);
      }
    }
    for (const id of this.effectNotes.keys()) {
      if (!instruments.has(id)) {
        this.effectNotes.delete(id);
      }
    }
    for (const [id, voices] of this.instrumentVoices) {
      if (!instruments.has(id)) {
        for (const voice of voices) {
          this.voices.delete(voice.id);
        }
        this.instrumentVoices.delete(id);
      }
    }
    for (const id of this.upstreamRenderers.keys()) {
      if (!retained.has(id)) {
        this.upstreamRenderers.delete(id);
      }
    }
    for (const channel of this.pitchChannels) {
      this.targetAutomation.set(channel, this.automation.get(`channel:${channel.id}`) ?? []);
      for (const instrument of channel.instruments) {
        this.targetAutomation.set(
          instrument,
          this.automation.get(`instrument:${instrument.id}`) ?? [],
        );
      }
    }
    this.globalAutomation = (this.automation.get("song") ?? []).filter((channel) =>
      Object.values(channel.patterns).some((pattern) =>
        pattern.lanes.some((lane) => lane.effectId === undefined || lane.effectId === ""),
      ),
    );
    this.upstreamSong = this.song;
    this.renderBar = -1;
  }
  private advance(): void {
    this.barVisit++;
    if (this.sequence) {
      this.sequenceIndex++;
      if (this.sequenceIndex >= this.sequence.length) {
        this.playing = false;
        return;
      }
      this.bar = this.sequence[this.sequenceIndex] ?? 0;
    } else {
      this.bar++;
      if (!this.recording && (this.bar === this.song.loopEnd || this.bar >= this.song.barCount)) {
        this.bar = this.song.loopStart;
      }
    }
    this.beat = 0;
    this.fired.clear();
    this.visitTicks = 0;
  }
  private refreshLivePitches(): void {
    this.livePitches.clear();
    for (const [pitch, channel] of this.live) {
      let pitches = this.livePitches.get(channel.id);
      if (!pitches) {
        pitches = [];
        this.livePitches.set(channel.id, pitches);
      }
      pitches.push(pitch);
    }
    for (const channel of this.song.channels) {
      const pitches = this.livePitches.get(channel.id) ?? noPitches;
      const noteIds =
        pitches.length > 0
          ? pitches.map((pitch) => required(this.liveNoteIds.get(pitch)))
          : noPitches;
      for (const instrument of channel.instruments) {
        const effectNote = this.effectNotes.get(instrument.id);
        // Preserve each overlapping handoff when events arrive between render
        // calls, before the intermediate chord can disappear from the snapshot.
        if (effectNote?.liveNoteIds.some((id) => noteIds.includes(id)) === true) {
          effectNote.livePitches = pitches;
          effectNote.liveNoteIds = noteIds;
        }
        this.upstreamRenderers.get(instrument.id)?.native.runtime.setLivePitches(pitches);
      }
    }
  }
  private effectEnvelopeVoice(
    track: RenderChannel,
    instrument: Instrument,
    livePitches: number[],
  ): EnvelopeVoice | undefined {
    if (
      !instrument.envelopes.some(
        (envelope) => envelope.enabled && envelope.target.startsWith("effect:"),
      )
    ) {
      return undefined;
    }
    const livePitch = livePitches.at(-1);
    const note = this.playing && livePitch === undefined ? this.findActiveNote(track) : undefined;
    let state = this.effectNotes.get(instrument.id);
    const liveNoteIds =
      state?.livePitches === livePitches
        ? state.liveNoteIds
        : livePitches.map((pitch) => required(this.liveNoteIds.get(pitch)));
    const continuingLive =
      livePitch !== undefined &&
      (state?.liveNoteIds.some((id) => liveNoteIds.includes(id)) ?? false);
    const changed =
      livePitch !== undefined
        ? !continuingLive
        : (state?.liveNoteIds.length ?? 0) > 0 ||
          state?.note?.id !== note?.id ||
          state?.visit !== this.barVisit;
    const held = note !== undefined || livePitch !== undefined;
    if (held && (state === undefined || state.voice.released !== undefined || changed)) {
      const tied =
        note !== undefined &&
        state?.note !== undefined &&
        state.visit === this.barVisit - 1 &&
        state.frame === this.sampleFrame - 1 &&
        notesTie(state.note, note, this.song.beatsPerBar);
      const previous = tied ? required(state) : undefined;
      const voice: EnvelopeVoice = previous?.voice ?? {
        age: -1 / this.sampleRate,
        beatAge: 0,
        sharedTime: 0,
        sharedElapsedBeat: 0,
        tempo: this.effectiveTempo,
        expression: 1,
        sharedBeat: 0,
        released: undefined,
        midiKey: 60,
      };
      state = {
        voice,
        note,
        livePitches,
        liveNoteIds,
        visit: this.barVisit,
        frame: this.sampleFrame,
        beatOffset: previous
          ? previous.beatOffset + this.song.beatsPerBar - required(previous.note).start
          : 0,
      };
      this.effectNotes.set(instrument.id, state);
    }
    if (!state) {
      return undefined;
    }
    // Chord edits preserve a continuously held live envelope. Note identities
    // still distinguish a physical off/on pair between consecutive render calls.
    state.livePitches = livePitches;
    state.liveNoteIds = liveNoteIds;
    const { voice } = state;
    voice.age += 1 / this.sampleRate;
    if (!held) {
      voice.released ??= voice.age;
    }
    voice.sharedTime = this.seconds;
    voice.sharedElapsedBeat = this.elapsedBeat;
    voice.tempo = this.effectiveTempo;
    voice.sharedBeat = this.bar * this.song.beatsPerBar + this.beat;
    if (note) {
      readNoteContour(note, this.beat, this.noteContour);
      voice.expression = this.noteContour.volume;
      voice.midiKey = (note.pitches.at(-1) ?? 48) + this.song.key + 12;
      voice.beatAge = state.beatOffset + this.beat - note.start;
    } else {
      voice.beatAge += this.effectiveTempo / 60 / this.sampleRate;
      if (livePitch !== undefined) {
        voice.midiKey = livePitch + this.song.key + 12;
      }
    }
    state.frame = this.sampleFrame;
    return voice;
  }
  private effectEnvelopeBindings(
    instrument: Instrument,
    effect: Effect,
  ): ReadonlyArray<{ envelope: Envelope; parameter: string }> {
    // Editor changes replace instruments/envelope arrays. Enabled flags and values
    // stay live; only the stable target-to-parameter bindings are prepared here.
    let prepared = this.effectEnvelopes.get(instrument);
    if (prepared?.envelopes !== instrument.envelopes) {
      prepared = { envelopes: instrument.envelopes, bindings: new Map() };
      this.effectEnvelopes.set(instrument, prepared);
    }
    let bindings = prepared.bindings.get(effect.id);
    if (!bindings) {
      bindings = [];
      const prefix = `effect:${effect.id}:`;
      for (const envelope of instrument.envelopes) {
        if (envelope.target.startsWith(prefix)) {
          bindings.push({ envelope, parameter: envelope.target.slice(prefix.length) });
        }
      }
      prepared.bindings.set(effect.id, bindings);
    }
    return bindings;
  }
  private chain(
    input: Stereo,
    effects: Effect[],
    channel: Channel,
    instrument?: Instrument,
    voice?: EnvelopeVoice,
  ): Stereo {
    if (effects.length === 0) {
      return input;
    }
    let prepared = this.effectChains.get(effects);
    const block = this.activeRenderBlock;
    const trusted =
      block !== 0 &&
      prepared?.block === block &&
      prepared.channelId === channel.id &&
      prepared.instrument === instrument &&
      prepared.envelopes === instrument?.envelopes;
    if (
      !trusted &&
      (prepared?.channelId !== channel.id ||
        prepared.instrument !== instrument ||
        prepared.envelopes !== instrument?.envelopes)
    ) {
      prepared = undefined;
    }
    if (!prepared) {
      prepared = {
        channelId: channel.id,
        instrument,
        envelopes: instrument?.envelopes,
        steps: [],
        block: 0,
      };
      this.effectChains.set(effects, prepared);
    }
    if (!trusted) {
      prepared.steps.length = effects.length;
      prepared.block = block;
    }
    const lanes =
      channel.kind === "automation"
        ? channel.patterns[channel.cells[this.bar] ?? 0]?.lanes
        : undefined;
    let owner: string | null = null;
    let output = input;
    for (let index = 0; index < effects.length; index++) {
      const effect = required(effects[index]);
      let step = prepared.steps[index];
      if (!trusted) {
        owner ??= JSON.stringify(
          instrument ? ["instrument", channel.id, instrument.id] : ["channel", channel.id],
        );
        const key = JSON.stringify([owner, effect.id]);
        if (
          step?.source !== effect ||
          step.id !== effect.id ||
          this.runtimeEffects.get(key) !== step.runtime
        ) {
          let runtime = this.runtimeEffects.get(key);
          if (!runtime) {
            runtime = { ...effect, parameters: effect.parameters };
            this.runtimeEffects.set(key, runtime);
          }
          step = {
            source: effect,
            id: effect.id,
            runtime,
            bindings: instrument ? this.effectEnvelopeBindings(instrument, effect) : [],
            skipped: false,
            syncRate: undefined,
            syncPhase: 0,
          };
          prepared.steps[index] = step;
        }
        const { runtime } = step;
        step.skipped = !effect.enabled;
        if (!effect.enabled) {
          clearEffectState(runtime);
          runtime.render = undefined;
        }
        if (step.skipped) {
          continue;
        }
        if (runtime.type !== effect.type) {
          clearEffectState(runtime);
          runtime.type = effect.type;
          runtime.render = undefined;
        }
        if (runtime.parameters !== effect.parameters) {
          runtime.parameters = effect.parameters;
        }
        runtime.enabled = true;
        runtime.render ??= prepareEffectProcessor(runtime, this.sampleRate);
        step.syncRate =
          effect.parameters["sync"] === "Cycles per beat" && editableEffectParameter(effect, "sync")
            ? numberParameter(effect, "rate", 2)
            : undefined;
        step.syncPhase = (numberParameter(effect, "phase", 0) * Math.PI) / 180;
      }
      step = required(step);
      if (step.skipped) {
        continue;
      }
      let overrides: Record<string, number> | null = null;
      if (lanes) {
        for (const lane of lanes) {
          if (lane.effectId === effect.id) {
            const value = this.automationBlock
              ? this.automationBlock.read(lane, this.beat)
              : evaluateLane(lane, this.beat);
            if (value !== undefined) {
              (overrides ??= {})[lane.target] = value;
            }
          }
        }
      }
      if (instrument && voice) {
        for (const { envelope, parameter } of step.bindings) {
          if (!envelope.enabled) {
            continue;
          }
          const base =
            typeof effect.parameters[parameter] === "number" ? effect.parameters[parameter] : 1;
          overrides ??= {};
          overrides[parameter] =
            (overrides[parameter] ?? base) *
            voiceEnvelopeValue(envelope, voice, voice.beatAge, voice.expression);
        }
      }
      if (step.syncRate !== undefined) {
        const rate = overrides?.["rate"] ?? step.syncRate;
        const phase = overrides?.["phase"];
        const phaseRadians = phase === undefined ? step.syncPhase : (phase * Math.PI) / 180;
        (overrides ??= {})["phaseRadians"] =
          (this.bar * this.song.beatsPerBar + this.beat) * rate * TAU + phaseRadians;
      }
      output = required(step.runtime.render)(
        output,
        this.seconds,
        overrides ?? undefined,
        this.effectiveTempo,
      );
    }
    return output;
  }
  private auto(input: Stereo, channels: readonly Channel[] | undefined): Stereo {
    let output = input;
    if (channels) {
      for (const channel of channels) {
        if (channel.enabled && !this.muted.has(channel.id)) {
          output = this.chain(output, channel.effects, channel);
        }
      }
    }
    return output;
  }
  private removeVoice(voice: Voice): void {
    this.voices.delete(voice.id);
    const group = required(this.instrumentVoices.get(voice.instrumentId));
    group.splice(group.indexOf(voice), 1);
    if (group.length === 0) {
      this.instrumentVoices.delete(voice.instrumentId);
    }
  }
  private mixSoundFontSends(
    instrument: Instrument,
    voices: readonly Voice[] | undefined,
    output: Stereo,
  ): void {
    let sends = this.soundFontSends.get(instrument.id);
    if (!sends) {
      sends = {};
      this.soundFontSends.set(instrument.id, sends);
    }
    let reverbLeft = 0;
    let reverbRight = 0;
    let chorusLeft = 0;
    let chorusRight = 0;
    if (voices) {
      for (const voice of voices) {
        reverbLeft += voice.sfReverbL;
        reverbRight += voice.sfReverbR;
        chorusLeft += voice.sfChorusL;
        chorusRight += voice.sfChorusR;
        voice.sfReverbL = 0;
        voice.sfReverbR = 0;
        voice.sfChorusL = 0;
        voice.sfChorusR = 0;
      }
    }
    const gain = instrument.volume * 0.15;
    if (sends.reverb || reverbLeft !== 0 || reverbRight !== 0) {
      sends.reverb ??= new StereoReverb(this.sampleRate);
      const { reverb } = sends;
      reverb.process(
        clamp(reverbLeft, -1e6, 1e6),
        clamp(reverbRight, -1e6, 1e6),
        2,
        clamp(5000, 20, this.sampleRate * 0.45),
        0.65,
      );
      // Keep the same rounding as the standard dry-plus-wet reverb return.
      output[0] += (finite(reverbLeft + reverb.output[0]) - reverbLeft) * gain;
      output[1] += (finite(reverbRight + reverb.output[1]) - reverbRight) * gain;
    }
    if (sends.chorus || chorusLeft !== 0 || chorusRight !== 0) {
      sends.chorus ??= new Chorus(this.sampleRate);
      const { chorus } = sends;
      const wet = chorus.process(chorusLeft, chorusRight, 100, true);
      output[0] += wet[0] * gain;
      output[1] += wet[1] * gain;
    }
  }
  private synth(
    channel: Channel,
    instrument: Instrument,
    pitch: number,
    id: string,
    note: Note | undefined,
    globals: EffectiveGlobals,
    beatOffset = 0,
    contour?: NoteContour,
    slot?: VoiceSlot,
  ): Stereo {
    // Re-resolve a held note's voice after a gap in rendering.
    const cached = slot?.voice;
    let voice = cached && cached.activeFrame >= this.sampleFrame - 1 ? cached : this.voices.get(id);
    const alreadyActive = voice?.activeFrame === this.sampleFrame;
    if (!voice || (voice.released !== undefined && note !== undefined)) {
      const previous = voice;
      voice = makeVoice(id, instrument.id, note === undefined);
      this.voices.set(id, voice);
      const group = this.instrumentVoices.get(instrument.id);
      if (!group) {
        this.instrumentVoices.set(instrument.id, [voice]);
      } else if (previous) {
        group[group.indexOf(previous)] = voice;
      } else {
        group.push(voice);
      }
    }
    if (slot) {
      slot.voice = voice;
    }
    if (!alreadyActive) {
      this.activeVoiceCount++;
    }
    voice.activeFrame = this.sampleFrame;
    voice.pitch = pitch;
    const midiKey = pitch + this.song.key + 12;
    voice.midiKey = midiKey;
    // Each voice owns its contour: the renderer reuses the active contour object.
    if (contour !== undefined) {
      voice.contour.interval = contour.interval;
      voice.contour.volume = contour.volume;
    }
    const currentContour =
      contour ?? (voice.released === undefined ? defaultNoteContour : voice.contour);
    voice.expression = currentContour.volume;
    prepareVoiceParameters(instrument, voice);
    const hasEnvelopes = voice.parameterEnvelopes.size > 0;
    if (hasEnvelopes) {
      voice.sharedTime = this.seconds;
      voice.sharedElapsedBeat = this.elapsedBeat;
      voice.tempo = globals.tempo;
      voice.sharedBeat = this.bar * this.song.beatsPerBar + this.beat;
      if (note) {
        voice.beatAge = beatOffset + this.beat - note.start;
      } else if (voice.released === undefined) {
        voice.beatAge = (voice.age * globals.tempo) / 60;
      } else {
        voice.beatAge += globals.tempo / (60 * this.sampleRate);
      }
    }
    const tuning = midiKey + currentContour.interval - 69;
    if (voice.tuning !== tuning) {
      voice.tuning = tuning;
      voice.frequency = 440 * 2 ** (tuning / 12);
    }
    const output = sourceSample(
      instrument,
      voice,
      voice.frequency,
      this.sampleRate,
      this.activeRenderBlock,
    );
    const volume =
      hasEnvelopes && voice.parameterEnvelopes.has("volume")
        ? voiceParameter("volume", instrument.volume, voice, voice.beatAge, currentContour.volume)
        : finite(instrument.volume, instrument.volume);
    let gain = clamp(volume, 0, MAX_INSTRUMENT_VOLUME) * 0.15 * currentContour.volume;
    const attack = Math.max(0.00001, instrument.attack);
    if (voice.age < attack) {
      gain *= voice.age / attack;
    }
    if (note && instrument.release < 0) {
      let nextBar: number | undefined = this.bar + 1;
      if (this.sequence) {
        nextBar = this.sequence[this.sequenceIndex + 1];
      } else if (
        !this.recording &&
        (nextBar === this.song.loopEnd || nextBar >= this.song.barCount)
      ) {
        nextBar = this.song.loopStart;
      }
      const nextNote =
        nextBar === undefined
          ? undefined
          : channel.patterns[channel.cells[nextBar] ?? 0]?.notes.find((item) => item.start === 0);
      if (!(nextNote && notesTie(note, nextNote, this.song.beatsPerBar))) {
        gain *= Math.min(1, Math.max(0, (note.end - this.beat) / -instrument.release));
      }
    }
    output[0] *= gain;
    output[1] *= gain;
    voice.age += 1 / this.sampleRate;

    return output;
  }
}
