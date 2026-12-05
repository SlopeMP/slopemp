import { evaluateLane } from "./automation";
import {
  clamp,
  clone,
  createChannel,
  emptyPattern,
  integer,
  isInScale,
  nearestScalePitch,
  notesTie,
  required,
  uid,
} from "./model";
import type { AutomationLane, Channel, Note, Pattern, Pin, Selection, Song } from "./model";
import { randomFactoryPreset } from "./presets";
export { evaluateLane } from "./automation";
const range = (start: number, end: number): number[] =>
  Array.from({ length: Math.max(0, end - start + 1) }, (_, i) => start + i);
export const normalizeSelection = (song: Song, selection: Selection): Selection => ({
  ...selection,
  channelStart: integer(
    Math.min(selection.channelStart, selection.channelEnd),
    0,
    song.channels.length - 1,
  ),
  channelEnd: integer(
    Math.max(selection.channelStart, selection.channelEnd),
    0,
    song.channels.length - 1,
  ),
  barStart: integer(Math.min(selection.barStart, selection.barEnd), 0, song.barCount - 1),
  barEnd: integer(Math.max(selection.barStart, selection.barEnd), 0, song.barCount - 1),
});
const cells = (song: Song, selection: Selection): Array<[Channel, number]> => {
  const s = normalizeSelection(song, selection);
  return range(s.channelStart, s.channelEnd).flatMap((t) =>
    range(s.barStart, s.barEnd).map((b): [Channel, number] => [required(song.channels[t]), b]),
  );
};
const hasTime = (selection: Selection): boolean =>
  selection.timeStart !== undefined &&
  selection.timeEnd !== undefined &&
  selection.timeEnd > selection.timeStart;
const timeRange = (song: Song, selection: Selection): [number, number] =>
  hasTime(selection)
    ? [
        clamp(required(selection.timeStart), 0, song.beatsPerBar),
        clamp(required(selection.timeEnd), 0, song.beatsPerBar),
      ]
    : [0, song.beatsPerBar];
const contentJSON = (value: unknown): string =>
  JSON.stringify(value, (_key, child: unknown) =>
    typeof child === "number" && !Number.isFinite(child) ? String(child) : child,
  );
const patternContent = (pattern: Pattern): string =>
  contentJSON({
    notes: pattern.notes.map(({ id: _id, ...note }) => note),
    lanes: pattern.lanes.map(({ id: _id, ...lane }) => lane),
  });
const samePattern = (a: Pattern, b: Pattern): boolean => patternContent(a) === patternContent(b);
const isEmptyPattern = (pattern: Pattern): boolean =>
  pattern.notes.length === 0 && pattern.lanes.length === 0;
export const setPatternCount = (song: Song, count: number): void => {
  song.patternCount = integer(count, 1);
  for (const channel of song.channels) {
    for (let i = 1; i <= song.patternCount; i++) {
      channel.patterns[i] ??= emptyPattern();
    }
    channel.patterns = Object.fromEntries(
      Object.entries(channel.patterns).filter(([key]) => Number(key) <= song.patternCount),
    );
    channel.cells = channel.cells.map((cell) => (cell > song.patternCount ? 0 : cell));
  }
};
export const allocatePattern = (
  song: Song,
  channel: Channel,
  content = emptyPattern(),
  preferred = 0,
): number => {
  const used = new Set(channel.cells);
  const canUsePreferred =
    preferred > 0 &&
    preferred <= song.patternCount &&
    (!used.has(preferred) || samePattern(channel.patterns[preferred] ?? emptyPattern(), content));
  let number = canUsePreferred ? preferred : 0;
  if (number === 0) {
    let firstUnused = 0;
    for (let slot = 1; slot <= song.patternCount; slot++) {
      if (used.has(slot)) {
        continue;
      }
      const pattern = channel.patterns[slot];
      if (!pattern || isEmptyPattern(pattern)) {
        number = slot;
        break;
      }
      firstUnused ||= slot;
    }
    number ||= firstUnused;
  }
  if (number === 0) {
    setPatternCount(song, song.patternCount + 1);
    number = song.patternCount;
  }
  channel.patterns[number] = clone(content);
  return number;
};
export const ensurePattern = (song: Song, channelIndex: number, bar: number): Pattern => {
  const channel = song.channels[channelIndex];
  if (!channel || bar < 0 || bar >= song.barCount) {
    throw new Error("Invalid editing cell.");
  }
  let number = required(channel.cells[bar]);
  if (!number) {
    number = allocatePattern(song, channel);
    channel.cells[bar] = number;
  }
  return (channel.patterns[number] ??= emptyPattern());
};
export const assignPattern = (song: Song, selection: Selection, number: number): void => {
  const value = integer(number, 0, song.patternCount);
  for (const [channel, bar] of cells(song, selection)) {
    channel.cells[bar] = value;
  }
};
export const evaluatePin = (note: Note, at: number): Pin => {
  const time = clamp(at, 0, note.end - note.start);
  const { pins } = note;
  const left = pins.findLast((pin) => pin.time <= time) ??
    pins[0] ?? { time: 0, interval: 0, volume: 3 };
  const right = pins.find((pin) => pin.time > time) ?? left;
  const fraction = right.time === left.time ? 0 : (time - left.time) / (right.time - left.time);
  return {
    time,
    interval: left.interval + (right.interval - left.interval) * fraction,
    volume: left.volume + (right.volume - left.volume) * fraction,
  };
};
export const cropNote = (note: Note, start: number, end: number, shift = 0): Note | null => {
  const left = Math.max(note.start, start);
  const right = Math.min(note.end, end);
  if (left >= right) {
    return null;
  }
  const offset = left - note.start;
  const first = evaluatePin(note, offset);
  const last = evaluatePin(note, right - note.start);
  return {
    ...clone(note),
    id: left === note.start && right === note.end ? note.id : uid(),
    continues: left + shift === 0 && (note.start < left || note.continues === true),
    start: left + shift,
    end: right + shift,
    pins: [
      { ...first, time: 0 },
      ...note.pins
        .filter((pin) => pin.time > offset && pin.time < right - note.start)
        .map((pin) => ({ ...pin, time: pin.time - offset })),
      { ...last, time: right - left },
    ],
  };
};
export const removeNoteTime = (notes: Note[], start: number, end: number): Note[] =>
  notes
    .flatMap((note) => {
      if (note.end <= start || note.start >= end) {
        return [note];
      }
      const left = cropNote(note, 0, start);
      const right = cropNote(note, end, Infinity);
      return [left, right].filter((fragment): fragment is Note => fragment !== null);
    })
    .sort((a, b) => a.start - b.start);
