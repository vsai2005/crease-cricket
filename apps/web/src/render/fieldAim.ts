import type { FielderView, GameEvent, GameSnapshot } from '../../../../packages/cricket';
import type { PerspectiveCamera, Vector3 } from 'three';
import type { Point } from '../../../../packages/cricket/physics';
import { WICKET_Z } from '../../../../packages/cricket/config';
import { creaseZ, restZ, timeToGround } from '../../../../packages/cricket/running';

// Drawing only: which way a fielder's body and eyes should point. The simulation keeps the direction he last ran in
// while he throws or waits for a throw; nothing here is fed back to it.

export interface GroundPoint { x: number; z: number }
type Runner = NonNullable<GameSnapshot['runners']>[number];

/** Height (m) of the eye target at the stumps or a team-mate's chest. */
export const AIM_HEIGHT = 1.1;

/** Angle (radians) about +y that points +z at the target. */
export const bearing = (from: GroundPoint, to: GroundPoint) => Math.atan2(to.x - from.x, to.z - from.z);

/** Is this point behind the camera or under the lower edge of its picture? Changes `p`. */
export function below(p: Vector3, camera: PerspectiveCamera): boolean {
  p.applyMatrix4(camera.matrixWorldInverse);
  return p.z > -.1 || p.y / -p.z < -Math.tan(camera.fov * Math.PI / 360) / camera.zoom;
}

/** A man watching the ball turns his body no further than he has to: his neck does the last of it (radians). */
export const WATCH_ANGLE = .5;
/** `from` turned toward `to` until it is within `slack` of it; unchanged when it already is. */
export function towards(from: number, to: number, slack: number): number {
  const gap = Math.atan2(Math.sin(to - from), Math.cos(to - from));
  return Math.abs(gap) <= slack ? from : from + gap - Math.sign(gap) * slack;
}

/** A batter who has been no further than this (m) out of his ground steps back into it without turning round. */
const STEP_OUT = 1.6;
/**
 * Which way a batter on his feet faces. Running or turning for the next run: to the end he is going to. Home again: to the
 * middle (he used to stay facing the way he ran, with his back to his partner). `back`: he took a step or two out of his ground,
 * as the other batter does with every ball, and goes back into it with his eyes on the play, walking backwards.
 * `was`, `strayed`: how far he has been from his end since he last stood in it.
 */
export function batterFacing(r: Pick<Runner, 'z' | 'v' | 'state' | 'target'>, was: number): { face: number; back: boolean; strayed: number } {
  const striker = r.z > 0, out = Math.abs(r.z - restZ(striker ? 'striker' : 'bowler')), middle = striker ? Math.PI : 0;
  const strayed = out < .15 && Math.abs(r.v) < .05 && r.state !== 'turning' ? 0 : Math.max(was, out);
  const back = strayed < STEP_OUT && r.v * (striker ? 1 : -1) >= 0 && (r.target === 'striker') === striker;
  const going = r.state === 'running' || r.state === 'turning' || r.state === 'returning' || r.state === 'stopping', to = r.target === 'striker' ? 0 : Math.PI;
  return { face: back ? middle : Math.abs(r.v) > .3 ? (r.v > 0 ? 0 : Math.PI) : going ? to : middle, back, strayed };
}

/**
 * Where a fielder with the ball is going to throw. The simulation chooses the end about 0.2-0.6 s into the gather and
 * does not publish it, so this reads the same facts: the runner with the least time to spare, else the nearer end.
 * A long throw goes to the relay man, who stands on the same line.
 */
export function throwTarget(a: FielderView, s: GameSnapshot): GroundPoint {
  let end: 'striker' | 'bowler' | null = null, least = Infinity;
  for (const r of s.runners ?? [] as Runner[]) {
    if (!onTheMove(r)) continue;
    const z = r.target === 'striker' ? WICKET_Z : -WICKET_Z;
    const margin = timeToGround(r as unknown as Parameters<typeof timeToGround>[0], r.target)
      - Math.hypot(a.x, a.z - z) / 27;
    if (margin < least) { least = margin; end = r.target; }
  }
  end ??= Math.hypot(a.x, a.z - WICKET_Z) <= Math.hypot(a.x, a.z + WICKET_Z) + 15 ? 'striker' : 'bowler';
  return { x: 0, z: end === 'striker' ? WICKET_Z : -WICKET_Z };
}

