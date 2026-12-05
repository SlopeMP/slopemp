import { shareSamples } from "./shared-samples";
import { decodePCMSoundFont, parseSoundFont } from "./synth/soundfont-file";
import type { SoundFont, SoundFontPreset } from "./synth/soundfont-file";

export type AudioResource = {
  left: Float32Array;
  right: Float32Array;
  sampleRate: number;
};

const resources = new Map<string, AudioResource>();
const soundFonts = new Map<string, SoundFont>();
// Each playback worker receives decoded resources once, then only replacements.
// Samples stay available on the UI thread for previews, metadata and offline export.
export type AudioResourceUpdate =
  | { type: "remove"; id: string }
  | { type: "sample"; id: string; resource: AudioResource }
  | { type: "soundfont"; id: string; font: SoundFont };
const resourceListeners = new Set<(update: AudioResourceUpdate) => void>();
const notifyAudioResource = (update: AudioResourceUpdate): void => {
  for (const listener of resourceListeners) {
    listener(update);
  }
};
export const applyAudioResourceUpdate = (update: AudioResourceUpdate): void => {
  switch (update.type) {
    case "sample": {
      resources.set(update.id, update.resource);
      soundFonts.delete(update.id);
      break;
    }
    case "soundfont": {
      soundFonts.set(update.id, update.font);
      resources.delete(update.id);
      break;
    }
    case "remove": {
      resources.delete(update.id);
      soundFonts.delete(update.id);
      break;
    }
  }
};
// Export captures decoded resources once, before workers start.
export const snapshotAudioResources = (ids: ReadonlySet<string>): AudioResourceUpdate[] => [
  ...[...resources].flatMap(([id, resource]): AudioResourceUpdate[] =>
    ids.has(id) ? [{ type: "sample", id, resource }] : [],
  ),
  ...[...soundFonts].flatMap(([id, font]): AudioResourceUpdate[] =>
    ids.has(id) ? [{ type: "soundfont", id, font }] : [],
  ),
];
export const getAudioSample = (id: string): AudioResource | undefined => resources.get(id);
export const getSoundFont = (id: string): SoundFont | undefined => soundFonts.get(id);
export const subscribeAudioResources = (
  listener: (update: AudioResourceUpdate) => void,
): (() => void) => {
  resourceListeners.add(listener);
  return (): void => {
    resourceListeners.delete(listener);
  };
};
export const hasAudioResource = (id: string): boolean => resources.has(id) || soundFonts.has(id);
export const registerAudioResource = (
  id: string,
  left: Float32Array,
  right: Float32Array,
  sampleRate: number,
): void => {
  if (left.length === 0 || right.length !== left.length || sampleRate <= 0) {
    throw new Error("Invalid audio sample.");
  }
  const sharedLeft = shareSamples(left);
  const resource = {
    left: sharedLeft,
    right: right === left ? sharedLeft : shareSamples(right),
    sampleRate,
  };
  applyAudioResourceUpdate({ type: "sample", id, resource });
  notifyAudioResource({ type: "sample", id, resource });
};
export const loadAudioResource = async (
  id: string,
  data: ArrayBuffer,
  signal?: AbortSignal,
): Promise<number> => {
  signal?.throwIfAborted();
  // Saved sample and loop positions count frames, so decoding must not depend
  // on the playback device's sample rate.
  const context = new OfflineAudioContext(2, 1, 44_100);
  const buffer = await context.decodeAudioData(data.slice(0));
  signal?.throwIfAborted();
  const left = buffer.getChannelData(0);
  registerAudioResource(
    id,
    left,
    buffer.numberOfChannels > 1 ? buffer.getChannelData(1) : left,
    buffer.sampleRate,
  );
  return buffer.length;
};
export const installAudioResourceAlias = (sourceId: string, destinationId: string): void => {
  const resource = resources.get(sourceId);
  const font = soundFonts.get(sourceId);
  if (!resource && !font) {
    throw new Error("The prepared audio resource is unavailable.");
  }
  if (resource) {
    applyAudioResourceUpdate({ type: "sample", id: destinationId, resource });
    notifyAudioResource({ type: "sample", id: destinationId, resource });
  }
  if (font) {
    applyAudioResourceUpdate({ type: "soundfont", id: destinationId, font });
    notifyAudioResource({ type: "soundfont", id: destinationId, font });
  }
};
export const removeAudioResource = (id: string): void => {
  applyAudioResourceUpdate({ type: "remove", id });
  notifyAudioResource({ type: "remove", id });
};

// Only publish a resource after its sample data and presets are ready.
export const installSoundFont = (id: string, font: SoundFont): SoundFontPreset[] => {
  const sharedFont = { ...font, samples: shareSamples(font.samples) };
  applyAudioResourceUpdate({ type: "soundfont", id, font: sharedFont });
  notifyAudioResource({ type: "soundfont", id, font: sharedFont });
  return font.presets
    .filter(({ bank, program }) => bank <= 16_383 && program <= 127)
    .map(({ name, bank, program }) => ({ name, bank, program }));
};
export const registerSoundFont = (id: string, data: ArrayBuffer): SoundFontPreset[] =>
  installSoundFont(id, decodePCMSoundFont(parseSoundFont(data)));

export const getAudioResourceInfo = (
  id: string,
):
  | {
      frames: number;
      waveform: number[];
    }
  | undefined => {
  const resource = resources.get(id);
  if (!resource) {
    return undefined;
  }
  const waveform = Array.from({ length: 128 }, (_, index): number => {
    const start = Math.floor((index * resource.left.length) / 128);
    const end = Math.max(start + 1, Math.floor(((index + 1) * resource.left.length) / 128));
    let peak = 0;
    for (let i = start; i < end; i++) {
      peak = Math.max(peak, Math.abs(resource.left[i] ?? 0), Math.abs(resource.right[i] ?? 0));
    }
    return peak;
  });
  return { frames: resource.left.length, waveform };
};