const patternSimplificationKey = (pattern: Pattern, preserveNoteOrder: boolean): string => {
  const notes = pattern.notes.map(({ start, end, pitches, pins, continues }) =>
    contentJSON({
      start,
      end,
      pitches: preserveNoteOrder ? pitches : pitches.toSorted((a, b) => a - b),
      pins: pins.map(({ time, interval, volume }) => [time, interval, volume]),
      continues: continues === true,
    }),
  );
  return contentJSON({
    notes: preserveNoteOrder ? notes : notes.sort(),
    lanes: pattern.lanes.map(({ target, points, interpolation, effectId, enabled }) => ({
      target,
      points: points.map(({ time, value }) => [time, value]),
      interpolation,
      effectId: effectId ?? "",
      enabled,
    })),
  });
};

export const simplifyPatterns = (song: Song): void => {
  for (const channel of song.channels) {
    const preserveNoteOrder = channel.instruments.some(({ chords }) => chords !== "simultaneous");
    const numbersByContent = new Map<string, number>();
    const numbersBySlot = new Map<number, number>();
    const patterns: Record<number, Pattern> = {};
    // Each referenced slot is visited once, in the order it first appears.
    for (const slot of new Set(channel.cells)) {
      const pattern = channel.patterns[slot];
      if (slot === 0 || !pattern || isEmptyPattern(pattern)) {
        continue;
      }
      const content = patternSimplificationKey(pattern, preserveNoteOrder);
      let number = numbersByContent.get(content);
      if (number === undefined) {
        number = numbersByContent.size + 1;
        numbersByContent.set(content, number);
        patterns[number] = pattern;
      }
      numbersBySlot.set(slot, number);
    }
    // Leave cleared slots available for future pattern assignments.
    for (let slot = numbersByContent.size + 1; slot <= song.patternCount; slot++) {
      patterns[slot] = emptyPattern();
    }
    channel.cells = channel.cells.map((slot) => numbersBySlot.get(slot) ?? 0);
    channel.patterns = patterns;
  }
};
const separateReusedPatterns = (song: Song, channel: Channel, start: number, end: number): void => {
  const outside = new Set([...channel.cells.slice(0, start), ...channel.cells.slice(end + 1)]);
  const replacements = new Map<number, number>();
  for (let bar = start; bar <= end; bar++) {
    const number = required(channel.cells[bar]);
    if (number === 0 || !outside.has(number)) {
      continue;
    }
    let replacement = replacements.get(number);
    if (replacement === undefined) {
      replacement = allocatePattern(song, channel, channel.patterns[number]);
      replacements.set(number, replacement);
    }
    channel.cells[bar] = replacement;
  }
};
export const duplicateReusedPatterns = (song: Song, selection: Selection): void => {
  const { channelStart, channelEnd, barStart, barEnd } = normalizeSelection(song, selection);
  for (let row = channelStart; row <= channelEnd; row++) {
    separateReusedPatterns(song, required(song.channels[row]), barStart, barEnd);
  }
};
const selectedPatterns = (song: Song, selection: Selection, tracksOnly = false): Set<Pattern> => {
  const { channelStart, channelEnd, barStart, barEnd } = normalizeSelection(song, selection);
  const patterns = new Set<Pattern>();
  for (let row = channelStart; row <= channelEnd; row++) {
    const channel = required(song.channels[row]);
    if (tracksOnly && channel.kind !== "track") {
      continue;
    }
    if (channelStart !== channelEnd || barStart !== barEnd) {
      separateReusedPatterns(song, channel, barStart, barEnd);
    }
    for (let bar = barStart; bar <= barEnd; bar++) {
      const pattern = channel.patterns[required(channel.cells[bar])];
      if (pattern) {
        patterns.add(pattern);
      }
    }
  }
  return patterns;
};
const cropLane = (
  lane: AutomationLane,
  start: number,
  end: number,
  shift = 0,
): AutomationLane | null => {
  if (start >= end) {
    return null;
  }
  const points = lane.points
    .filter((point) => point.time >= start && point.time <= end)
    .map((point) => ({ ...point, time: point.time + shift }));
  const left = lane.target === "nextBar" ? undefined : evaluateLane(lane, start);
  const right = lane.target === "nextBar" ? undefined : evaluateLane(lane, end);
  if (left !== undefined && !points.some((point) => point.time === start + shift)) {
    points.unshift({ time: start + shift, value: left });
  }
  if (right !== undefined && !points.some((point) => point.time === end + shift)) {
    points.push({ time: end + shift, value: right });
  }
  return points.length > 0
    ? {
        ...clone(lane),
        id: start > 0 || shift !== 0 ? uid() : lane.id,
        points,
      }
    : null;
};
const cropNotes = (notes: Note[], start: number, end: number, shift = 0): Note[] =>
  notes.map((note) => cropNote(note, start, end, shift)).filter((note) => note !== null);
