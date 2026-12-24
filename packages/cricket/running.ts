/**
 * Batter running (Physics V2). Two simulated batters with human running limits; runs are completed by actually
 * reaching the far popping crease with the bat grounded beyond it. Arcade-accessible: running is automatic by default
 * (the physical player never runs), with optional manual run / stop calls.
 *
 * Along the pitch: the striker's end is +z (popping crease at STRIKER_CREASE_Z), the bowler's end is -z.
 */
import { BOWLER_CREASE_Z, STRIKER_CREASE_Z } from './config';

export interface RunnerParams { maxSpeed: number; accel: number; decel: number; turnTime: number; batReach: number }
/** A cricketer in pads: ~6.9 m/s top speed; a single takes about 3.1-3.5 s (measured running is ~3-4 s, professionals ~3). */
/** Extra reach (m) of a full-length dive for the crease. */
export const DIVE_REACH = 0.7;
export const RUNNER: RunnerParams = { maxSpeed: 6.9, accel: 4.8, decel: 6.5, turnTime: 0.35, batReach: 1.05 };

export type RunnerState = 'set' | 'backing-up' | 'running' | 'turning' | 'stopping' | 'returning' | 'stopped' | 'out';

export interface Runner {
  id: number;
  /** Lateral lane (m) so the two batters do not collide; batters run off the pitch strip. */
  x: number;
  z: number;
  v: number; // signed velocity along z
  /** +1 running toward the striker's end, -1 toward the bowler's end, 0 not running. */
  dir: -1 | 0 | 1;
  /** End the runner is heading to / standing at. */
  target: 'striker' | 'bowler';
  state: RunnerState;
  stateTime: number;
  /** Grounded bat or body position along z (what counts for being "in ground"). */
  ground: number;
  /** Batting stance x (striker) for the visible character. */
  diving: boolean;
}

export const creaseZ = (end: 'striker' | 'bowler') => end === 'striker' ? STRIKER_CREASE_Z : BOWLER_CREASE_Z;
/** Where a batter stands / turns: just behind the popping crease. */
export const restZ = (end: 'striker' | 'bowler') => end === 'striker' ? STRIKER_CREASE_Z + 0.55 : BOWLER_CREASE_Z - 0.55;

export function inGround(r: Pick<Runner, 'ground'>, end: 'striker' | 'bowler'): boolean {
  return end === 'striker' ? r.ground >= STRIKER_CREASE_Z : r.ground <= BOWLER_CREASE_Z;
}

/** `bowlerSide`: world x sign of the bowler's run-in (bowling.ts bowlerSideX). The non-striker stands on the other side
 * of the stumps (Playability V4: he stood in the right-arm-over bowler's path), in a lane clear of the striker's. */
export function makeRunners(hand: 'left' | 'right', bowlerSide: 1 | -1 = 1): [Runner, Runner] {
  const h = hand === 'left' ? -1 : 1;
  const striker: Runner = { id: 0, x: -0.55 * h, z: restZ('striker'), v: 0, dir: 0, target: 'striker', state: 'set', stateTime: 0, ground: restZ('striker'), diving: false };
  const non: Runner = { id: 1, x: -1.45 * bowlerSide, z: restZ('bowler'), v: 0, dir: 0, target: 'bowler', state: 'set', stateTime: 0, ground: restZ('bowler'), diving: false };
  return [striker, non];
}

/** The non-striker backs up: he walks this far out of his ground with the bowler's last strides, and is there at the release. */
export const BACKING_UP = { z: BOWLER_CREASE_Z + .35, seconds: .9 };
export function backUp(r: Runner, untilRelease: number): void {
  if (r.state !== 'set' || untilRelease > BACKING_UP.seconds) return;
  const k = 1 - Math.max(0, untilRelease) / BACKING_UP.seconds, from = restZ('bowler'), way = BACKING_UP.z - from;
  r.z = from + way * k * k * (3 - 2 * k);
  r.v = untilRelease > 0 ? way * 6 * k * (1 - k) / BACKING_UP.seconds : 0;
  r.ground = r.z;
}

/** Time to run from the current position/velocity to make ground at an end (s). */
export function timeToGround(r: Runner, end: 'striker' | 'bowler', p: RunnerParams = RUNNER): number {
  const goal = creaseZ(end) + (end === 'striker' ? 1 : -1) * 0.05;
  const dir = goal > r.z ? 1 : -1;
  // Bat reach: the batter grounds the bat ~1 m ahead of the body.
  const d = Math.max(0, Math.abs(goal - r.z) - p.batReach);
  const v0 = Math.max(0, r.v * dir);
  const turn = r.v * dir < -0.5 ? p.turnTime + Math.abs(r.v) / p.decel : 0;
  const dAcc = (p.maxSpeed * p.maxSpeed - v0 * v0) / (2 * p.accel);
  const run = d <= dAcc ? (-v0 + Math.sqrt(v0 * v0 + 2 * p.accel * d)) / p.accel : (p.maxSpeed - v0) / p.accel + (d - dAcc) / p.maxSpeed;
  return turn + run;
}

/** Advance one runner toward its target end. Returns true when it has just made ground at the target. */
export function stepRunner(r: Runner, dt: number, p: RunnerParams = RUNNER): boolean {
  r.stateTime += dt;
  if (r.state === 'out' || r.state === 'set' || r.state === 'stopped' || r.state === 'backing-up') {
    r.ground = r.z + (r.target === 'striker' ? 0.25 : -0.25);
    return false;
  }
  if (r.state === 'turning') {
    r.v = 0;
    if (r.stateTime >= p.turnTime) { r.state = 'running'; r.stateTime = 0; }
    return false;
  }
  const goalRest = restZ(r.target);
  const dir = goalRest > r.z ? 1 : -1;
  const dist = Math.abs(goalRest - r.z);
  const madeBefore = inGround(r, r.target);
  // Accelerate toward the end, decelerate to stop just past the crease.
  const stopDist = (r.v * r.v) / (2 * p.decel);
  let a = dist <= stopDist + 0.05 ? -Math.sign(r.v || dir) * p.decel : dir * p.accel;
  if (r.state === 'stopping') a = -Math.sign(r.v) * p.decel;
  r.v += a * dt;
  if (Math.abs(r.v) > p.maxSpeed) r.v = Math.sign(r.v) * p.maxSpeed;
  if (r.state === 'stopping' && Math.abs(r.v) < 0.2) { r.v = 0; r.state = 'stopped'; }
  if (dist < 0.06 && Math.abs(r.v) < 0.8) { r.z = goalRest; r.v = 0; r.state = 'stopped'; }
  r.z += r.v * dt;
  r.dir = r.v > 0.1 ? 1 : r.v < -0.1 ? -1 : 0;
  // The bat is grounded and slid ahead of the body in the last 2.5 m before the crease.
  const crease = creaseZ(r.target);
  const toCrease = (crease - r.z) * dir;
  // A diving batter (round 3: a tight run) stretches bat and body ~0.7 m further toward the crease.
  r.ground = toCrease < 2.5 && toCrease > -1 ? r.z + dir * (p.batReach + (r.diving ? DIVE_REACH : 0)) : r.z + dir * 0.2;
  return !madeBefore && inGround(r, r.target);
}

/**
 * Should the batters take (another) run? Compare the slower batter's time to make ground with the fielding side's
 * best time to get the ball to the stumps at the danger end. `margin` > 0 is caution; chasing sides accept less.
 */
export function shouldRun(etaBall: number, etaRunners: number, margin: number): boolean {
  return etaBall - etaRunners > margin;
}
