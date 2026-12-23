/**
 * Authoritative fielding (Physics V2). Every fielder is a simulated agent with a position, velocity, facing and
 * movement limits; the fielding AI decides tasks; the ENGINE owns the ball and asks this module for contact tests
 * (catch / collect) and throws. Nothing here moves the ball except through those explicit events.
 *
 * Coordinates: see physics.ts. Fielders move on the x/z plane.
 */
import { BALL_RADIUS, beyondRope, insideRope, STEP, WICKET_Z } from './config';
import { advanceBall, ballAt, copyBall, type Ball, type Point } from './physics';
import { positionToWorld, presetPositions, type FieldPositionName, type FieldPreset } from './fieldPositions';

export type FielderState =
  | 'ready' | 'walk-in' | 'split' | 'anticipate' | 'chase' | 'intercept' | 'catch' | 'dive' | 'slide' | 'long-barrier' | 'collect' | 'prepare-throw'
  | 'throw' | 'back-up' | 'cover-stumps' | 'return' | 'recover' | 'keep' | 'bowl' | 'follow-through';

export interface FielderParams {
  maxSpeed: number; accel: number; decel: number; turnRate: number; reaction: number;
  reach: number; diveReach: number; catchSkill: number; groundSkill: number; throwSpeed: number; throwAccuracy: number;
}

export interface Fielder {
  id: number;
  position: FieldPositionName;
  role: 'keeper' | 'bowler' | 'fielder';
  x: number; z: number; vx: number; vz: number; facing: number;
  /** Separate torso yaw keeps animation independent of reach and throw solutions. */
  bodyYaw?: number;
  homeX: number; homeZ: number;
  state: FielderState;
  stateTime: number;
  targetX: number; targetZ: number;
  /** Arrive at speed (running catch / chase) instead of slowing to a stop. */
  runThrough: boolean;
  /** Ball-relative timing for an intercept / catch plan (absolute sim time). */
  planTime: number;
  diveX: number; diveZ: number;
  hasBall: boolean;
  params: FielderParams;
  /** Last attempt result, for feedback/animation. */
  lastAction: '' | 'caught' | 'dropped' | 'collected' | 'misfield' | 'threw' | 'dived' | 'parried';
}

export const FIELDER_PARAMS: FielderParams = {
  // accel 5.5: a club fielder covers 10 m from standing in ~1.9 s (10 m sprint tests); 4.5 left them late, diving.
  maxSpeed: 7.2, accel: 5.5, decel: 7, turnRate: 7, reaction: 0.22,
  reach: 0.85, diveReach: 1.6, catchSkill: 0.86, groundSkill: 0.93, throwSpeed: 28.5, throwAccuracy: 0.85, // throws 24-33 m/s by standard (physics plan step 8)
};
export const KEEPER_PARAMS: FielderParams = {
  maxSpeed: 6.0, accel: 5.5, decel: 8, turnRate: 9, reaction: 0.12,
  reach: 0.95, diveReach: 1.5, catchSkill: 0.93, groundSkill: 0.95, throwSpeed: 22, throwAccuracy: 0.9,
};

export interface PredictedSample { t: number; x: number; y: number; z: number; bounces: number; grounded: boolean; speed: number }

/** Fielders stay this far inside the rope. */
const ROPE_MARGIN = 0.6;
/** Physics plan step 8 (Law 19.5): how much further (m) a fielder at the rope can leap for a catch beyond it. */
export const ROPE_LEAP = 0.4;
const CATCH_MAX_HEIGHT = 2.45;
const PREDICT_DT = 1 / 30;
const PREDICT_SECONDS = 5;

/**
 * Realism loop 2: fielding standard by level (a practice / club side fields worse than a professional one). Scales
 * speed, acceleration, reaction and hands; the keeper keeps most of his skill.
 */