const cropPattern = (pattern: Pattern, start: number, end: number, shift = 0): Pattern => ({
  notes: cropNotes(pattern.notes, start, end, shift),
  lanes: pattern.lanes
    .map((lane) => cropLane(lane, start, end, shift))
    .filter((lane) => lane !== null),
});
const removeLaneTime = (
  lanes: AutomationLane[],
  start: number,
  end: number,
  beatsPerBar: number,
): AutomationLane[] =>
  lanes.flatMap((lane) =>
    [cropLane(lane, 0, start), cropLane(lane, end, beatsPerBar)].filter((part) => part !== null),
  );
const replacePatternTime = (
  pattern: Pattern,
  start: number,
  end: number,
  beatsPerBar: number,
  content: Pattern,
): Pattern => ({
  notes: [...removeNoteTime(pattern.notes, start, end), ...content.notes].sort(
    (a, b) => a.start - b.start,
  ),
  lanes: [...removeLaneTime(pattern.lanes, start, end, beatsPerBar), ...content.lanes],
});
export const eraseTime = (song: Song, selection: Selection): void => {
  const [start, end] = timeRange(song, selection);
  for (const pattern of selectedPatterns(song, selection)) {
    pattern.notes = removeNoteTime(pattern.notes, start, end);
    pattern.lanes = removeLaneTime(pattern.lanes, start, end, song.beatsPerBar);
  }
};
export type ClipboardRow = {
  channelId: string;
  kind: "automation" | "track";
  cells: number[];
  patterns: Record<number, Pattern>;
};
export type PatternClipboard = {
  version: 1;
  songId: string;
  wholeBars: boolean;
  duration: number;
  rows: ClipboardRow[];
};
// Copy keeps pattern references for the source channel and snapshots content for other channels.
// A time selection crops notes and contours and makes their times relative to its start.
export const copyPatterns = (song: Song, selection: Selection): PatternClipboard => {
  const s = normalizeSelection(song, selection);
  const [start, end] = timeRange(song, s);
  return {
    version: 1,
    songId: song.id,
    wholeBars: !hasTime(s),
    duration: end - start,
    rows: range(s.channelStart, s.channelEnd).map((t) => {
      const channel = required(song.channels[t]);
      const copiedCells = channel.cells.slice(s.barStart, s.barEnd + 1);
      return {
        channelId: channel.id,
        kind: channel.kind,
        cells: copiedCells,
        patterns: Object.fromEntries(
          [...new Set(copiedCells)]
            .filter(Boolean)
            .map((number) => [
              number,
              cropPattern(required(channel.patterns[number]), start, end, -start),
            ]),
        ),
      };
    }),
  };
};
export const cutPatterns = (song: Song, selection: Selection): PatternClipboard => {
  const clipboard = copyPatterns(song, selection);
  if (hasTime(selection)) {
    eraseTime(song, selection);
  } else {
    const selected = normalizeSelection(song, selection);
    for (const row of range(selected.channelStart, selected.channelEnd)) {
      const channel = required(song.channels[row]);
      const retained = new Set(
        channel.cells.filter((_, bar) => bar < selected.barStart || bar > selected.barEnd),
      );
      for (const bar of range(selected.barStart, selected.barEnd)) {
        const number = required(channel.cells[bar]);
        if (number && !retained.has(number)) {
          channel.patterns[number] = emptyPattern();
        }
      }
    }
    assignPattern(song, selection, 0);
  }
  return clipboard;
};
const isRecord = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value);
const validClipboardPattern = (pattern: unknown, duration: number): boolean => {
  if (!isRecord(pattern) || !Array.isArray(pattern["notes"]) || !Array.isArray(pattern["lanes"])) {
    return false;
  }
  const noteIds = new Set<string>();
  let previousEnd = 0;
  const notesValid = pattern["notes"].every((note: unknown): boolean => {
    if (
      !isRecord(note) ||
      typeof note["id"] !== "string" ||
      !note["id"] ||
      noteIds.has(note["id"]) ||
      typeof note["start"] !== "number" ||
      !Number.isFinite(note["start"]) ||
      typeof note["end"] !== "number" ||
      !Number.isFinite(note["end"]) ||
      note["start"] < previousEnd ||
      note["end"] <= note["start"] ||
      note["end"] > duration ||
      (note["continues"] !== undefined && typeof note["continues"] !== "boolean") ||
      !Array.isArray(note["pitches"]) ||
      note["pitches"].length === 0 ||
      note["pitches"].length > 128 ||
      new Set(note["pitches"]).size !== note["pitches"].length ||
      !note["pitches"].every(
        (pitch: unknown): boolean =>
          typeof pitch === "number" && Number.isFinite(pitch) && pitch >= 0 && pitch <= 108,
      ) ||
      !Array.isArray(note["pins"]) ||
      note["pins"].length < 2
    ) {
      return false;
    }
    noteIds.add(note["id"]);
    previousEnd = note["end"];
    const length = note["end"] - note["start"];
    const { pins } = note;
    let previousTime = -1;
    return pins.every((pin: unknown, index: number): boolean => {
      if (
        !isRecord(pin) ||
        typeof pin["time"] !== "number" ||
        !Number.isFinite(pin["time"]) ||
        pin["time"] <= previousTime ||
        pin["time"] < 0 ||
        pin["time"] > length + 1e-8 ||
        (index === 0 && pin["time"] !== 0) ||
        (index === pins.length - 1 && Math.abs(pin["time"] - length) > 1e-8) ||
        typeof pin["interval"] !== "number" ||
        !Number.isFinite(pin["interval"]) ||
        Math.abs(pin["interval"]) > 108 ||
        typeof pin["volume"] !== "number" ||
        !Number.isFinite(pin["volume"]) ||
        pin["volume"] < 0 ||
        pin["volume"] > 3
      ) {
        return false;
      }
      previousTime = pin["time"];
      return true;
    });
  });
  const laneIds = new Set<string>();
  return (
    notesValid &&
    pattern["lanes"].every((lane: unknown): boolean => {
      if (
        !isRecord(lane) ||
        typeof lane["id"] !== "string" ||
        !lane["id"] ||
        laneIds.has(lane["id"]) ||
        typeof lane["target"] !== "string" ||
        (lane["interpolation"] !== "hold" && lane["interpolation"] !== "linear") ||
        typeof lane["enabled"] !== "boolean" ||
        (lane["effectId"] !== undefined && typeof lane["effectId"] !== "string") ||
        !Array.isArray(lane["points"])
      ) {
        return false;
      }
      laneIds.add(lane["id"]);
      let previousTime = 0;
      return lane["points"].every((point: unknown): boolean => {
        if (
          !isRecord(point) ||
          typeof point["time"] !== "number" ||
          !Number.isFinite(point["time"]) ||
          point["time"] < previousTime ||
          point["time"] > duration ||
          typeof point["value"] !== "number" ||
          !Number.isFinite(point["value"]) ||
          Math.abs(point["value"]) > 1_000_000
        ) {
          return false;
        }
        previousTime = point["time"];
        return true;
      });
    })
  );
};
export const validateClipboard = (value: unknown): value is PatternClipboard => {
  if (
    !isRecord(value) ||
    value["version"] !== 1 ||
    typeof value["songId"] !== "string" ||
    typeof value["wholeBars"] !== "boolean" ||
    typeof value["duration"] !== "number" ||
    !Number.isFinite(value["duration"]) ||
    value["duration"] < 1 / 24 ||
    value["duration"] > 64 ||
    !Array.isArray(value["rows"]) ||
    value["rows"].length === 0
  ) {
    return false;
  }
  const { duration } = value;
  let width: number | null = null;
  return value["rows"].every((row: unknown): boolean => {
    if (
      !isRecord(row) ||
      typeof row["channelId"] !== "string" ||
      (row["kind"] !== "track" && row["kind"] !== "automation") ||
      !Array.isArray(row["cells"]) ||
      row["cells"].length === 0 ||
      !isRecord(row["patterns"])
    ) {
      return false;
    }
    width ??= row["cells"].length;
    const { patterns } = row;
    return (
      row["cells"].length === width &&
      row["cells"].every(
        (cell: unknown): boolean =>
          typeof cell === "number" &&
          Number.isSafeInteger(cell) &&
          cell >= 0 &&
          (cell === 0 || Object.hasOwn(patterns, cell)),
      ) &&
      Object.entries(patterns).every(
        ([key, pattern]): boolean =>
          Number.isSafeInteger(Number(key)) &&
          Number(key) > 0 &&
          String(Number(key)) === key &&
          validClipboardPattern(pattern, duration),
      )
    );
  });
};
const tiledPattern = (pattern: Pattern, duration: number, start: number, end: number): Pattern => {
  const result = emptyPattern();
  for (let position = start; position < end - 1e-8; position += duration) {
    const part = cropPattern(pattern, 0, Math.min(duration, end - position), position);
    result.notes.push(...part.notes.map((note) => ({ ...note, id: uid() })));
    result.lanes.push(...part.lanes.map((lane) => ({ ...lane, id: uid() })));
  }
  return result;
};
const reuseOrAllocatePastedPattern = (
  song: Song,
  channel: Channel,
  content: Pattern,
  preferred: number,
): number => {
  const preferredPattern = channel.patterns[preferred];
  if (preferredPattern && samePattern(preferredPattern, content)) {
    return preferred;
  }
  if (content.notes.length > 0 || content.lanes.length > 0) {
    const key = patternContent(content);
    for (const number of new Set(channel.cells)) {
      const pattern = channel.patterns[number];
      if (number > 0 && pattern && patternContent(pattern) === key) {
        return number;
      }
    }
  }
  return allocatePattern(song, channel, content, preferred);
};
export const pastePatterns = (
  song: Song,
  selection: Selection,
  clipboard: PatternClipboard,
): string[] => {
  if (!validateClipboard(clipboard)) {
    return [];
  }
  const warnings = new Set<string>();
  const s = normalizeSelection(song, selection);
  const singleDestination = s.barStart === s.barEnd && s.channelStart === s.channelEnd;
  const height = singleDestination
    ? Math.min(clipboard.rows.length, song.channels.length - s.channelStart)
    : s.channelEnd - s.channelStart + 1;
  const width = singleDestination
    ? Math.min(required(clipboard.rows[0]).cells.length, song.barCount - s.barStart)
    : s.barEnd - s.barStart + 1;
  const single = height === 1 && width === 1;
  const wholeBars = !hasTime(s);
  const { beatsPerBar, patternCount } = song;
  const [start, end] = timeRange(song, s);
  for (let r = 0; r < height; r++) {
    const channel = required(song.channels[s.channelStart + r]);
    const row = required(clipboard.rows[r % clipboard.rows.length]);
    if (channel.kind !== row.kind) {
      warnings.add("Skipped incompatible pitch and automation rows.");
      continue;
    }
    const reusePatternNumbers =
      wholeBars &&
      clipboard.wholeBars &&
      clipboard.songId === song.id &&
      row.channelId === channel.id;
    if (!wholeBars && !single) {
      separateReusedPatterns(song, channel, s.barStart, s.barStart + width - 1);
    }
    const originalNumbers = channel.cells.slice(s.barStart, s.barStart + width);
    const bindings = new Set(channel.effects.map((effect) => effect.id));
    const remap = new Map<number, number>();
    const originals =
      !single && !wholeBars
        ? originalNumbers.map((number) => clone(channel.patterns[number] ?? emptyPattern()))
        : [];
    const fragments = new Map<string, number>();
    const claims = new Map<number, string>();
    for (let c = 0; c < width; c++) {
      const bar = s.barStart + c;
      const sourceNumber = required(row.cells[c % row.cells.length]);
      if (reusePatternNumbers && sourceNumber <= patternCount) {
        const live = channel.patterns[sourceNumber];
        // A whole-bar cut can clear the last live copy of a pattern.
        if (
          sourceNumber === 0 ||
          (live && !isEmptyPattern(live)) ||
          isEmptyPattern(required(row.patterns[sourceNumber]))
        ) {
          channel.cells[bar] = sourceNumber;
          continue;
        }
      }
      const source = sourceNumber ? clone(required(row.patterns[sourceNumber])) : emptyPattern();
      if (channel.kind === "automation") {
        source.lanes = source.lanes.filter((lane) => {
          const valid =
            lane.effectId === undefined ||
            lane.effectId.length === 0 ||
            bindings.has(lane.effectId);
          if (!valid) {
            warnings.add("Skipped automation with unavailable effect bindings.");
          }
          return valid;
        });
      }
      const content = tiledPattern(source, clipboard.duration, start, end);
      if (!single && !wholeBars) {
        const original = required(originals[c]);
        if ((originalNumbers[c] ?? 0) === 0 && !sourceNumber) {
          continue;
        }
        const replacement = replacePatternTime(original, start, end, beatsPerBar, content);
        const key = `${sourceNumber}:${patternContent(replacement)}`;
        let number = fragments.get(key);
        if (number === undefined) {
          number = originalNumbers[c] ?? 0;
          if (!number || (claims.has(number) && claims.get(number) !== key)) {
            number = allocatePattern(
              song,
              channel,
              replacement,
              claims.has(sourceNumber) ? 0 : sourceNumber,
            );
          }
          channel.patterns[number] = replacement;
          fragments.set(key, number);
          claims.set(number, key);
        }
        channel.cells[bar] = number;
        continue;
      }
      if (single && !reusePatternNumbers) {
        if ((channel.cells[bar] ?? 0) === 0 && !sourceNumber) {
          continue;
        }
        const original = channel.cells[bar] ?? 0;
        if (wholeBars && !sourceNumber && original) {
          // Keep the cleared cell's identity, moving retained shared content to its own slot.
          const others = channel.cells.flatMap((number, index) =>
            index !== bar && number === original ? [index] : [],
          );
          if (others.length > 0) {
            const retained = allocatePattern(song, channel, channel.patterns[original]);
            for (const otherBar of others) {
              channel.cells[otherBar] = retained;
            }
          }
        } else {
          separateReusedPatterns(song, channel, bar, bar);
        }
        const assigned = channel.cells[bar] ?? 0;
        const destination =
          assigned ||
          (wholeBars
            ? reuseOrAllocatePastedPattern(song, channel, content, sourceNumber)
            : allocatePattern(song, channel, content, sourceNumber));
        channel.cells[bar] = destination;
        const pattern = required(channel.patterns[destination]);
        const replacement = replacePatternTime(pattern, start, end, beatsPerBar, content);
        if (!samePattern(pattern, replacement)) {
          Object.assign(pattern, replacement);
        }
      } else if (!sourceNumber) {
        channel.cells[bar] = 0;
      } else {
        let destinationNumber = remap.get(sourceNumber);
        if (destinationNumber === undefined) {
          destinationNumber = reuseOrAllocatePastedPattern(song, channel, content, sourceNumber);
          remap.set(sourceNumber, destinationNumber);
        }
        channel.cells[bar] = destinationNumber;
      }
    }
    if (!single && wholeBars && !reusePatternNumbers) {
      for (const number of new Set(originalNumbers)) {
        if (number && !channel.cells.includes(number)) {
          channel.patterns[number] = emptyPattern();
        }
      }
    }
  }
  return [...warnings];
};
export const transpose = (
  song: Song,
  selection: Selection,
  direction: number,
  chromatic = false,
  octave = false,
): void => {
  if (direction === 0) {
    return;
  }
  const [start, end] = timeRange(song, selection);
  const shift = (pitch: number): number => {
    if (octave || chromatic) {
      return clamp(pitch + direction * (octave ? 12 : 1), 0, 108);
    }
    let value = Math.round(pitch);
    do {
      value += Math.sign(direction);
    } while (value > 0 && value < 108 && !isInScale(song, value));
    return clamp(value, 0, 108);
  };
  for (const pattern of selectedPatterns(song, selection, true)) {
    const kept = removeNoteTime(pattern.notes, start, end);
    const transformed = cropNotes(pattern.notes, start, end).map((note) => {
      const old = required(note.pitches[0]);
      note.pitches = [...new Set(note.pitches.map(shift))];
      for (const pin of note.pins) {
        pin.interval = shift(old + pin.interval) - required(note.pitches[0]);
      }
      return note;
    });
    pattern.notes = [...kept, ...transformed].sort((a, b) => a.start - b.start);
  }
};
export const snapToScale = (song: Song, selection: Selection): void => {
  const [start, end] = timeRange(song, selection);
  for (const pattern of selectedPatterns(song, selection, true)) {
    const transformed = cropNotes(pattern.notes, start, end).map((note) => {
      const root = required(note.pitches[0]);
      note.pitches = [...new Set(note.pitches.map((pitch) => nearestScalePitch(song, pitch)))];
      for (const pin of note.pins) {
        pin.interval = nearestScalePitch(song, root + pin.interval) - required(note.pitches[0]);
      }
      return note;
    });
    pattern.notes = [...removeNoteTime(pattern.notes, start, end), ...transformed].sort(
      (a, b) => a.start - b.start,
    );
  }
};
export const snapToRhythm = (song: Song, selection: Selection): void => {
  const [begin, finish] = timeRange(song, selection);
  for (const pattern of selectedPatterns(song, selection, true)) {
    let previous = begin;
    const snapped = cropNotes(pattern.notes, begin, finish).flatMap((note) => {
      const start = Math.max(previous, begin, Math.round(note.start * song.rhythm) / song.rhythm);
      const end = Math.min(
        finish,
        Math.max(start + 1 / song.rhythm, Math.round(note.end * song.rhythm) / song.rhythm),
      );
      if (start >= end) {
        return [];
      }
      const ratio = (end - start) / (note.end - note.start);
      note.start = start;
      note.end = end;
      note.pins = note.pins.map((pin) => ({ ...pin, time: pin.time * ratio }));
      previous = end;
      return [note];
    });
    pattern.notes = [...removeNoteTime(pattern.notes, begin, finish), ...snapped].sort(
      (a, b) => a.start - b.start,
    );
  }
};
export type BeatsPerBarMode = "cut" | "overflow" | "stretch";

