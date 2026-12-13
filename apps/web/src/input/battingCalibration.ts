import { battingStorage } from './battingLayout';

export const TAP_BEATS = 8;
export const TAP_PERIOD_MS = 750;
export const MAX_INPUT_OFFSET_MS = 250;
export const INPUT_OFFSET_KEY = 'crease.battingOffset.v1';

export const clampInputOffset = (ms: number) => Number.isFinite(ms)
  ? Math.round(Math.max(-MAX_INPUT_OFFSET_MS, Math.min(MAX_INPUT_OFFSET_MS, ms))) : 0;

export function loadInputOffset(): number {
  try { return clampInputOffset(Number(battingStorage()?.getItem(INPUT_OFFSET_KEY))); } catch { return 0; }
}

export function saveInputOffset(ms: number): void {
  try { battingStorage()?.setItem(INPUT_OFFSET_KEY, String(clampInputOffset(ms))); } catch { /* Keep the live offset. */ }
}

export function tapBeatIndex(firstBeat: number, tap: number): number | null {
  if (!Number.isFinite(firstBeat) || !Number.isFinite(tap)) return null;
  const index = Math.round((tap - firstBeat) / TAP_PERIOD_MS);
  return index >= 0 && index < TAP_BEATS
    && Math.abs(tap - (firstBeat + index * TAP_PERIOD_MS)) <= MAX_INPUT_OFFSET_MS ? index : null;
}

/** Require one tap per beat. The engine adds the correction, so late taps give a negative offset. */
export function calibrationOffset(firstBeat: number, taps: readonly number[]): number | null {
  const samples = new Map<number, number>();
  for (const tap of taps) {
    const index = tapBeatIndex(firstBeat, tap);
    if (index !== null && !samples.has(index)) samples.set(index, tap - (firstBeat + index * TAP_PERIOD_MS));
  }
  if (samples.size !== TAP_BEATS) return null;
  const sorted = [...samples.values()].sort((a, b) => a - b);
  return clampInputOffset(-(sorted[TAP_BEATS / 2 - 1] + sorted[TAP_BEATS / 2]) / 2);
}