const onTheMove = (r: Runner) => (r.target === 'striker' || r.target === 'bowler') && (r.state === 'running' || r.state === 'turning' || r.state === 'returning');

/** The non-striker stepping back into his ground after backing up: nobody throws at that. */
const homeSoon = (r: Runner) => Math.abs(r.z - creaseZ(r.target as 'striker' | 'bowler')) < 1.2;

/**
 * He has the ball at the stumps and nobody is running: the simulation lets him keep it. It still goes through its 'prepare-throw' state
 * first, and the keeper wound up and spun round after every throw he took (seen on film).
 */
export function keepsBall(a: FielderView, s: GameSnapshot): boolean {
  if (!a.hasBall || (a.role === 'fielder' && Math.hypot(a.x, Math.abs(a.z) - WICKET_Z) >= 3)) return false;
  return !(s.runners ?? []).some(r => onTheMove(r) && !homeSoon(r));
}

/** The last throw of this ball, from its release until somebody gathers, drops or deflects it. */
export function throwInFlight(s: GameSnapshot): GameEvent | null {
  if ((s.ballHeld ?? -1) >= 0) return null;
  const events = s.events ?? [];
  for (let i = events.length - 1; i >= 0; i--) {
    const e = events[i];
    if (e.type === 'throw') return e;
    if (e.type === 'collect' || e.type === 'catch' || e.type === 'misfield' || e.type === 'drop') return null;
  }
  return null;
}

/**
 * Seconds until a ball on this ground path is level with the fielder, and where it will be then; null when it is going
 * elsewhere (wider than 1.6 m) or has passed him.
 */
export function ballArrival(a: GroundPoint, ball: Point, v: Point): { t: number; point: Point } | null {
  const speed2 = v.x * v.x + v.z * v.z;
  if (speed2 < 4) return null;
  const t = ((a.x - ball.x) * v.x + (a.z - ball.z) * v.z) / speed2;
  if (t < 0 || t > 3) return null;
  const x = ball.x + v.x * t, z = ball.z + v.z * t;
  if (Math.hypot(x - a.x, z - a.z) > 1.6) return null;
  // He takes it a forearm in front of him, not level with his spine.
  const early = Math.min(t, .4 / Math.sqrt(speed2)), at = t - early;
  return { t: at, point: { x: ball.x + v.x * at, y: Math.max(.036, ball.y + v.y * at - 4.9 * at * at), z: ball.z + v.z * at } };
}

/** A ball in the air coming down to a man's hands: in how long (s), and where. Null for one along the ground, or still rising past him. */
export function comesDown(ball: Point, v: Point): { t: number; x: number; y: number; z: number } | null {
  const falling = ball.y > 2.1 ? 1.7 : v.y < -4 && ball.y > .9 ? Math.min(ball.y, 1.6) : NaN;
  if (Number.isNaN(falling)) return null;
  const t = (v.y + Math.sqrt(Math.max(0, v.y * v.y + 2 * 9.81 * (ball.y - falling)))) / 9.81, slowed = 1 - Math.min(.3, .05 * t);
  return { t, x: ball.x + v.x * t * slowed, y: falling, z: ball.z + v.z * t * slowed };
}
/** It is his: he stands where it comes down, or the match has sent him there. */
export const under = (a: Pick<FielderView, 'x' | 'z' | 'targetX' | 'targetZ' | 'state'>, down: { t: number; x: number; z: number }): boolean => (a.state === 'intercept' || a.state === 'chase')
  && (Math.hypot(down.x - a.targetX, down.z - a.targetZ) < 1.4 + down.t || Math.hypot(down.x - a.x, down.z - a.z) < 1.2);
/** Faster than this nobody goes sideways or backwards (m/s): he turns and runs, and watches the ball over his shoulder, turned towards it by no more than `TWIST`. */
export const SIDEWAYS = 3.2, TWIST = .7;
export function runsFacing(a: Pick<FielderView, 'vx' | 'vz'>, ball: number): number {
  const travel = Math.atan2(a.vx, a.vz), off = Math.atan2(Math.sin(ball - travel), Math.cos(ball - travel));
  return travel + Math.max(-TWIST, Math.min(TWIST, off));
}