export type FieldingStandard = 'club' | 'good' | 'pro';
export function paramsFor(base: FielderParams, standard: FieldingStandard, keeper: boolean): FielderParams {
  const k = standard === 'club' ? -1 : standard === 'pro' ? 1 : 0, kk = keeper ? 0.5 : 1;
  return {
    ...base,
    maxSpeed: base.maxSpeed + 0.4 * k * kk, accel: base.accel + 0.5 * k * kk, reaction: base.reaction - 0.03 * k * kk,
    catchSkill: Math.min(0.97, base.catchSkill + 0.05 * k * kk), groundSkill: Math.min(0.98, base.groundSkill + 0.03 * k * kk),
    throwSpeed: base.throwSpeed + 4.5 * k * kk, throwAccuracy: Math.min(0.95, base.throwAccuracy + 0.04 * k * kk),
  };
}
/** The bowler fields from his follow-through: off balance, later to react, a hot return catch is a hard chance. */
const bowlerHands = (p: FielderParams, role: string): FielderParams => role === 'bowler' ? { ...p, catchSkill: p.catchSkill - 0.18, reaction: p.reaction + 0.06 } : p;
/** `bowlerSide`: world x sign of the bowler's run-in; the bowler's home is on that side. */
export function makeField(preset: FieldPreset, hand: 'left' | 'right', keeperDistance: number, bowlerSide: 1 | -1 = 1, standard: FieldingStandard = 'good'): Fielder[] {
  return presetPositions(preset, hand, keeperDistance).map((p, id) => {
    let { x, z } = p;
    if (p.name === 'bowler') { x = 0.6 * bowlerSide; z = -8; }
    const role = p.name === 'wicketkeeper' ? 'keeper' : p.name === 'bowler' ? 'bowler' : 'fielder';
    const f: Fielder = {
      id, position: p.name, role, x, z, vx: 0, vz: 0, facing: Math.atan2(-x, WICKET_Z - z),
      homeX: x, homeZ: z, state: role === 'keeper' ? 'keep' : 'ready', stateTime: 0, targetX: x, targetZ: z,
      runThrough: false, planTime: 0, diveX: 0, diveZ: 0, hasBall: false,
      params: bowlerHands(paramsFor(role === 'keeper' ? KEEPER_PARAMS : FIELDER_PARAMS, standard, role === 'keeper'), role), lastAction: '',
    };
    return f;
  });
}

export function cloneFielders(src: readonly Fielder[]): Fielder[] { return src.map(f => ({ ...f, params: f.params })); }

/** Time for a fielder to reach a point from rest/current velocity, including reaction and turning. */
export function timeToReach(f: Fielder, x: number, z: number, reactionLeft: number): number {
  const dx = x - f.x, dz = z - f.z, d = Math.hypot(dx, dz);
  if (d < 1e-3) return reactionLeft;
  const p = f.params;
  const ux = dx / d, uz = dz / d;
  const v0 = Math.max(0, Math.min(p.maxSpeed, f.vx * ux + f.vz * uz));
  const speed = Math.hypot(f.vx, f.vz);
  const heading = speed > 0.5 ? Math.atan2(f.vx, f.vz) : f.facing;
  const want = Math.atan2(dx, dz);
  let turn = Math.abs(want - heading); if (turn > Math.PI) turn = 2 * Math.PI - turn;
  const turnTime = (turn / p.turnRate) * 0.6;
  const dAcc = (p.maxSpeed * p.maxSpeed - v0 * v0) / (2 * p.accel);
  const run = d <= dAcc ? (-v0 + Math.sqrt(v0 * v0 + 2 * p.accel * d)) / p.accel : (p.maxSpeed - v0) / p.accel + (d - dAcc) / p.maxSpeed;
  return reactionLeft + turnTime + run;
}

/** Predict the free ball path (no fielder interaction) with the authoritative ball model at a coarser step. */
export function predictBall(ball: Ball, now: number, scratch: Ball, out: PredictedSample[]): PredictedSample[] {
  out.length = 0;
  copyBall(scratch, ball);
  let t = now;
  out.push({ t, x: scratch.position.x, y: scratch.position.y, z: scratch.position.z, bounces: scratch.bounces, grounded: scratch.grounded, speed: Math.hypot(scratch.velocity.x, scratch.velocity.y, scratch.velocity.z) });
  for (let i = 0; i < PREDICT_SECONDS / PREDICT_DT; i++) {
    // Integrate at the game's fixed step for fidelity, sample at PREDICT_DT.
    for (let k = 0; k < 4; k++) advanceBall(scratch, PREDICT_DT / 4, true);
    t += PREDICT_DT;
    const p = scratch.position;
    out.push({ t, x: p.x, y: p.y, z: p.z, bounces: scratch.bounces, grounded: scratch.grounded, speed: Math.hypot(scratch.velocity.x, scratch.velocity.y, scratch.velocity.z) });
    if (scratch.stopped || beyondRope(p.x, p.z, 1)) break;
  }
  return out;
}