const stretchBars = (song: Song, beats: number): void => {
  const oldBeats = song.beatsPerBar;
  const ratio = beats / oldBeats;
  const scaleTime = (time: number): number => (time === oldBeats ? beats : time * ratio);
  song.tempo = integer(song.tempo * ratio, 1, 300);
  for (const channel of song.channels) {
    for (const pattern of Object.values(channel.patterns)) {
      for (const note of pattern.notes) {
        note.start = scaleTime(note.start);
        note.end = scaleTime(note.end);
        for (const pin of note.pins) {
          pin.time *= ratio;
        }
        required(note.pins.at(-1)).time = note.end - note.start;
      }
      for (const lane of pattern.lanes) {
        for (const point of lane.points) {
          point.time = scaleTime(point.time);
          if (
            channel.target.kind === "song" &&
            lane.target === "tempo" &&
            (lane.effectId ?? "") === ""
          ) {
            point.value = clamp(point.value * ratio, 1, 300);
          }
        }
      }
    }
  }
};

const joinTiedNote = (previous: Note, next: Note, offset: number): void => {
  const last = required(previous.pins.at(-1));
  const first = required(next.pins[0]);
  const shift = last.time;
  const bend = last.interval;
  if (first.volume === last.volume && first.interval === 0) {
    previous.pins.pop();
  } else {
    // Approximate an instantaneous contour change with a sub-sample transition.
    const before = required(previous.pins.at(-2));
    last.time -= Math.min(1e-9, (last.time - before.time) / 2);
  }
  for (const pin of next.pins) {
    previous.pins.push({ ...pin, time: shift + pin.time, interval: bend + pin.interval });
  }
  previous.end = offset + next.end;
};

