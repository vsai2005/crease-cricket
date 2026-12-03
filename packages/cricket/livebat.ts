/**
 * Kinematic live-bat contact: deterministic swept test between the tracked bat segment and the ball, plus a bounded
 * collision response. Pure functions; the engine owns state and timing. Knows nothing about cameras or pose.
 */
import { BALL_RADIUS } from './config';
import type { Point } from './physics';

export interface BatSample { t: number; grip: Point; tip: Point; trusted: boolean }
export interface BallSample { t: number; position: Point; velocity: Point }
export interface LiveHit {
  t: number; point: Point; batVelocity: Point; s: number;
  /** Ball centre minus the closest blade point at contact (metres); respond() splits it into face-width and depth. */
  offset: Point;
}

/** Half the blade width plus a little for the blade's thickness (m). */
export const BAT_HALF_WIDTH = 0.055;
/** The handle (top 25 % of grip->tip) cannot strike the ball. */
export const BLADE_START = 0.25;
export const MAX_BAT_SPEED = 35;
export const MAX_EXIT_SPEED = 46;
export const RESTITUTION = 0.45;
/** Contact assistance (Easy mode) widens the effective blade by at most this much. */
export const MAX_ASSIST = 0.2;
const SUBSTEPS = 6;

const lerp = (a: number, b: number, k: number) => a + (b - a) * k;
const lerpP = (a: Point, b: Point, k: number): Point => ({ x: lerp(a.x, b.x, k), y: lerp(a.y, b.y, k), z: lerp(a.z, b.z, k) });
const subP = (a: Point, b: Point): Point => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z });
const dot = (a: Point, b: Point) => a.x * b.x + a.y * b.y + a.z * b.z;
const lenP = (a: Point) => Math.hypot(a.x, a.y, a.z);
const scale = (a: Point, s: number): Point => ({ x: a.x * s, y: a.y * s, z: a.z * s });

/** Bat segment at time t, linearly interpolated between two trusted samples. */
export function batAt(a: BatSample, b: BatSample, t: number): { grip: Point; tip: Point } {
  const k = b.t > a.t ? Math.min(1, Math.max(0, (t - a.t) / (b.t - a.t))) : 1;
  return { grip: lerpP(a.grip, b.grip, k), tip: lerpP(a.tip, b.tip, k) };
}

/** Closest point on the striking part of the blade; returns the parameter s (0 = grip, 1 = tip) and distance. */
export function closestOnBlade(grip: Point, tip: Point, p: Point): { s: number; distance: number; point: Point } {
  const ax = subP(tip, grip), l2 = dot(ax, ax);
  const s = l2 > 1e-9 ? Math.min(1, Math.max(BLADE_START, dot(subP(p, grip), ax) / l2)) : BLADE_START;
  const point = { x: grip.x + ax.x * s, y: grip.y + ax.y * s, z: grip.z + ax.z * s };
  return { s, distance: lenP(subP(p, point)), point };
}

/**
 * Earliest contact between the bat (swept from sample a to b) and the ball (piecewise-linear through `balls`), in the
 * time window [a.t, b.t]. Sub-stepped finely enough that a 35 m/s bat and a 40 m/s ball cannot tunnel through.
 */
export function sweepContact(a: BatSample, b: BatSample, balls: readonly BallSample[], assist = 0): LiveHit | null {
  if (!a.trusted || !b.trusted || b.t <= a.t || balls.length < 2) return null;
  const reach = BALL_RADIUS + BAT_HALF_WIDTH + Math.min(MAX_ASSIST, Math.max(0, assist));
  for (let i = 1; i < balls.length; i++) {
    const p0 = balls[i - 1], p1 = balls[i];
    if (p1.t < a.t || p0.t > b.t) continue;
    for (let k = 0; k <= SUBSTEPS; k++) {
      const t = lerp(p0.t, p1.t, k / SUBSTEPS);
      if (t < a.t || t > b.t) continue;
      const ball = lerpP(p0.position, p1.position, k / SUBSTEPS);
      const bat = batAt(a, b, t);
      const c = closestOnBlade(bat.grip, bat.tip, ball);
      if (c.distance <= reach) {
        const dt = 1 / 60;
        const before = batAt(a, b, t - dt);
        const pb = closestOnBlade(before.grip, before.tip, ball).point;
        let v = scale(subP(c.point, pb), 1 / Math.max(dt, t - Math.max(a.t, t - dt)));
        const sp = lenP(v);
        if (sp > MAX_BAT_SPEED) v = scale(v, MAX_BAT_SPEED / sp); // noisy tracking cannot create huge impulses
        return { t, point: ball, batVelocity: v, s: c.s, offset: subP(ball, c.point) };
      }
    }
  }
  return null;
}

export type LiveQuality = 'edge' | 'good' | 'perfect';

/**
 * Bounded bat-ball response. The face normal is estimated from the bat's motion perpendicular to its axis (a still bat
 * blocks toward the bowler). Off-centre contacts (near the edge or handle) are edges with deflected, reduced speed.
 */
export function respond(hit: LiveHit, grip: Point, tip: Point, ballVelocity: Point, deterministicNoise: number, timingQuality: LiveQuality):
  { velocity: Point; quality: LiveQuality } {
  const axisLen = lenP(subP(tip, grip)) || 1;
  const axis = scale(subP(tip, grip), 1 / axisLen);
  const vb = hit.batVelocity;
  const perp = subP(vb, scale(axis, dot(vb, axis)));
  let n = lenP(perp) > 1.5 ? scale(perp, 1 / lenP(perp)) : { x: 0, y: 0, z: -1 };
  if (dot(n, ballVelocity) > 0) n = scale(n, -1);
  // Off-centre along the blade WIDTH (perpendicular to the bat axis and the face normal): that is what makes an edge.
  const width = { x: axis.y * n.z - axis.z * n.y, y: axis.z * n.x - axis.x * n.z, z: axis.x * n.y - axis.y * n.x };
  const offCentre = Math.abs(dot(hit.offset, width));
  const rel = subP(ballVelocity, vb);
  const vn = dot(rel, n);
  const edge = offCentre > BAT_HALF_WIDTH * 0.8 || hit.s < 0.35;
  let out: Point = vn < 0 ? subP(ballVelocity, scale(n, (1 + RESTITUTION) * vn)) : { x: ballVelocity.x * 0.5 + vb.x * 0.5, y: ballVelocity.y * 0.5 + vb.y * 0.5, z: ballVelocity.z * 0.5 + vb.z * 0.5 };
  // An edge carries on toward the keeper/slips with a small deflection (this is what makes edge catches possible).
  if (edge) out = { x: ballVelocity.x * 0.7 + deterministicNoise * 4, y: Math.abs(ballVelocity.y) * 0.3 + 1.2, z: Math.abs(ballVelocity.z) * 0.7 };
  const speed = lenP(out);
  if (speed > MAX_EXIT_SPEED) out = scale(out, MAX_EXIT_SPEED / speed);
  if (speed < 0.5) out = { x: 0, y: 0.2, z: -0.5 };
  return { velocity: out, quality: edge ? 'edge' : timingQuality };
}