export interface InterceptPlan { fielder: number; t: number; x: number; z: number; y: number; catchable: boolean; dive: boolean; feasible: boolean }

/**
 * Best interception for one fielder: the earliest predicted sample the fielder can reach (on foot, or with a dive for
 * samples arriving soon), respecting reach height. Falls back to the end of the predicted path (chase).
 */
export function planIntercept(f: Fielder, path: readonly PredictedSample[], now: number, reactionLeft: number, ballStruckInAir: boolean): InterceptPlan {
  const p = f.params;
  // Round 2 iteration 2: a skied catch is taken at chest height after settling under it, not at full stretch overhead
  // where the ball first dips below 2.45 m (every skier attempt was at 2.33-2.45 m; only 9 of 80 skiers were attempted).
  if (ballStruckInAir) {
    for (let i = 1; i < path.length; i++) {
      const s = path[i];
      if (beyondRope(s.x, s.z, p.reach + ROPE_LEAP - ROPE_MARGIN)) break; // a leap at the rope (Law 19.5 parry)
      if (s.bounces > 0) break;
      const prev = path[i - 1];
      if (s.y > 1.6 || s.y >= prev.y) continue; // descending, at a comfortable height
      if (timeToReach(f, s.x, s.z, reactionLeft) - p.reach / p.maxSpeed <= s.t - now) return { fielder: f.id, t: s.t, x: s.x, z: s.z, y: s.y, catchable: true, dive: false, feasible: true };
    }
  }
  // Round 2: a standing intercept anywhere along the path beats a dive at an earlier point (the keeper dived at balls
  // coming straight to him because the first reachable sample needed a dive; waiting a moment made it a routine take).
  for (let i = 1; i < path.length; i++) {
    const s = path[i];
    if (beyondRope(s.x, s.z, p.reach - ROPE_MARGIN)) break;
    const airborne = s.bounces === 0 && ballStruckInAir;
    if (s.y > CATCH_MAX_HEIGHT || (!airborne && s.y > 1.6)) continue;
    if (timeToReach(f, s.x, s.z, reactionLeft) - p.reach / p.maxSpeed <= s.t - now) return { fielder: f.id, t: s.t, x: s.x, z: s.z, y: s.y, catchable: airborne, dive: false, feasible: true };
  }
  for (let i = 1; i < path.length; i++) {
    const s = path[i];
    if (beyondRope(s.x, s.z, p.reach - ROPE_MARGIN)) break; // beyond the rope: unreachable
    const airborne = s.bounces === 0 && ballStruckInAir;
    if (s.y > CATCH_MAX_HEIGHT) continue;
    if (!airborne && s.y > 1.6) continue; // bouncing ball above a comfortable pickup height
    const avail = s.t - now;
    // Dive only for a ball that is still quick (> 8 m/s): a slow ball is run down, never dived at (realism loop 1:
    // deep fielders dived at balls dying in the outfield, then fumbled).
    if (avail < 0.9 && s.y < 1.9 && s.speed > 8) {
      const dx = s.x - f.x, dz = s.z - f.z, d = Math.hypot(dx, dz);
      if (d > p.reach && d <= p.reach + p.diveReach && timeToReach(f, s.x - dx / d * (p.reach + p.diveReach * 0.8), s.z - dz / d * (p.reach + p.diveReach * 0.8), reactionLeft) <= avail) {
        return { fielder: f.id, t: s.t, x: s.x, z: s.z, y: s.y, catchable: airborne, dive: true, feasible: true };
      }
    }
  }
  const end = path[path.length - 1];
  const q = { x: end.x, z: end.z }; insideRope(q, ROPE_MARGIN);
  return { fielder: f.id, t: end.t, x: q.x, z: q.z, y: end.y, catchable: false, dive: false, feasible: false };
}

