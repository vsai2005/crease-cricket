/**
 * Playability V4: personal camera-lag calibration ("swing on the beat").
 * The player swings ON a steady beat (anticipation, like rhythm-game calibration, so reaction time is not measured).
 * Each recognised swing's peak timestamp minus its beat is how late this camera + this player register: the median of
 * those differences is subtracted from every swing's timing in play.
 */
export const CALIBRATION_KEY = 'crease.swingOffset.v1';
export const BEAT_MS = 1000;
export const LEAD_IN = 3;
export const SWING_BEATS = 5;
export const OFFSET_RANGE: readonly [number, number] = [-150, 350];

/** Swing beats (performance.now ms) after the lead-in clicks, starting `startMs`. */
export function beatTimes(startMs: number): number[] {
  return Array.from({ length: SWING_BEATS }, (_, i) => startMs + (LEAD_IN + i) * BEAT_MS);
}

/** Median offset (ms) of swing peaks to their nearest beat, or null when fewer than 3 swings matched a beat. */
export function estimateOffset(beats: readonly number[], peaks: readonly number[]): number | null {
  const used = new Set<number>(), diffs: number[] = [];
  for (const p of peaks) {
    let best = -1, bestAbs = Infinity;
    beats.forEach((b, i) => { const a = Math.abs(p - b); if (!used.has(i) && a < bestAbs) { best = i; bestAbs = a; } });
    if (best >= 0 && p - beats[best] >= -400 && p - beats[best] <= 500) { used.add(best); diffs.push(p - beats[best]); }
  }
  if (diffs.length < 3) return null;
  diffs.sort((a, b) => a - b);
  const m = diffs.length % 2 ? diffs[(diffs.length - 1) / 2] : (diffs[diffs.length / 2 - 1] + diffs[diffs.length / 2]) / 2;
  return Math.round(Math.max(OFFSET_RANGE[0], Math.min(OFFSET_RANGE[1], m)));
}

export function loadOffset(store: Pick<Storage, 'getItem'> | undefined = globalThis.localStorage): number {
  try { const v = Number(store?.getItem(CALIBRATION_KEY)); return Number.isFinite(v) ? Math.max(OFFSET_RANGE[0], Math.min(OFFSET_RANGE[1], v)) : 0; } catch { return 0; }
}
export function saveOffset(ms: number, store: Pick<Storage, 'setItem'> | undefined = globalThis.localStorage): void {
  try { store?.setItem(CALIBRATION_KEY, String(Math.round(ms))); } catch { /* private mode */ }
}
