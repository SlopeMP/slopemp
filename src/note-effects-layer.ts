import { notePath } from "./editor-geometry";
import type { colorsForChannel } from "./editor-geometry";
import type { Note } from "./model";
import { closedNotePath, stepPlayheadNotes } from "./note-effects";
import type { NoteRibbonSnapshot, PlaybackLoop } from "./note-effects";

type Geometry = {
  x: (beat: number) => number;
  y: (pitch: number) => number;
  radius: number;
  colors: ReturnType<typeof colorsForChannel>;
};

const removalDuration = 220;

const svg = <Tag extends keyof SVGElementTagNameMap>(
  tag: Tag,
  className: string,
  attributes: Record<string, number | string> = {},
): SVGElementTagNameMap[Tag] => {
  const element = document.createElementNS("http://www.w3.org/2000/svg", tag);
  element.setAttribute("class", className);
  for (const [name, value] of Object.entries(attributes)) {
    element.setAttribute(name, String(value));
  }
  return element;
};

const makeSlide = (): {
  group: SVGGElement;
  runtimeFade: SVGPathElement;
  spark: SVGCircleElement;
  note?: Note;
  geometry?: Geometry;
} => {
  const group = svg("g", "note-effect-slide");
  const runtimeFade = svg("path", "note-effect-slide-runtime", {
    "data-testid": "note-effect-slide-runtime",
  });
  const spark = svg("circle", "note-effect-slide-spark", {
    r: 2,
    "data-testid": "note-effect-slide-spark",
  });
  group.append(runtimeFade, spark);
  return { group, runtimeFade, spark };
};

type EffectKind = "place" | "play-hit" | "remove";
type PlaybackSeed = { notes: readonly Note[]; beatsPerBar: number; position: number };
type NoteEffectsLayer = {
  slideRef: (element: SVGGElement) => void;
  transientRef: (element: SVGGElement) => void;
  clear: (playback?: PlaybackSeed, preserveBarCrossing?: boolean) => void;
  clearPlayback: (playback?: PlaybackSeed) => void;
  clearPlaybackEffects: () => void;
  emit: (kind: EffectKind, ribbons: NoteRibbonSnapshot[]) => void;
  frame: (
    notes: readonly Note[],
    beatsPerBar: number,
    position: number,
    loop?: PlaybackLoop,
  ) => void;
};

