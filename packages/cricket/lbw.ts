/**
 * Leg before wicket (Law 36, MCC 2017 Code 4th ed. 2026) — gameplay implementation.
 * Implemented conditions: the ball must not pitch outside leg stump; it must hit the striker's person (pads model)
 * without first touching the bat; the impact must be in line (between wicket and wicket), or outside off stump only when
 * no stroke was attempted; the predicted path (authoritative ball model continued from the impact, ignoring the
 * batter) must hit the wicket. Not modelled: umpire's call margins, DRS, "genuinely attempting to play" judgement
 * beyond a bat-speed threshold.
 */
import { BALL_RADIUS, STEP, WICKET_HEIGHT, WICKET_WIDTH, WICKET_Z } from './config';
import { advanceBall, castAnalyticWicket, copyBall, type Ball, type Point } from './physics';

export interface Pad { x: number; z: number; radius: number; top: number }

/** Striker's leg pads (two vertical capsules) for a body position. `hand`: +1 right-handed. */
export function padsFor(bodyX: number, bodyZ: number, hand: 1 | -1): [Pad, Pad] {
  return [
    { x: bodyX + 0.5 * hand, z: bodyZ - 0.38, radius: 0.085, top: 0.95 }, // front leg (toward the bowler)
    { x: bodyX + 0.36 * hand, z: bodyZ + 0.18, radius: 0.085, top: 0.95 }, // back leg
  ];
}

/** Ball segment vs pad capsule: fraction along the segment of first contact, or -1. */
export function padContact(pad: Pad, from: Point, to: Point): number {
  const r = pad.radius + BALL_RADIUS;
  const dx = to.x - from.x, dz = to.z - from.z;
  const fx = from.x - pad.x, fz = from.z - pad.z;
  const a = dx * dx + dz * dz, b = 2 * (fx * dx + fz * dz), c = fx * fx + fz * fz - r * r;
  let k: number;
  if (c <= 0) k = 0;
  else {
    if (a < 1e-12) return -1;
    const disc = b * b - 4 * a * c;
    if (disc < 0) return -1;
    k = (-b - Math.sqrt(disc)) / (2 * a);
    if (k < 0 || k > 1) return -1;
  }
  const y = from.y + (to.y - from.y) * k;
  return y <= pad.top + BALL_RADIUS ? k : -1;
}

export interface LbwInput {
  pitch: Point | null; impact: Point; ballAtImpact: Ball; hand: 1 | -1; batFirst: boolean; strokeAttempted: boolean;
}
export interface LbwDecision {
  out: boolean; reason: string; pitchedOutsideLeg: boolean; inLine: boolean; wouldHit: boolean; predicted: Point[];
  /** Ball-tracking graphic inputs (round 3 presentation): where it pitched and hit the pad, batting hand, bat first. */
  pitch?: Point | null; impact?: Point; hand?: 1 | -1; batFirst?: boolean;
}

const STUMP_HALF = WICKET_WIDTH / 2;

export function decideLbw(input: LbwInput, scratch: Ball): LbwDecision {
  const { pitch, impact, hand } = input;
  const legSide = (x: number) => x * hand < -(STUMP_HALF + BALL_RADIUS);
  const offSide = (x: number) => x * hand > STUMP_HALF + BALL_RADIUS;
  const pitchedOutsideLeg = !!pitch && legSide(pitch.x);
  const inLine = !legSide(impact.x) && !offSide(impact.x);
  const outsideOffNoShot = offSide(impact.x) && !input.strokeAttempted;
  // Predicted path from the impact point.
  copyBall(scratch, input.ballAtImpact);
  const predicted: Point[] = [{ ...scratch.position }];
  let wouldHit = false;
  for (let i = 0; i < 240 && scratch.position.z < WICKET_Z + 0.3; i++) {
    const from = { ...scratch.position };
    advanceBall(scratch, STEP, true);
    if (i % 4 === 0) predicted.push({ ...scratch.position });
    if (castAnalyticWicket(from, scratch.position) !== null) { wouldHit = true; break; }
  }
  void WICKET_HEIGHT;
  let reason: string;
  let out = false;
  if (input.batFirst) reason = 'Not out: bat first';
  else if (pitchedOutsideLeg) reason = 'Not out: pitched outside leg';
  else if (!inLine && !outsideOffNoShot) reason = legSide(impact.x) ? 'Not out: impact outside leg' : 'Not out: impact outside off (shot offered)';
  else if (!wouldHit) reason = 'Not out: missing the stumps';
  else { out = true; reason = 'Out: LBW'; }
  return { out, reason, pitchedOutsideLeg, inLine, wouldHit, predicted, pitch: pitch ? { ...pitch } : null, impact: { ...impact }, hand, batFirst: input.batFirst };
}