export const BODY_TURN_RATE = 3 * Math.PI;
export function turnBody(from: number, to: number, dt: number): number {
  if (from === to) return from;
  let delta = to - from;
  if (delta > Math.PI) delta -= 2 * Math.PI;
  if (delta < -Math.PI) delta += 2 * Math.PI;
  const limit = BODY_TURN_RATE * dt;
  const yaw = from + Math.max(-limit, Math.min(limit, delta));
  return yaw > Math.PI ? yaw - 2 * Math.PI : yaw < -Math.PI ? yaw + 2 * Math.PI : yaw;
}

export function fieldHeading(f: Fielder, ball?: Point): number {
  const moving = Math.hypot(f.vx, f.vz) > 0.4;
  const travel = moving ? Math.atan2(f.vx, f.vz) : f.facing;
  if (!ball || (f.state !== 'chase' && f.state !== 'intercept')) return travel;
  const bearing = Math.atan2(ball.x - f.x, ball.z - f.z);
  if (!moving) return bearing;
  const lead = Math.atan2(Math.sin(travel - bearing), Math.cos(travel - bearing));
  // A high ball behind the runner calls for a reverse step. Ground interceptions can lead the ball.
  if (ball.y > 2 && Math.abs(lead) > Math.PI / 2) return bearing;
  if (f.state === 'intercept' && ball.y <= 2) return travel - Math.max(-.36, Math.min(.36, lead));
  return bearing + Math.max(-.24, Math.min(.24, lead * .3));
}

/** Steering: move a fielder toward its target with acceleration, deceleration, turn-rate limits and separation. */
export function moveFielder(f: Fielder, all: readonly Fielder[], dt: number, speedCap?: number, ball?: Point): void {
  const previous = f.bodyYaw ?? f.facing;
  const p = f.params;
  if (f.state === 'recover' || f.state === 'prepare-throw' || f.state === 'throw' || f.state === 'catch'
    || f.state === 'collect' || f.state === 'split' || f.state === 'long-barrier' || f.state === 'slide') {
    // Planted poses brake; a slide carries the fielder along their current heading as the turf slows them.
    const decel = f.state === 'slide' ? 16 : p.decel;
    const s = Math.hypot(f.vx, f.vz), ns = Math.max(0, s - decel * dt);
    if (s > 1e-6) { f.vx *= ns / s; f.vz *= ns / s; }
  } else if (f.state === 'dive') {
    const s = 4.5;
    f.vx = f.diveX * s; f.vz = f.diveZ * s;
  } else {
    const dx = f.targetX - f.x, dz = f.targetZ - f.z, d = Math.hypot(dx, dz);
    const cap = Math.min(speedCap ?? p.maxSpeed, p.maxSpeed);
    let want = f.runThrough ? cap : Math.min(cap, Math.sqrt(2 * p.decel * Math.max(0, d - 0.05)));
    if (d < 0.05) want = 0;
    let wx = d > 1e-6 ? dx / d * want : 0, wz = d > 1e-6 ? dz / d * want : 0;
    // Local avoidance: push away from fielders closer than 1.2 m.
    for (const o of all) {
      if (o === f) continue;
      const ox = f.x - o.x, oz = f.z - o.z;
      if (Math.abs(ox) >= 1.2 || Math.abs(oz) >= 1.2) continue;
      const od = Math.hypot(ox, oz);
      if (od > 1e-6 && od < 1.2) { const push = (1.2 - od) * 2; wx += ox / od * push; wz += oz / od * push; }
    }
    // Turn-rate limit at speed: rotate the current heading toward the wanted heading.
    const speed = Math.hypot(f.vx, f.vz), wantSpeed = Math.hypot(wx, wz);
    if (speed > 2 && wantSpeed > 0.5) {
      const h = Math.atan2(f.vx, f.vz), wh = Math.atan2(wx, wz);
      let diff = wh - h; while (diff > Math.PI) diff -= 2 * Math.PI; while (diff < -Math.PI) diff += 2 * Math.PI;
      const maxTurn = p.turnRate * dt * Math.max(0.35, 1 - speed / (p.maxSpeed * 1.6));
      if (Math.abs(diff) > maxTurn) {
        const nh = h + Math.sign(diff) * maxTurn;
        // Sharp turns cost speed (plant and turn).
        const ws = Math.min(wantSpeed, Math.max(1.5, speed * (1 - Math.min(1, Math.abs(diff) / Math.PI) * 0.6)));
        wx = Math.sin(nh) * ws; wz = Math.cos(nh) * ws;
      }
    }
    // Acceleration / deceleration limits.
    let ax = wx - f.vx, az = wz - f.vz;
    const al = Math.hypot(ax, az);
    const slowing = Math.hypot(wx, wz) < speed;
    const lim = (slowing ? p.decel : p.accel) * dt;
    if (al > lim) { ax *= lim / al; az *= lim / al; }
    f.vx += ax; f.vz += az;
    const ns = Math.hypot(f.vx, f.vz);
    if (ns > p.maxSpeed) { f.vx *= p.maxSpeed / ns; f.vz *= p.maxSpeed / ns; }
  }
  f.x += f.vx * dt; f.z += f.vz * dt;
  insideRope(f, ROPE_MARGIN);
  if (Math.hypot(f.vx, f.vz) > 0.4) f.facing = Math.atan2(f.vx, f.vz);
  const tracking = ball && (f.state === 'chase' || f.state === 'intercept');
  f.bodyYaw = turnBody(previous, tracking ? fieldHeading(f, ball) : f.facing, dt);
  f.stateTime += dt;
}

