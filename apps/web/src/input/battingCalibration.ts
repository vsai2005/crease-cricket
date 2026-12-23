import { battingStorage } from './battingLayout';

export const TAP_BEATS = 8;
export const TAP_PERIOD_MS = 750;
export const MAX_INPUT_OFFSET_MS = 250;
export const INPUT_OFFSET_KEY = 'crease.battingOffset.v1';

export const clampInputOffset = (ms: number) => Number.isFinite(ms)
  ? Math.round(Math.max(-MAX_INPUT_OFFSET_MS, Math.min(MAX_INPUT_OFFSET_MS, ms))) : 0;

/** What a phone usually adds between the picture and the touch, until the player's own shots have shown it. */
export const TOUCH_DELAY_MS = 45;
export function loadInputOffset(touch = false, storage: Pick<Storage, 'getItem'> | undefined = battingStorage()): number {
  const usual = touch ? -TOUCH_DELAY_MS : 0;
  try { const saved = storage?.getItem(INPUT_OFFSET_KEY); return saved == null ? usual : clampInputOffset(Number(saved)); } catch { return usual; }
}

/**
 * The game gets used to the player. Every screen is late by its own amount and every thumb has its habit; what stays the
 * same from shot to shot is taken off, what differs is the player's own timing and still counts. A part of each shot's
 * error goes into the offset: more for the first few shots, then little, so that one bad shot does not move it.
 * `error`: this shot (ms, + = late), judged with `offset`. `shots`: how many it has learned from so far.
 */
export const LEARN = { first: .3, part: .1, early: 60, late: -110, ignore: 230 } as const;
export function learnOffset(error: number, offset: number, shots: number): number {
  if (!Number.isFinite(error) || Math.abs(error) > LEARN.ignore) return offset;
  const next = offset - error * Math.max(LEARN.part, LEARN.first - .04 * shots);
  // A player who set more than this by hand keeps it.
  return Math.round(Math.max(Math.min(LEARN.late, offset), Math.min(Math.max(LEARN.early, offset), next)));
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