export const createNoteEffectsLayer = (geometry: () => Geometry): NoteEffectsLayer => {
  let slideLayer: SVGGElement | null = null;
  let transientLayer: SVGGElement | null = null;
  let previousPosition: number | null = null;
  let activeKeys = new Set<string>();
  const slides = new Map<string, ReturnType<typeof makeSlide>>();
  const timers = new Map<ReturnType<typeof setTimeout>, SVGGElement>();

  const clearPlaybackEffects = (): void => {
    activeKeys.clear();
    if (slides.size > 0) {
      slides.clear();
      slideLayer?.replaceChildren();
    }
    for (const [timer, group] of timers) {
      if (group.classList.contains("note-effect-play-hit")) {
        clearTimeout(timer);
        group.remove();
        timers.delete(timer);
      }
    }
  };
  const clearPlayback = (playback?: PlaybackSeed, preserveBarCrossing = false): void => {
    clearPlaybackEffects();
    if (
      preserveBarCrossing &&
      playback &&
      previousPosition !== null &&
      Math.floor(playback.position) !== Math.floor(previousPosition)
    ) {
      return;
    }
    previousPosition = null;
    if (playback) {
      previousPosition = playback.position;
      ({ activeKeys } = stepPlayheadNotes(
        playback.notes,
        playback.beatsPerBar,
        null,
        playback.position,
        new Set(),
      ));
    }
  };
  const clear = (playback?: PlaybackSeed, preserveBarCrossing = false): void => {
    clearPlayback(playback, preserveBarCrossing);
    for (const timer of timers.keys()) {
      clearTimeout(timer);
    }
    timers.clear();
    transientLayer?.replaceChildren();
  };
  const path = (
    { note, pitch }: NoteRibbonSnapshot,
    { x, y, radius }: Geometry,
    showSize: boolean,
  ): string => notePath(note, pitch, x(1), y, radius, showSize);

  const animateRemoval = (
    ribbon: SVGPathElement,
    entry: NoteRibbonSnapshot,
    layout: Geometry,
  ): void => {
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) {
      return;
    }
    const start = performance.now();
    const frame = (now: number): void => {
      if (!ribbon.isConnected) {
        return;
      }
      const progress = Math.min(1, (now - start) / removalDuration);
      const radius = layout.radius * (1 - 0.92 * progress ** 2);
      ribbon.setAttribute("d", path(entry, { ...layout, radius }, true));
      if (progress < 1) {
        requestAnimationFrame(frame);
      }
    };
    requestAnimationFrame(frame);
  };

  const emit = (kind: EffectKind, ribbons: NoteRibbonSnapshot[]): void => {
    const layer = transientLayer;
    if (!layer) {
      return;
    }
    if (ribbons.length === 0) {
      return;
    }
    const layout = geometry();
    const { colors } = layout;
    const effect = `note-effect-${kind}`;
    for (const entry of ribbons) {
      while (timers.size >= 96) {
        const oldest = timers.entries().next().value;
        if (!oldest) {
          break;
        }
        clearTimeout(oldest[0]);
        oldest[1].remove();
        timers.delete(oldest[0]);
      }
      const group = svg("g", effect, { "data-testid": effect });
      if (kind === "remove") {
        group.style.setProperty("--effect-note", colors.note);
        const ribbon = svg("path", "note-effect-remove-ribbon", { d: path(entry, layout, true) });
        group.append(ribbon);
        animateRemoval(ribbon, entry, layout);
      } else {
        group.append(
          svg("path", "note-effect-expand", { d: closedNotePath(path(entry, layout, false)) }),
        );
      }
      layer.append(group);
      const timer = setTimeout(
        () => {
          group.remove();
          timers.delete(timer);
        },
        kind === "remove" ? removalDuration : 260,
      );
      timers.set(timer, group);
    }
  };

  const frame = (
    notes: readonly Note[],
    beatsPerBar: number,
    position: number,
    loop?: PlaybackLoop,
  ): void => {
    if (!slideLayer) {
      return;
    }
    const result = stepPlayheadNotes(
      notes,
      beatsPerBar,
      previousPosition,
      position,
      activeKeys,
      loop,
    );
    previousPosition = position;
    ({ activeKeys } = result);
    for (const [key, slide] of slides) {
      if (!activeKeys.has(key)) {
        slide.group.remove();
        slides.delete(key);
      }
    }
    const layout = geometry();
    const { x, y } = layout;
    for (const entry of result.slides) {
      let slide = slides.get(entry.key);
      if (!slide) {
        slide = makeSlide();
        slides.set(entry.key, slide);
        slideLayer.append(slide.group);
      }
      if (slide.note !== entry.note || slide.geometry !== layout) {
        slide.runtimeFade.setAttribute("d", path(entry, layout, false));
        slide.note = entry.note;
        slide.geometry = layout;
      }
      const atX = x(entry.beat);
      const atY = y(entry.pitch + entry.interval);
      slide.spark.setAttribute("cx", String(atX));
      slide.spark.setAttribute("cy", String(atY));
      slide.runtimeFade.setAttribute("opacity", String(Math.max(0, 1 - entry.progress)));
    }
    if (result.hits.length > 0) {
      emit("play-hit", result.hits);
    }
  };

  return {
    slideRef: (element: SVGGElement): void => {
      slideLayer = element;
    },
    transientRef: (element: SVGGElement): void => {
      transientLayer = element;
    },
    clear,
    clearPlayback,
    clearPlaybackEffects,
    emit,
    frame,
  };
};