const distributeNote = (bars: Pattern[], note: Note, beats: number): void => {
  const first = Math.floor(note.start / beats);
  for (let bar = first; bar * beats < note.end; bar++) {
    const offset = bar * beats;
    const part = cropNote(note, offset, offset + beats, -offset);
    if (!part) {
      continue;
    }
    if (bar > first) {
      const bend = required(part.pins[0]).interval;
      // Keep one integer shift for the whole chord and preserve every sounding pitch.
      const minimumShift = Math.ceil(
        Math.max(
          -Math.min(...part.pitches),
          Math.max(...part.pins.map((pin) => pin.interval)) - 108,
        ),
      );
      const maximumShift = Math.floor(
        Math.min(
          108 - Math.max(...part.pitches),
          Math.min(...part.pins.map((pin) => pin.interval)) + 108,
        ),
      );
      const shift = clamp(Math.round(bend), minimumShift, maximumShift);
      part.pitches = part.pitches.map((pitch) => pitch + shift);
      for (const pin of part.pins) {
        pin.interval -= shift;
      }
    }
    required(bars[bar]).notes.push(part);
  }
};

// Match playback’s minimum wait before a Next Bar point can fire.
const nextBarMinimum = 1 / 24;

type OverflowSpan = { offset: number; duration: number };

