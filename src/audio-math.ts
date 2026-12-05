export type Stereo = [number, number];
export const finite = (value: number, fallback = 0): number => {
  if (Number.isFinite(value)) {
    return value;
  }
  return Number.isNaN(value) ? fallback : Math.sign(value) * 1e6;
};
export const clamp = (value: number, min: number, max: number): number =>
  Math.max(min, Math.min(max, finite(value)));
export const TAU = Math.PI * 2;
export const db = (value: number): number => 10 ** (clamp(value, -100, 60) / 20);
