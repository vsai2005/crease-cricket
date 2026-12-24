import { Vector3 } from 'three';
import type { GameSnapshot } from '../../../../packages/cricket';

/**
 * Bat and ball meet in the picture. The match decides a button stroke at a plane 1.1 m in front of the stumps' crease by its timing, and
 * the stroke was drawn where the batter stood: up close the bat passed a metre from the ball. Drawing only, the match knows nothing of it:
 *  - his feet take him to the line of the ball while it comes, as far as a batter moves;
 *  - during the swing he leans into it and his arms reach for it;
 *  - the ball is drawn on along its own line until it is at the bat (a few hundredths of a second), and catches up with itself after that.
 * Everything depends on the match's own clock alone, so a slow replay shows the same.
 */
export type DrawnStroke = NonNullable<GameSnapshot['stroke']>;
type Clip = DrawnStroke['clip'];
type XYZ = { x: number; y: number; z: number };

/** How far past the match's plane they meet (m): in front of the pad off the front foot, under the eyes off the back foot. */
const LATER: Record<Clip, number> = { straight: .35, cover: .35, loft: .35, sweep: .3, defend: .5, backdefend: .8, cut: .75, pull: .42 };
/**
 * Where the middle of the bat is as each stroke meets the ball, seen from the batter (m): towards the off side, up, and down the pitch.
 * Measured in the game without any of this (tests/e2e/batMeetsBall.spec.ts looks after it).
 */
const MIDDLE: Record<Clip, readonly [off: number, up: number, ahead: number]> = {
  straight: [.16, .30, .44], cover: [.34, .38, .23], loft: [.14, .42, .26], sweep: [.38, .20, .86], defend: [.18, .34, .35], backdefend: [.32, .66, .04], cut: [.48, .88, .46], pull: [.27, 1.10, .72],
};
/** Where a batter takes guard: just outside leg stump, his front foot by the popping crease (m from the middle of the stumps, and down the pitch).
 * The match keeps him 20 cm wider and 25 cm deeper, which in the picture was beside the stumps instead of before them. */
export const GUARD = { aside: .45, z: 9.25 } as const;
export const CONTACT = .42;
const FOLLOW = .46, HOLD: Record<Clip, number> = { straight: 1.05, cover: 1.05, loft: 1.2, sweep: 1, defend: .7, backdefend: .7, cut: 1, pull: 1.05 };
/** The middle of the bat lies about this far to the off side of him in a stroke he has not chosen yet. */
const ARMS = .36;
/** How far he goes across before he plays (m), and when: from here to there before the ball arrives (s). */
export const ACROSS = .5;
const STARTS = .42, TAKES = .34;
/** How far the body goes to the ball in the stroke, and how far the arms (m). */
const LEAN = { side: .28, on: .3, back: .2 }, REACH = .4;
/** For a ball lower or higher than the stroke was recorded for the body goes down or comes up this far (m) before the arms do anything: a drive is
 * played from a deep stride with room to rise; a pull, a cut and the back-foot defence stand upright already. */
const STANDS: Record<Clip, readonly [down: number, up: number]> = { straight: [.05, .2], cover: [.05, .2], loft: [.05, .16], defend: [.05, .2], sweep: [.03, .14], pull: [.1, .03], cut: [.08, .03], backdefend: [.08, .03] };
/** Beyond that he tilts the bat to the ball, this far at most (radians). */
export const TILT = .85;

/** Where the match has them meet at the earliest (CONTACT_Z). */
const PLANE = 8.4;
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
const ease = (x: number) => { const k = clamp(x, 0, 1); return k * k * (3 - 2 * k); };

/** A ball hit late is nearer to him already. */
const late = (s: DrawnStroke) => clamp((PLANE - s.meet.advance + LATER[s.clip] - s.meet.z) / Math.max(8, s.meet.vz), 0, .06);
/** When they meet in the picture. */
export const meetsAt = (s: DrawnStroke) => s.impact + late(s);
export const hits = (s: DrawnStroke) => s.quality !== 'miss' && s.meet.reach;

/** Where they meet in the picture. A ball he misses goes past the bat by a hand's breadth. */
export function meetsWhere(s: DrawnStroke, hand: 1 | -1, out: Vector3): Vector3 {
  const { meet } = s, d = late(s);
  if (hits(s)) return out.set(meet.x + meet.vx * d, Math.max(.05, meet.y + meet.vy * d), meet.z + meet.vz * d);
  return out.set(meet.x - hand * .15, clamp(meet.y, .2, 1.2), PLANE - meet.advance + LATER[s.clip]);
}

