import type { Vector3 } from 'three';
import type { GameSnapshot } from '../../../../packages/cricket';
import { hits } from './meetBall';

/**
 * A ball that hits the pads. The match has its pads half a step in front of the stumps and in line with them; the drawn batter stood beside
 * the stumps, so the ball went past his front leg and stopped in the air behind it. Here his legs go to the line of the ball while it comes,
 * as a batter's do who plays no stroke or misses, and the ball stops at the pad it is seen to hit. Drawing only.
 */
export interface OnPad { x: number; y: number; z: number; t: number; /** It has hit him. */ hit: boolean }
type Seen = Pick<GameSnapshot, 'time' | 'padsAhead' | 'stroke' | 'events' | 'stage'>;
/** With no stroke begun this long (s) before the ball is there, none will come in time. */
const TOO_LATE = .1;
/** How long before the ball he moves, and how long it takes him (s). */
const STARTS = .26, TAKES = .22;
/** No further than this (m) to either side. */
export const SHUFFLE = .6;
const ease = (v: number) => { const k = Math.min(1, Math.max(0, v)); return k * k * (3 - 2 * k); };

/** Where the ball hits his pads, or is about to: null when it does not, or while his bat may still get there first. */
export function onPad(s: Seen): OnPad | null {
  const e = s.events?.find(v => v.type === 'pad');
  if (e) return s.events!.some(v => v.type === 'bat' && v.t <= e.t) ? null : { x: e.x ?? 0, y: e.y ?? .4, z: e.z ?? 9.6, t: e.t, hit: true };
  const a = s.padsAhead;
  if (!a || (s.stroke ? hits(s.stroke) : s.time < a.t - TOO_LATE - TAKES)) return null;
  return { ...a, hit: false };
}
/** How much of the way into line he has come (0 to 1). */
export const inLine = (pad: OnPad, time: number) => ease((time - pad.t + STARTS) / TAKES);

const RADIUS = .036, G = 9.81, BOUNCE = .38;
/** How high a ball is that drops from `from` (m), `t` seconds later: it bounces twice, lower each time, and lies still. */
export function dropped(from: number, t: number): number {
  let high = Math.max(0, from - RADIUS), left = t - Math.sqrt(2 * high / G);
  if (left < 0) return from - G * t * t / 2;
  for (let i = 0; i < 2; i++) { const up = Math.sqrt(2 * G * high) * BOUNCE, flight = 2 * up / G; if (left < flight) return RADIUS + up * left - G * left * left / 2; left -= flight; high *= BOUNCE * BOUNCE; }
  return RADIUS;
}
/** The ball in the picture. `surface`: how far down the pitch the front of his pad is (z). It waits there for the match, a few hundredths of a
 * second, and drops away from it. `dead`: the match has stopped it in the air where it was, because he is out or it is being looked at. */
export function stopAtPad(pad: OnPad, time: number, surface: number, ball: Vector3, dead = false): void {
  if (!pad.hit) { if (ball.z > surface) ball.z = surface; return; }
  const t = Math.max(0, time - pad.t);
  if (dead) { ball.set(pad.x + .05 * (1 - Math.exp(-2 * t)), dropped(pad.y, t), surface - .42 * (1 - Math.exp(-2.4 * t))); return; }
  ball.z += (surface - pad.z) * Math.exp(-t / .35);
}