/** Height of a fielder's hands when receiving at a given ball height (for animation and contact). */
export function handPoint(f: Fielder, ballY: number): Point {
  return { x: f.x + Math.sin(f.facing) * 0.35, y: Math.max(0.15, Math.min(2.3, ballY)), z: f.z + Math.cos(f.facing) * 0.35 };
}

/**
 * Closest approach of the ball segment (from -> to) to a fielder's vertical reach cylinder this step. Returns the
 * contact fraction along the segment, or -1. `reach` already includes any dive extension.
 */
export function reachContact(f: Fielder, from: Point, to: Point, reach: number, maxHeight: number, centre?: { x: number; z: number }): number {
  const cx = centre ? centre.x : f.x, cz = centre ? centre.z : f.z;
  const dx = to.x - from.x, dz = to.z - from.z, l2 = dx * dx + dz * dz;
  let k = l2 > 1e-12 ? ((cx - from.x) * dx + (cz - from.z) * dz) / l2 : 0;
  k = Math.max(0, Math.min(1, k));
  const px = from.x + dx * k, pz = from.z + dz * k, py = from.y + (to.y - from.y) * k;
  if (Math.hypot(px - cx, pz - cz) > reach + BALL_RADIUS) return -1;
  if (py > maxHeight || py < 0) return -1;
  return k;
}

/** Probability that an attempt succeeds: skill reduced by ball speed, stretch, height extremes and a dive. */
export function attemptProbability(skill: number, ballSpeed: number, stretch: number, height: number, dive: boolean, catching: boolean): number {
  // Realism loop 1: a fielder in position (small stretch) almost always takes it; difficulty grows with the square of
  // the stretch (a ball at the edge of reach), with pace and with a dive. Height: a catch below the knees or above the
  // head is harder; for ground fielding a low ball is the normal case and only an awkward bounce (waist height) adds.
  // Targets: catch efficiency 75-89 % (MacDonald, 2011 World Cup), routine ground stops ~95 %.
  const s = Math.max(0, Math.min(1, stretch));
  let difficulty = 0.15 * Math.max(0, ballSpeed - 12) / 20 + 0.3 * s * s + (dive ? 0.25 : 0);
  if (catching ? height < 0.25 || height > 2.0 : height > 0.35 && height < 1.0) difficulty += catching ? 0.12 : 0.05;
  if (catching && height > 1.7 && ballSpeed > 20) difficulty += 0.08;
  return Math.max(0.04, Math.min(0.985, skill * (1 - difficulty) + 0.08));
}

