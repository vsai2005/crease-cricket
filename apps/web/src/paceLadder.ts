/**
 * Playability V4 pace ladder (camera Easy): start at the gentle pace, step up after 3 good hits in a row, step back
 * down after 2 misses in a row. Steps are bands above the starting pace (0..MAX_STEP).
 */
export const MAX_STEP = 2;
export interface Ladder { step: number; hits: number; misses: number }
export const LADDER_START: Ladder = { step: 0, hits: 0, misses: 0 };
const GOOD = new Set(['perfect', 'clean']);
const BAD = new Set(['miss', 'early', 'late', 'edge', 'tracking-lost']);

/** The ladder after one delivery's verdict. Leaves, blocks and unknown verdicts change nothing. */
export function climb(l: Ladder, verdict: string): Ladder {
  if (GOOD.has(verdict)) {
    const hits = l.hits + 1;
    return hits >= 3 && l.step < MAX_STEP ? { step: l.step + 1, hits: 0, misses: 0 } : { step: l.step, hits: Math.min(hits, 3), misses: 0 };
  }
  if (BAD.has(verdict)) {
    const misses = l.misses + 1;
    return misses >= 2 && l.step > 0 ? { step: l.step - 1, hits: 0, misses: 0 } : { step: l.step, hits: 0, misses: Math.min(misses, 2) };
  }
  return l;
}