const overflowLayout = (song: Song, beats: number): { spans: OverflowSpan[]; end: number } => {
  const channels = song.channels.filter((channel) => channel.enabled);
  let end = 0;
  const spans = Array.from({ length: song.barCount }, (_, bar): OverflowSpan => {
    const offset = end;
    let trigger = song.beatsPerBar;
    for (const channel of channels) {
      for (const lane of channel.patterns[channel.cells[bar] ?? 0]?.lanes ?? []) {
        if (lane.enabled && lane.target === "nextBar") {
          for (const point of lane.points) {
            trigger = Math.min(trigger, Math.max(nextBarMinimum, point.time));
          }
        }
      }
    }
    // Leave the jump in the bar that contains it. Playback skips the
    // remaining beats, so subsequent material starts on a new bar line.
    end = offset + song.beatsPerBar;
    if (trigger < song.beatsPerBar) {
      end = Math.ceil((offset + trigger) / beats) * beats;
    }
    return { offset, duration: Math.min(song.beatsPerBar, end - offset) };
  });
  return { spans, end };
};

const rebarPatterns = (
  source: Array<Pattern | undefined>,
  spans: OverflowSpan[],
  barCount: number,
  oldBeats: number,
  beats: number,
): Pattern[] => {
  const bars = Array.from({ length: barCount }, emptyPattern);
  const notes: Note[] = [];
  let previous: Note | null = null;
  for (const [bar, pattern] of source.entries()) {
    const { offset, duration } = required(spans[bar]);
    const sourceNotes = pattern?.notes ?? [];
    const notesInSpan = duration < oldBeats ? cropNotes(sourceNotes, 0, duration) : sourceNotes;
    for (const note of notesInSpan.toSorted((a, b) => a.start - b.start)) {
      const last = notes.at(-1);
      if (
        last &&
        previous &&
        last.end === offset &&
        offset % beats !== 0 &&
        notesTie(previous, note, oldBeats)
      ) {
        joinTiedNote(last, note, offset);
      } else {
        notes.push({
          ...clone(note),
          id: uid(),
          start: offset + note.start,
          end: offset + Math.min(note.end, oldBeats),
          continues: offset % beats === 0 && note.continues === true,
        });
      }
      previous = note;
    }
    for (let dest = Math.floor(offset / beats); dest * beats < offset + duration; dest++) {
      const shift = offset - dest * beats;
      for (const lane of pattern?.lanes ?? []) {
        const start = Math.max(0, -shift);
        const end = Math.min(duration, beats - shift);
        const nextBar = lane.target === "nextBar";
        const points = nextBar
          ? lane.points.map((point) => ({
              ...point,
              time: offset % beats === 0 ? point.time : Math.max(nextBarMinimum, point.time),
            }))
          : lane.points;
        const part = cropLane({ ...lane, points, enabled: true }, start, end, shift);
        if (nextBar && part) {
          // A point on a split belongs to the ending bar. Repeating it at
          // beat zero of the next bar would trigger a second jump.
          part.points = part.points.filter((point) => start === 0 || point.time > 0);
          if (end === oldBeats) {
            for (const point of part.points) {
              if (point.time === end + shift) {
                point.time = beats;
              }
            }
          }
        }
        if (part && part.points.length > 0) {
          part.id = uid();
          part.enabled = lane.enabled;
          required(bars[dest]).lanes.push(part);
        }
      }
    }
  }
  for (const note of notes) {
    distributeNote(bars, note, beats);
  }
  return bars;
};