/** How far the stroke has come (0 to 1; 0 when he stands). The finish is held while the ball runs away. */
export function strokeProgress(s: DrawnStroke, time: number): number {
  const at = meetsAt(s);
  if (time <= s.input) return 0;
  if (time < at) return CONTACT * (time - s.input) / Math.max(1e-6, at - s.input);
  if (time > at + HOLD[s.clip]) return 0;
  return CONTACT + (1 - CONTACT) * Math.min(1, (time - at) / FOLLOW);
}
/** He has played and watches where it goes. */
export const watches = (s: DrawnStroke | null | undefined, time: number) => !!s && time > meetsAt(s) + HOLD[s.clip];

/** Metres he has gone to the off side to be in line, `guard` + `shift` metres from the middle (off side positive) being where the match has him. */
export function across(arrival: { contact: number; x: number } | null | undefined, hand: 1 | -1, stands: number, time: number): number {
  if (!arrival) return 0;
  return clamp(arrival.x * hand - ARMS - stands, 0, ACROSS) * ease((time - arrival.contact + STARTS) / TAKES);
}

export interface Reach { /** The body's share: off side, down the pitch (m). */ off: number; on: number; /** And up (or, below 0, down). */ rise: number; /** The arms' share, seen from him (x to his left, y up, z ahead). */ arms: Vector3; /** How much of it now. */ weight: number; /** Where they meet, seen from him; how much of the tilt towards it, and of the last centimetres. */ ball: Vector3; tilt: number; exact: number }
const at = new Vector3();
/** What it takes from a batter standing at `root` to be on the ball. The figure is posed right-handed; a left-hander is its mirror picture. */
export function reachFor(s: DrawnStroke, hand: 1 | -1, root: XYZ, time: number, out: Reach): Reach {
  meetsWhere(s, hand, at);
  const when = meetsAt(s), [mo, mu, ma] = MIDDLE[s.clip], off = (at.x - root.x) * hand - mo, on = root.z - at.z - ma, up = at.y - mu;
  const body = time < when ? ease((time - s.input) / Math.max(.05, when - s.input)) : 1 - ease((time - when - HOLD[s.clip]) / .45);
  const lo = clamp(off, -LEAN.side, LEAN.side), ln = clamp(on, -LEAN.back, LEAN.on);
  out.off = lo * body; out.on = ln * body;
  const [low, high] = STANDS[s.clip], rise = clamp(up * .68, -low, high);
  out.rise = rise; out.arms.set(-(off - lo), up - rise, on - ln).clampLength(0, REACH);
  out.weight = time < when ? body : 1 - ease((time - when - .02) / .34);
  out.ball.set(-((at.x - root.x) * hand - lo), at.y, root.z - at.z - ln);
  out.tilt = ease(1.15 - Math.abs(time - when) / .08); out.exact = ease(1.3 - Math.abs(time - when) / .04);
  return out;
}
export const noReach = (): Reach => ({ off: 0, on: 0, rise: 0, arms: new Vector3(), weight: 0, ball: new Vector3(), tilt: 0, exact: 0 });

const down = new Vector3(), spot = new Vector3();
/** The last few centimetres, where the arms do not get there: the ball is drawn to the wood. `grip`, `toe`: where the blade begins and ends. */
export function touch(s: DrawnStroke | null | undefined, exact: number, grip: Vector3, toe: Vector3, ball: Vector3): void {
  if (!s || exact <= 0 || !hits(s)) return;
  down.copy(toe).sub(grip); const k = clamp(spot.copy(ball).sub(grip).dot(down) / down.lengthSq(), .1, .95);
  spot.copy(grip).addScaledVector(down, k).sub(ball); const far = spot.length();
  if (far > .03) ball.addScaledVector(spot, exact * Math.min(far - .03, .2) / far); // half a blade and half a ball stay between them
}

const gone = new Vector3();
/** The ball in the picture: on to the bat, then after itself. `ball` holds where it would be drawn, `now` where the match has it (a moment further on). */
export function drawBall(s: DrawnStroke | null | undefined, launch: XYZ | null | undefined, hand: 1 | -1, time: number, now: XYZ, ball: Vector3): void {
  if (!s || !launch || !hits(s) || time <= s.impact || time > s.impact + 1.2) return;
  const d = late(s), { meet } = s, t = time - s.impact;
  if (t < d) { ball.set(meet.x + meet.vx * t, Math.max(.036, meet.y + meet.vy * t), meet.z + meet.vz * t); return; }
  meetsWhere(s, hand, gone);
  gone.x -= meet.x + launch.x * d + ball.x - now.x; gone.y -= meet.y + launch.y * d + ball.y - now.y; gone.z -= meet.z + launch.z * d + ball.z - now.z;
  const keeps = clamp(1.7 / (Math.hypot(launch.x, launch.y, launch.z) + 6), .05, .14);
  ball.addScaledVector(gone, Math.exp(-(t - d) / keeps));
  ball.y = Math.max(.036, ball.y);
}