export interface ThrowSolution { velocity: Point; flightTime: number; release: Point; /** One-bounce throw. */ bounce?: boolean }

/** Physics plan step 8: a throw whose arc would rise more than this above the release is thrown flatter to bounce in. */
export const THROW_MAX_APEX = 4.5;

/**
 * Throw from a release point to a target point (physics plan step 8): the release angle is solved with the real flight
 * model (drag, bisection on the height at the target's distance), at the speed the distance needs (a flick close in, up
 * to the thrower's maximum). If that arc would rise more than THROW_MAX_APEX, the throw is a one-bounce throw: flatter,
 * at full speed, pitching 4-12 m short of the target and skipping in.
 */
const throwCache = new Map<string, { s: number; a: number; t: number; bounce: boolean }>();
export function solveThrow(release: Point, target: Point, maxSpeed: number, scratch: Ball): ThrowSolution {
  const dx = target.x - release.x, dz = target.z - release.z, d = Math.max(0.5, Math.hypot(dx, dz)), ux = dx / d, uz = dz / d;
  // A throw depends only on distance, height difference and the thrower's speed (calm air): solutions are cached on
  // those, quantised (0.25 m, 0.1 m, 0.5 m/s), so planning can ask often. Deterministic (same inputs, same answer).
  const key = `${Math.round(d * 4)}|${Math.round((target.y - release.y) * 10)}|${Math.round(maxSpeed * 2)}|${Math.round(release.y * 10)}`;
  const hit = throwCache.get(key);
  if (hit) return { velocity: { x: ux * Math.cos(hit.a) * hit.s, y: Math.sin(hit.a) * hit.s, z: uz * Math.cos(hit.a) * hit.s }, flightTime: hit.t, release, bounce: hit.bounce || undefined };
  // Solved at the bucket's own values (not the first caller's), so a result never depends on what was solved before.
  const dq = Math.round(d * 4) / 4, dyq = Math.round((target.y - release.y) * 10) / 10, sq = Math.round(maxSpeed * 2) / 2;
  const ry = Math.round(release.y * 10) / 10;
  const solved = solveThrowUncached({ x: 0, y: ry, z: 0 }, Math.max(0.5, dq), 0, 1, ry + dyq, sq, scratch);
  if (throwCache.size > 4096) throwCache.clear();
  throwCache.set(key, solved);
  return { velocity: { x: ux * Math.cos(solved.a) * solved.s, y: Math.sin(solved.a) * solved.s, z: uz * Math.cos(solved.a) * solved.s }, flightTime: solved.t, release, bounce: solved.bounce || undefined };
}