const overflowBars = (song: Song, beats: number): void => {
  const oldBeats = song.beatsPerBar;
  const { spans, end } = overflowLayout(song, beats);
  const barCount = Math.ceil(end / beats);
  const arrangements = song.channels.map(({ cells: arrangement, patterns }) => {
    const source = arrangement.map((cell) => patterns[cell]);
    const used = new Set(arrangement);
    const unused = Object.entries(patterns).flatMap(([slot, pattern]) =>
      used.has(Number(slot)) || isEmptyPattern(pattern)
        ? []
        : rebarPatterns(
            [pattern],
            [{ offset: 0, duration: oldBeats }],
            Math.ceil(oldBeats / beats),
            oldBeats,
            beats,
          ),
    );
    return { bars: rebarPatterns(source, spans, barCount, oldBeats, beats), unused };
  });
  for (const [index, { bars, unused }] of arrangements.entries()) {
    const channel = required(song.channels[index]);
    const slots = new Map<string, number>();
    channel.patterns = {};
    const store = (pattern: Pattern): number => {
      if (isEmptyPattern(pattern)) {
        return 0;
      }
      const content = patternContent(pattern);
      const existing = slots.get(content);
      if (existing !== undefined) {
        return existing;
      }
      const slot = slots.size + 1;
      slots.set(content, slot);
      channel.patterns[slot] = pattern;
      return slot;
    };
    channel.cells = bars.map(store);
    for (const pattern of unused) {
      store(pattern);
    }
    song.patternCount = Math.max(song.patternCount, slots.size);
  }
  setPatternCount(song, song.patternCount);
  song.barCount = barCount;
  song.loopStart = Math.floor(required(spans[song.loopStart]).offset / beats);
  song.loopEnd = Math.ceil((spans[song.loopEnd]?.offset ?? end) / beats);
};

