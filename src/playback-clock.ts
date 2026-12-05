export type AudioBlock = {
  id: number;
  start: number;
  end: number;
  duration: number;
  loopStart: number;
  loopEnd: number;
};

// Follow the audio already queued for output, rather than the renderer's future cursor.
// Output acknowledgments anchor interpolation to the AudioContext clock. When rendering
// falls behind, stop at the last available sample instead of drifting ahead of the sound.
export class PlaybackClock {
  private readonly blocks: AudioBlock[] = [];
  private startTime: number | undefined;
  private stoppedPosition = 0;
  private lastSample: { block: AudioBlock; elapsed: number } | undefined;

  public reset(position: number): void {
    this.blocks.length = 0;
    this.startTime = undefined;
    this.stoppedPosition = position;
    this.lastSample = undefined;
  }

  public enqueue(block: AudioBlock): void {
    this.blocks.push(block);
  }

  public consumed(id: number, time: number): void {
    const index = this.blocks.findIndex((block) => block.id === id);
    if (index === -1) {
      return;
    }
    this.stoppedPosition = this.blocks[index]?.end ?? this.stoppedPosition;
    this.blocks.splice(0, index + 1);
    if (this.lastSample && !this.blocks.includes(this.lastSample.block)) {
      this.lastSample = undefined;
    }
    this.startTime = this.blocks.length > 0 ? time : undefined;
  }

  public position(time: number): number {
    // The worklet can still be priming a generation or recovering from an underrun.
    if (this.startTime === undefined) {
      return this.stoppedPosition;
    }
    let elapsed = Math.max(0, time - this.startTime);
    // An output acknowledgment can move the timing estimate back. Keep the
    // displayed cursor moving forward through the queue, even across a loop wrap.
    const { lastSample } = this;
    const lastIndex = lastSample ? this.blocks.indexOf(lastSample.block) : -1;
    for (const [index, block] of this.blocks.entries()) {
      if (index < lastIndex || elapsed >= block.duration) {
        elapsed = Math.max(0, elapsed - block.duration);
        continue;
      }
      if (lastSample?.block === block) {
        elapsed = Math.max(elapsed, lastSample.elapsed);
      }
      this.lastSample = { block, elapsed };
      if (elapsed === block.duration) {
        return block.end;
      }
      const loopLength = block.loopEnd - block.loopStart;
      const wraps = block.end < block.start && loopLength > 0;
      const advance = block.end - block.start + (wraps ? loopLength : 0);
      const position = block.start + advance * (elapsed / block.duration);
      return wraps && position >= block.loopEnd ? position - loopLength : position;
    }
    const lastBlock = this.blocks.at(-1);
    if (!lastBlock) {
      return this.stoppedPosition;
    }
    this.lastSample = { block: lastBlock, elapsed: lastBlock.duration };
    return lastBlock.end;
  }
}