function solveThrowUncached(release: Point, d: number, ux: number, uz: number, targetY: number, maxSpeed: number, scratch: Ball): { s: number; a: number; t: number; bounce: boolean } {
  const target = { y: targetY };
  const dt = STEP * 3;
  const velocity = (s: number, a: number) => ({ x: ux * Math.cos(a) * s, y: Math.sin(a) * s, z: uz * Math.cos(a) * s });
  /** Fly a throw: height and time where it reaches distance d (NaN if it stops short), apex, first bounce distance. */
  const fly = (s: number, a: number) => {
    copyBall(scratch, ballAt(release, velocity(s, a)));
    let t = 0, apex = release.y, bounceAt = NaN, prevH = 0, prevY = release.y;
    while (t < 6 && !scratch.stopped) {
      advanceBall(scratch, dt, true); t += dt;
      const h = (scratch.position.x - release.x) * ux + (scratch.position.z - release.z) * uz;
      apex = Math.max(apex, scratch.position.y);
      if (scratch.bounces > 0 && Number.isNaN(bounceAt)) bounceAt = h;
      if (h >= d) { const k = (d - prevH) / Math.max(1e-9, h - prevH); return { y: prevY + (scratch.position.y - prevY) * k, t: t - dt + dt * k, apex, bounceAt, bounced: scratch.bounces > 0 }; }
      prevH = h; prevY = scratch.position.y;
    }
    return { y: NaN, t: Infinity, apex, bounceAt, bounced: scratch.bounces > 0 };
  };
  const bisect = (f: (a: number) => number, lo: number, hi: number) => { // f increasing in a; root of f
    for (let i = 0; i < 14; i++) { const m = (lo + hi) / 2; if (f(m) < 0) lo = m; else hi = m; }
    return (lo + hi) / 2;
  };
  // Direct throw: the lowest angle whose flight reaches the target height on the full.
  let s = Math.min(maxSpeed, Math.max(8, 6 + d * 0.9));
  const lo = -0.35, hi = 0.75; // rad
  const direct = (sp: number) => {
    const err = (a: number) => { const r = fly(sp, a); return Number.isNaN(r.y) || r.bounced ? -10 - a : r.y - target.y; };
    if (err(hi) < 0) return null;
    const a = bisect(err, lo, hi), r = fly(sp, a);
    return Number.isNaN(r.y) || r.bounced ? null : { a, r };
  };
  let sol = direct(s);
  if (!sol && s < maxSpeed) { s = maxSpeed; sol = direct(s); }
  if (sol && sol.r.apex - release.y <= THROW_MAX_APEX) return { s, a: sol.a, t: sol.r.t, bounce: false };
  // One-bounce throw at full speed: pitch it 4-12 m short of the target.
  s = maxSpeed;
  const gap = Math.min(12, Math.max(4, d * 0.25)), pitchAt = d - gap;
  const aPitch = bisect(x => { const r = fly(s, x); return (Number.isNaN(r.bounceAt) ? d * 2 : r.bounceAt) - pitchAt; }, -0.3, 0.6);
  // Never above the apex limit: a long throw pitches earlier and skips / runs the rest of the way.
  const aCap = bisect(x => fly(s, x).apex - release.y - (THROW_MAX_APEX - 0.02), -0.3, 0.9);
  const a = Math.min(aPitch, aCap);
  const r = fly(s, a);
  return { s, a, t: Number.isFinite(r.t) ? r.t : d / s * 1.4, bounce: true };
}

/** World positions of the two sets of stumps (x = 0). */
export const STUMPS = { striker: { x: 0, z: WICKET_Z }, bowler: { x: 0, z: -WICKET_Z } } as const;

/**
 * Re-place a field (e.g. a new preset). Keeps ids and roles: the keeper and bowler keep their spots, and the outfield
 * positions of the new plan go to the outfielders that are nearest to them (minimum total squared travel), so a field
 * change moves the fewest players the shortest distance instead of swapping players across the ground by list order.
 * Every fielder's target becomes its (new) home: a stale target from the previous delivery must never steer it.
 */
export function relocate(fielders: Fielder[], preset: FieldPreset, hand: 'left' | 'right', keeperDistance: number, bowlerSide: 1 | -1 = 1): void {
  const fresh = makeField(preset, hand, keeperDistance, bowlerSide);
  if (fielders.length !== fresh.length) { fielders.length = 0; fielders.push(...fresh); return; }
  const place = (t: Fielder, f: Fielder) => {
    t.position = f.position; t.role = f.role; t.homeX = f.homeX; t.homeZ = f.homeZ; t.params = f.params;
    t.targetX = f.homeX; t.targetZ = f.homeZ; t.runThrough = false;
  };
  for (const role of ['keeper', 'bowler'] as const) {
    const t = fielders.find(f => f.role === role), f = fresh.find(x => x.role === role);
    if (t && f) place(t, f);
  }
  const movers = fielders.filter(f => f.role === 'fielder');
  const spots = fresh.filter(f => f.role === 'fielder');
  if (movers.length !== spots.length) { fresh.forEach((f, i) => place(fielders[i], f)); return; }
  const cost = (i: number, j: number) => (movers[i].x - spots[j].homeX) ** 2 + (movers[i].z - spots[j].homeZ) ** 2;
  // Greedy nearest assignment, then pairwise-swap improvement until no swap lowers the total (9 x 9: cheap).
  const assign: number[] = [];
  const free = new Set(spots.map((_, j) => j));
  for (let i = 0; i < movers.length; i++) {
    let best = -1, bc = Infinity;
    for (const j of free) { const c = cost(i, j); if (c < bc) { bc = c; best = j; } }
    assign.push(best); free.delete(best);
  }
  for (let improved = true, guard = 0; improved && guard < 50; guard++) {
    improved = false;
    for (let a = 0; a < movers.length; a++) for (let b = a + 1; b < movers.length; b++) {
      if (cost(a, assign[b]) + cost(b, assign[a]) + 1e-9 < cost(a, assign[a]) + cost(b, assign[b])) {
        [assign[a], assign[b]] = [assign[b], assign[a]]; improved = true;
      }
    }
  }
  movers.forEach((t, i) => place(t, spots[assign[i]]));
}

