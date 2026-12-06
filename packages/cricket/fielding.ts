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
  | 'ready' | 'anticipate' | 'chase' | 'intercept' | 'catch' | 'dive' | 'slide' | 'collect' | 'prepare-throw'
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
  lastAction: '' | 'caught' | 'dropped' | 'collected' | 'misfield' | 'threw' | 'dived';
}

export const FIELDER_PARAMS: FielderParams = {
  // accel 5.5: a club fielder covers 10 m from standing in ~1.9 s (10 m sprint tests); 4.5 left them late, diving.
  maxSpeed: 7.2, accel: 5.5, decel: 7, turnRate: 7, reaction: 0.22,
  reach: 0.85, diveReach: 1.6, catchSkill: 0.86, groundSkill: 0.93, throwSpeed: 27, throwAccuracy: 0.85,
};
export const KEEPER_PARAMS: FielderParams = {
  maxSpeed: 6.0, accel: 5.5, decel: 8, turnRate: 9, reaction: 0.12,
  reach: 0.95, diveReach: 1.5, catchSkill: 0.93, groundSkill: 0.95, throwSpeed: 22, throwAccuracy: 0.9,
};

export interface PredictedSample { t: number; x: number; y: number; z: number; bounces: number; grounded: boolean; speed: number }

/** Fielders stay this far inside the rope. */
const ROPE_MARGIN = 0.6;
const CATCH_MAX_HEIGHT = 2.45;
const PREDICT_DT = 1 / 30;
const PREDICT_SECONDS = 5;

/** `bowlerSide`: world x sign of the bowler's run-in (bowling.ts bowlerSideX); the bowler's home is on that side. */
/** Slip cordon depth relative to the keeper (m): the slips stand level with a keeper who stands back, a little wider. */
const CORDON: Partial<Record<string, number>> = { 'first-slip': 0.4, 'second-slip': 0.9, 'leg-slip': 0.4, gully: 2.5 };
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
    throwSpeed: base.throwSpeed + 2 * k * kk, throwAccuracy: Math.min(0.95, base.throwAccuracy + 0.04 * k * kk),
  };
}
/** The bowler fields from his follow-through: off balance, later to react, a hot return catch is a hard chance. */
const bowlerHands = (p: FielderParams, role: string): FielderParams => role === 'bowler' ? { ...p, catchSkill: p.catchSkill - 0.18, reaction: p.reaction + 0.06 } : p;
export function makeField(preset: FieldPreset, hand: 'left' | 'right', keeperDistance: number, bowlerSide: 1 | -1 = 1, standard: FieldingStandard = 'good'): Fielder[] {
  return presetPositions(preset, hand).map((p, id) => {
    let { x, z } = p;
    // Playability V4: the slips were at fixed 5.5-6.5 m from the stumps, in FRONT of a keeper standing back for pace.
    const cordon = CORDON[p.name];
    if (cordon !== undefined) {
      const dx = x, dz = z - WICKET_Z, r = Math.hypot(dx, dz), want = Math.max(r, keeperDistance + cordon);
      if (r > 1e-6) { x = dx * want / r; z = WICKET_Z + dz * want / r; }
    }
    if (p.name === 'wicketkeeper') { x = hand === 'left' ? 0.35 : -0.35; z = WICKET_Z + keeperDistance; }
    if (p.name === 'bowler') { x = 0.6 * bowlerSide; z = -8; }
    const role = p.name === 'wicketkeeper' ? 'keeper' : p.name === 'bowler' ? 'bowler' : 'fielder';
    const f: Fielder = {
      id, position: p.name, role, x, z, vx: 0, vz: 0, facing: Math.atan2(-x, -z),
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
      if (beyondRope(s.x, s.z, p.reach - ROPE_MARGIN)) break;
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

/** Steering: move a fielder toward its target with acceleration, deceleration, turn-rate limits and separation. */
export function moveFielder(f: Fielder, all: readonly Fielder[], dt: number, speedCap?: number): void {
  const p = f.params;
  if (f.state === 'recover' || f.state === 'prepare-throw' || f.state === 'throw' || f.state === 'catch' || f.state === 'collect') {
    // Planted: bleed off speed.
    const s = Math.hypot(f.vx, f.vz), ns = Math.max(0, s - p.decel * dt);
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
      const ox = f.x - o.x, oz = f.z - o.z, od = Math.hypot(ox, oz);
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

export interface ThrowSolution { velocity: Point; flightTime: number; release: Point }

/**
 * Ballistic throw from a release point to a target point at the thrower's speed. Chooses the flatter of the two
 * drag-free solutions, then corrects the range once using the authoritative ball model (drag).
 */
export function solveThrow(release: Point, target: Point, maxSpeed: number, scratch: Ball): ThrowSolution {
  const g = 9.81;
  const dx = target.x - release.x, dz = target.z - release.z, d = Math.max(0.5, Math.hypot(dx, dz));
  const dy = target.y - release.y;
  // Throw only as hard as needed for a flat-ish trajectory: a short underarm flick for close targets.
  const speed = Math.min(maxSpeed, Math.max(8, 6 + d * 0.9));
  const solve = (s: number) => {
    const s2 = s * s, disc = s2 * s2 - g * (g * d * d + 2 * dy * s2);
    if (disc < 0) return Math.PI / 4;
    return Math.atan((s2 - Math.sqrt(disc)) / (g * d));
  };
  let s = speed, angle = solve(s);
  // One drag correction: measure the achieved range at the target height and scale the speed.
  for (let iter = 0; iter < 2; iter++) {
    const v = { x: dx / d * Math.cos(angle) * s, y: Math.sin(angle) * s, z: dz / d * Math.cos(angle) * s };
    copyBall(scratch, ballAt(release, v));
    let t = 0, prev = { ...scratch.position };
    let reached = 0;
    while (t < 4) {
      advanceBall(scratch, STEP, true); t += STEP;
      const h = Math.hypot(scratch.position.x - release.x, scratch.position.z - release.z);
      if (h >= d) { reached = d; break; }
      if (scratch.position.y <= BALL_RADIUS + 1e-6 && scratch.bounces > 0) { reached = h; break; }
      prev = { ...scratch.position };
    }
    void prev;
    if (reached >= d || reached === 0) break;
    s = Math.min(maxSpeed * 1.05, s * Math.sqrt(d / Math.max(0.5, reached)));
    angle = solve(s);
  }
  const v = { x: dx / d * Math.cos(angle) * s, y: Math.sin(angle) * s, z: dz / d * Math.cos(angle) * s };
  const flightTime = d / Math.max(1, Math.hypot(v.x, v.z));
  return { velocity: v, flightTime, release };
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
