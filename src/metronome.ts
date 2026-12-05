export type Metronome = {
  click: (strong: boolean) => void;
  close: () => Promise<void>;
};
export const createMetronome = (): Metronome => {
  let context: AudioContext | null = null;
  return {
    click(strong): void {
      context ??= new AudioContext();
      void context.resume();
      const oscillator = context.createOscillator();
      const gain = context.createGain();
      const now = context.currentTime;
      oscillator.frequency.value = strong ? 1500 : 1000;
      gain.gain.setValueAtTime(0.12, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.045);
      oscillator.connect(gain);
      gain.connect(context.destination);
      oscillator.start();
      oscillator.stop(now + 0.05);
    },
    async close(): Promise<void> {
      if (context) {
        const closing = context;
        context = null;
        await closing.close();
      }
    },
  };
};