export const setBeatsPerBar = (song: Song, beats: number, mode: BeatsPerBarMode = "cut"): void => {
  const next = integer(beats, 1, 64);
  if (next === song.beatsPerBar) {
    return;
  }
  if (mode === "stretch") {
    stretchBars(song, next);
  } else if (mode === "overflow") {
    overflowBars(song, next);
  } else {
    for (const channel of song.channels) {
      for (const [number, pattern] of Object.entries(channel.patterns)) {
        channel.patterns[Number(number)] = cropPattern(pattern, 0, next);
      }
    }
  }
  song.beatsPerBar = next;
};
export const setSongLength = (song: Song, length: number): void => {
  song.barCount = integer(length, 1);
  for (const channel of song.channels) {
    channel.cells = Array.from({ length: song.barCount }, (_, i) => channel.cells[i] ?? 0);
  }
  song.loopStart = integer(song.loopStart, 0, song.barCount - 1);
  song.loopEnd = integer(song.loopEnd, song.loopStart + 1, song.barCount);
};
const insertChannel = (song: Song, kind: Channel["kind"], index: number, number: number): void => {
  const channel = createChannel(kind, song.barCount, song.patternCount, randomFactoryPreset);
  channel.name = `${channel.name} ${number}`;
  song.channels.splice(index, 0, channel);
};
export const insertChannelBelow = (song: Song, index: number): void => {
  const { kind } = required(song.channels[index]);
  const count = song.channels.filter((channel) => channel.kind === kind).length;
  insertChannel(song, kind, index + 1, count + 1);
};
export const setChannelCount = (song: Song, kind: "automation" | "track", count: number): void => {
  const target = integer(count, kind === "track" ? 1 : 0);
  let current = song.channels.filter((channel) => channel.kind === kind).length;
  while (current > target) {
    const index = song.channels.findLastIndex((channel) => channel.kind === kind);
    song.channels.splice(index, 1);
    current--;
  }
  while (current < target) {
    const firstAutomation = song.channels.findIndex((item) => item.kind === "automation");
    const index =
      kind === "track" && firstAutomation !== -1 ? firstAutomation : song.channels.length;
    insertChannel(song, kind, index, current + 1);
    current++;
  }
};
export const insertBars = (song: Song, selection: Selection): void => {
  const s = normalizeSelection(song, selection);
  const count = s.barEnd - s.barStart + 1;
  const at = s.barEnd + 1;
  for (const channel of song.channels) {
    channel.cells.splice(at, 0, ...Array<number>(count).fill(0));
  }
  song.barCount += count;
  if (at <= song.loopStart) {
    song.loopStart += count;
  }
  if (at < song.loopEnd) {
    song.loopEnd += count;
  }
};
export const deleteBars = (song: Song, selection: Selection): void => {
  if (hasTime(selection)) {
    eraseTime(song, selection);
    return;
  }
  const s = normalizeSelection(song, selection);
  const count = Math.min(s.barEnd - s.barStart + 1, song.barCount - 1);
  if (!count) {
    return;
  }
  for (const channel of song.channels) {
    channel.cells.splice(s.barStart, count);
  }
  const map = (position: number): number =>
    position <= s.barStart ? position : Math.max(s.barStart, position - count);
  song.loopStart = map(song.loopStart);
  song.loopEnd = map(song.loopEnd);
  song.barCount -= count;
  song.loopStart = clamp(song.loopStart, 0, song.barCount - 1);
  song.loopEnd = clamp(song.loopEnd, song.loopStart + 1, song.barCount);
};
export const deleteChannels = (song: Song, selection: Selection): void => {
  const s = normalizeSelection(song, selection);
  let trackCount = song.channels.filter((channel) => channel.kind === "track").length;
  song.channels = song.channels.filter((channel, i) => {
    if (i < s.channelStart || i > s.channelEnd) {
      return true;
    }
    if (channel.kind === "track") {
      if (trackCount <= 1) {
        return true;
      }
      trackCount--;
    }
    return false;
  });
};
export const moveChannels = (song: Song, selection: Selection, direction: number): void => {
  const s = normalizeSelection(song, selection);
  if (
    (direction < 0 && s.channelStart === 0) ||
    (direction > 0 && s.channelEnd === song.channels.length - 1)
  ) {
    return;
  }
  const group = song.channels.splice(s.channelStart, s.channelEnd - s.channelStart + 1);
  song.channels.splice(s.channelStart + Math.sign(direction), 0, ...group);
};
// Keep the outgoing and incoming values at a wrap seam in that order. Linear
// interpolation uses the first duplicate approaching it and the last at the seam.
const wrapLane = (lane: AutomationLane, shift: number, beats: number): AutomationLane => {
  if (Math.abs(shift) === beats) {
    return clone(lane);
  }
  const points =
    lane.target === "nextBar"
      ? lane.points.map((point) => ({
          ...point,
          time: (((point.time + shift) % beats) + beats) % beats,
        }))
      : [shift - beats, shift, shift + beats].flatMap(
          (delta) => cropLane(lane, -delta, beats - delta, delta)?.points ?? [],
        );
  points.sort((a, b) => a.time - b.time);
  // Repeated cuts can copy an existing seam. Only its first and last values
  // affect evaluation, so discard redundant interior duplicates.
  const compact = points.filter((point, index) => {
    const previous = points[index - 1];
    const next = points[index + 1];
    if (previous?.time !== point.time) {
      return true;
    }
    return next?.time !== point.time;
  });
  return {
    ...clone(lane),
    points: compact.filter((point, index) => {
      const previous = compact[index - 1];
      return previous?.time !== point.time || previous.value !== point.value;
    }),
  };
};
// Shift the whole song by up to one bar in either direction, including Auto lanes.
// Overflow carries/splits notes across bars; wrap rotates each pattern within its bar.
export const moveAllNotes = (song: Song, offset: number, wrap: boolean): void => {
  const beats = song.beatsPerBar;
  const shift = Math.round(clamp(offset, -beats, beats) * 24) / 24;
  if (!shift) {
    return;
  }
  if (wrap) {
    for (const channel of song.channels) {
      for (const [number, pattern] of Object.entries(channel.patterns)) {
        const result = emptyPattern();
        for (const delta of [shift - beats, shift, shift + beats]) {
          result.notes.push(...cropNotes(pattern.notes, -delta, beats - delta, delta));
        }
        result.lanes = pattern.lanes.map((lane) => wrapLane(lane, shift, beats));
        result.notes.sort((a, b) => a.start - b.start);
        channel.patterns[Number(number)] = result;
      }
    }
    return;
  }
  for (const channel of song.channels) {
    const oldPatterns = clone(channel.patterns);
    const oldCells = [...channel.cells];
    const results = Array.from({ length: song.barCount }, emptyPattern);
    for (let bar = 0; bar < song.barCount; bar++) {
      const pattern = oldPatterns[required(oldCells[bar])];
      if (!pattern) {
        continue;
      }
      for (const destination of [bar - 1, bar, bar + 1]) {
        if (destination < 0 || destination >= song.barCount) {
          continue;
        }
        const delta = (bar - destination) * beats + shift;
        const fragment = cropPattern(pattern, -delta, beats - delta, delta);
        required(results[destination]).notes.push(...fragment.notes);
        required(results[destination]).lanes.push(...fragment.lanes);
      }
    }
    channel.cells.fill(0);
    const assigned = new Map<string, number>();
    for (let bar = 0; bar < song.barCount; bar++) {
      const result = required(results[bar]);
      result.notes.sort((a, b) => a.start - b.start);
      if (isEmptyPattern(result)) {
        continue;
      }
      const key = patternContent(result);
      let number = assigned.get(key);
      if (number === undefined) {
        number = allocatePattern(song, channel, result);
        assigned.set(key, number);
      }
      channel.cells[bar] = number;
    }
  }
};
export const setKey = (song: Song, key: number): void => {
  const next = integer(key, 0, 11);
  const delta = song.key - next;
  if (!delta) {
    return;
  }
  for (const channel of song.channels) {
    for (const pattern of Object.values(channel.patterns)) {
      for (const note of pattern.notes) {
        note.pitches = [...new Set(note.pitches.map((pitch) => clamp(pitch + delta, 0, 108)))];
      }
    }
  }
  song.key = next;
};
export const detectKey = (song: Song): number => {
  const weights = Array<number>(12).fill(0);
  for (const channel of song.channels) {
    for (const cell of channel.cells) {
      for (const note of channel.patterns[cell]?.notes ?? []) {
        for (const pitch of note.pitches) {
          const index = (Math.round(pitch) + song.key) % 12;
          weights[index] =
            required(weights[index]) + (note.end - note.start) * (note.pins[0]?.volume ?? 3);
        }
      }
    }
  }
  const next = weights.indexOf(Math.max(...weights));
  setKey(song, next);
  return next;
};