export { positionToWorld };

/**
 * Physics plan step 8: optical acceleration cancellation (OAC) for a high catch. The fielder never computes where the
 * ball lands: he watches the gaze elevation alpha and keeps d(tan alpha)/dt steady, and the ball's bearing still.
 * - Depth: tan(alpha) accelerating means the ball will carry over him (back off); decelerating, it will fall short (come
 *   in). This signal is used OAC_DEPTH_DELAY late: the sideways move is chosen ~220 ms before the depth move.
 * - Lateral: cancel the drift of the ball's bearing at once.
 * Returns the wanted ground velocity, or null until enough of the flight has been watched.
 */
export interface OacMemory { t: number[]; tan: number[]; bearing: number[] }
export const OAC_DEPTH_DELAY = 0.22;
const OAC_EYE = 1.6, OAC_WIN = 0.06, OAC_DEPTH_GAIN = 12, OAC_LATERAL_GAIN = 3;
export function oacMemory(): OacMemory { return { t: [], tan: [], bearing: [] }; }

export function oacVelocity(mem: OacMemory, f: Pick<Fielder, 'x' | 'z' | 'params'>, ball: Point, t: number): { vx: number; vz: number } | null {
  const hx = ball.x - f.x, hz = ball.z - f.z, d = Math.max(0.5, Math.hypot(hx, hz));
  mem.t.push(t); mem.tan.push((ball.y - OAC_EYE) / d); mem.bearing.push(Math.atan2(hx, hz));
  while (mem.t.length > 2 && mem.t[0] < t - 1) { mem.t.shift(); mem.tan.shift(); mem.bearing.shift(); }
  const at = (key: 'tan' | 'bearing', when: number): number | null => {
    if (when < mem.t[0]) return null;
    for (let i = mem.t.length - 1; i > 0; i--) if (mem.t[i - 1] <= when) {
      const k = (when - mem.t[i - 1]) / Math.max(1e-9, mem.t[i] - mem.t[i - 1]);
      return mem[key][i - 1] + (mem[key][i] - mem[key][i - 1]) * k;
    }
    return mem[key][0];
  };
  const late = t - OAC_DEPTH_DELAY;
  const a0 = at('tan', late - 2 * OAC_WIN), a1 = at('tan', late - OAC_WIN), a2 = at('tan', late);
  const b0 = at('bearing', t - OAC_WIN), b1 = mem.bearing[mem.bearing.length - 1];
  if (b0 === null) return null;
  // Until the delayed depth signal exists the fielder only moves sideways (the lateral decision comes first).
  const tanAccel = a0 === null || a1 === null || a2 === null ? 0 : (a2 - 2 * a1 + a0) / (OAC_WIN * OAC_WIN);
  let db = b1 - b0; if (db > Math.PI) db -= 2 * Math.PI; if (db < -Math.PI) db += 2 * Math.PI;
  const bearingRate = db / OAC_WIN;
  const ux = hx / d, uz = hz / d;                   // toward the ball
  const depth = -OAC_DEPTH_GAIN * tanAccel;          // + toward the ball
  const lateral = -OAC_LATERAL_GAIN * bearingRate * d; // cancel the bearing drift (fielder moves with the ball)
  let vx = ux * depth + uz * -lateral, vz = uz * depth - ux * -lateral;
  const s = Math.hypot(vx, vz), max = f.params.maxSpeed;
  if (s > max) { vx *= max / s; vz *= max / s; }
  return { vx, vz };
}
