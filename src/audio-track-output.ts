import type { StereoBlock, TrackOutputConfig, TrackStem } from "./audio-transport";

export type { TrackOutputConfig } from "./audio-transport";

// The coordinator reads these samples only after the owning worker publishes
// its reply. The next render starts after mixing, so no sample atomics are needed.
export class AudioTrackOutput {
  public readonly config: TrackOutputConfig;
  public readonly buffers = new Map<string, StereoBlock>();

  public constructor(config: TrackOutputConfig) {
    this.config = config;
    const { buffer, frames, trackIds } = config;
    const channelBytes = frames * Float32Array.BYTES_PER_ELEMENT;
    for (const [index, channelId] of trackIds.entries()) {
      const offset = index * channelBytes * 2;
      this.buffers.set(channelId, {
        left: new Float32Array(buffer, offset, frames),
        right: new Float32Array(buffer, offset + channelBytes, frames),
      });
    }
  }

  public static create(
    frames: number,
    trackIds: readonly string[],
    shared = true,
  ): AudioTrackOutput {
    const bytes = frames * trackIds.length * 2 * Float32Array.BYTES_PER_ELEMENT;
    return new AudioTrackOutput({
      buffer: shared ? new SharedArrayBuffer(bytes) : new ArrayBuffer(bytes),
      frames,
      trackIds: [...trackIds],
    });
  }

  public matches(frames: number, trackIds: readonly string[]): boolean {
    const { config } = this;
    return (
      config.frames === frames &&
      config.trackIds.length === trackIds.length &&
      config.trackIds.every((id, index) => id === trackIds[index])
    );
  }

  public stems(channelIds: readonly string[]): TrackStem[] {
    return channelIds.map((channelId) => {
      const block = this.buffers.get(channelId);
      if (!block) {
        throw new Error("No shared audio output is assigned to this track.");
      }
      return { channelId, ...block };
    });
  }
}
