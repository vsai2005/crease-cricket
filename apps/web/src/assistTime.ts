/**
 * Playability V4 camera assists that work on time:
 * - slowMoScale: game time slows near the bat (Beginner). The camera's delay stays the same in real time, so in
 *   game time it shrinks: at 0.5x a 150 ms camera delay costs only 75 ms of ball travel.
 * - ringView: an approach ring that closes on the ball exactly as it reaches the bat (an osu!-style "now" cue).
 * - autoOffset: nudges the player's saved timing offset when their last swings were consistently early or late.
 */
export interface TimeInput { phase: string; time: number; contactTime: number; releaseTime?: number }

export const SLOW = { factor: 0.5, inStart: 0.75, inEnd: 0.45, outStart: 0.1, outEnd: 0.4 } as const;
const smooth = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

/** Game-time scale (0.5..1) for this moment of the delivery. */
export function slowMoScale(s: TimeInput): number {
  if (s.phase !== 'bowling' || s.releaseTime === undefined || s.time < s.releaseTime || !(s.contactTime > s.releaseTime)) return 1;
  const d = s.time - s.contactTime; // negative while the ball is on its way
  const into = smooth(-SLOW.inStart, -SLOW.inEnd, d), out = smooth(SLOW.outStart, SLOW.outEnd, d);
  return 1 - (1 - SLOW.factor) * into * (1 - out);
}

export const RING = { lead: 1.0, maxScale: 4 } as const;
/** Ring scale (1 = touching the ball) and opacity, or null when there is nothing to show. `now` at the moment. */
export function ringView(s: TimeInput): { scale: number; opacity: number; now: boolean } | null {
  if (s.phase !== 'bowling' || s.releaseTime === undefined || s.time < s.releaseTime) return null;
  const k = (s.contactTime - s.time) / RING.lead; // 1 -> 0 as the ball arrives
  if (k > 1 || k < -0.12) return null;
  return { scale: 1 + (RING.maxScale - 1) * Math.max(0, k), opacity: k < 0 ? Math.max(0, 1 + k / 0.12) : Math.min(1, (1 - k) * 3), now: k <= 0.05 };
}

/** New offset (ms) after `errors` (s, + = late): when the last 3 all lean the same way by > 60 ms, move halfway. */
export function autoOffset(errors: readonly number[], offsetMs: number): { offset: number; used: boolean } {
  if (errors.length < 3) return { offset: offsetMs, used: false };
  const last = errors.slice(-3);
  if (!(last.every(e => e > 0.06) || last.every(e => e < -0.06))) return { offset: offsetMs, used: false };
  const med = [...last].sort((a, b) => a - b)[1];
  const step = Math.max(-60, Math.min(60, med * 1000 * 0.5));
  return { offset: Math.round(Math.max(-150, Math.min(350, offsetMs + step))), used: true };
}
