/**
 * Playability V4 camera assists that work on time:
 * - slowMoScale: game time slows near the bat (Beginner). The camera's delay stays the same in real time, so in
 *   game time it shrinks: at 0.5x a 150 ms camera delay costs only 75 ms of ball travel.
 * - ringView: an approach ring that closes on the ball exactly as it reaches the bat (an osu!-style "now" cue).
 * - autoOffset: nudges the player's saved timing offset when their last swings were consistently early or late.
 */
export interface TimeInput {
  phase: string; time: number; contactTime: number; releaseTime?: number;
  /** Buttons: when to press (s) and how far either side of it is still perfect. The ring then closes at the press. */
  due?: number; perfect?: number;
}

export const SLOW = { factor: 0.5, inStart: 0.75, inEnd: 0.45, outStart: 0.1, outEnd: 0.4 } as const;
const smooth = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

/** Game-time scale (0.5..1) for this moment of the delivery. */
export function slowMoScale(s: TimeInput): number {
  if (s.phase !== 'bowling' || s.releaseTime === undefined || s.time < s.releaseTime || !(s.contactTime > s.releaseTime)) return 1;
  const d = s.time - s.contactTime; // negative while the ball is on its way
  const into = smooth(-SLOW.inStart, -SLOW.inEnd, d), out = smooth(SLOW.outStart, SLOW.outEnd, d);
  return 1 - (1 - SLOW.factor) * into * (1 - out);
}

/**
 * A camera shows a movement a sixth of a second after it was made, and the strike of a swing can only be told once the
 * hands are down. So while a stroke may be coming and the ball is about to arrive, the ball waits (at a tenth of its
 * speed): shortly for lifted hands, longer once they come down. The stroke is still timed against the ball as it ran before
 * the wait (`swingTime`).
 */
export const WAIT = { factor: .1, from: -.12, to: .04, upMs: 350, downMs: 650 } as const;
export function swingWait(s: TimeInput, stage: 'still' | 'up' | 'down', waitedMs: number): boolean {
  const d = s.time - s.contactTime;
  return stage !== 'still' && waitedMs < (stage === 'down' ? WAIT.downMs : WAIT.upMs) && s.phase === 'bowling' && s.releaseTime !== undefined && s.time > s.releaseTime && d > WAIT.from && d < WAIT.to;
}

/** A camera's picture carries a time a little after the movement in it (measured with a person's swing: 25-98 ms). What is
 * left of it differs between cameras and is learned from the player's own swings (autoOffset). */
export const CAMERA_LATE_MS = 40;

/** When the ball began to wait: wall clock (ms), the delivery's clock (s), and how fast that clock ran until then. */
export interface WaitStart { wallMs: number; time: number; speed: number }
/** The delivery's clock at `wallMs`, as if the ball had not waited. `engineTime` is the real one at that moment. */
export function swingTime(engineTime: number, wallMs: number, wait: WaitStart | null): number {
  return wait && wallMs > wait.wallMs ? wait.time + (wallMs - wait.wallMs) / 1000 * wait.speed : engineTime;
}

/** `maxScale` for a camera player, who stands back from the screen; `buttonScale` for one who holds it. */
export const RING = { lead: 1.0, maxScale: 4, buttonScale: 2 } as const;
/** The ring's size (px) at the moment itself, for a ball drawn with radius `r`. The wide ring covered the bowler on a phone,
 * so with the buttons it stays close to the ball. */
export const ringSize = (r: number, buttons: boolean): number => buttons ? Math.max(16, r * 3.4) : Math.max(22, r * 5);
/** Ring scale (1 = touching the ball) and opacity, or null when there is nothing to show. `now` at the moment. */
export function ringView(s: TimeInput): { scale: number; opacity: number; now: boolean } | null {
  if (s.phase !== 'bowling' || s.releaseTime === undefined || s.time < s.releaseTime) return null;
  const at = s.due ?? s.contactTime, lead = s.due === undefined ? RING.lead : Math.max(.3, Math.min(RING.lead, s.due - s.releaseTime));
  const k = (at - s.time) / lead; // 1 -> 0 as the ball arrives
  if (k > 1 || k < -0.12) return null;
  return { scale: 1 + ((s.due === undefined ? RING.maxScale : RING.buttonScale) - 1) * Math.max(0, k), opacity: k < 0 ? Math.max(0, 1 + k / 0.12) : Math.min(1, (1 - k) * 3), now: s.perfect === undefined ? k <= 0.05 : Math.abs(s.time - at) <= s.perfect };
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
