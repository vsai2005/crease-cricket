/**
 * Bowling (Physics V2): delivery profiles, a release solver and a lightweight bowling AI.
 *
 * A delivery is defined by RELEASE parameters (position, speed, direction, seam angle, spin, wear). The release
 * direction is solved by shooting through the same ball simulation the game uses, so the ball's path is a consequence
 * of physics (drag, swing, Magnus, bounce friction) and never an animation path. Spin turns because the spinning ball
 * grips the pitch at the bounce (friction impulse in physics.ts); there is no arbitrary direction change.
 *
 * Coordinates: see physics.ts. "Line" values are world x of the pitching point; +x is the right-hander's off side.
 */
import { BALL_RADIUS, BOWLER_CREASE_Z, RELEASE_TIME, STEP, STRIKER_CREASE_Z, WICKET_Z, type Difficulty } from './config';
import { advanceBall, ballAt, copyBall, resetBall, type Ball, type Point } from './physics';
import type { SurfaceProfile } from './surfaces';

export type BowlerStyle = 'pace' | 'finger-spin' | 'wrist-spin';
export type PaceBand = 'slow' | 'medium' | 'fast-medium' | 'fast';
export type LengthKind = 'yorker' | 'full' | 'good' | 'short' | 'bouncer' | 'full-toss';
export type Variation =
  | 'outswinger' | 'inswinger' | 'reverse-swing' | 'seam-up' | 'off-cutter' | 'leg-cutter' | 'slower-ball'
  | 'off-break' | 'leg-break' | 'googly' | 'top-spinner' | 'back-spinner' | 'arm-ball';

export const PACE_BANDS: Record<PaceBand, readonly [number, number]> = {
  slow: [17, 22], // 61-79 km/h: contact practice
  medium: [27, 31], // 97-112 km/h
  'fast-medium': [32, 36], // 115-130 km/h
  fast: [37, 41], // 133-148 km/h
};

/** Spinners' release speeds (m/s): finger spin ~ 80-95 km/h, wrist spin ~ 75-88 km/h. */
export const SPIN_SPEEDS: Record<'finger-spin' | 'wrist-spin', readonly [number, number]> = {
  'finger-spin': [22, 26],
  'wrist-spin': [20.5, 24.5],
};

/** Distance of the pitching point in front of the striker's stumps (m) for each length (pace / spin). */
export const LENGTHS: Record<Exclude<LengthKind, 'full-toss'>, { pace: readonly [number, number]; spin: readonly [number, number] }> = {
  yorker: { pace: [0.3, 1.4], spin: [0.8, 1.6] },
  full: { pace: [2.2, 4.2], spin: [1.8, 3.0] },
  good: { pace: [5.0, 7.0], spin: [3.0, 4.6] },
  short: { pace: [7.8, 9.5], spin: [5.0, 6.5] },
  bouncer: { pace: [10.0, 12.5], spin: [6.5, 7.5] },
};

export interface BowlerProfile {
  name: string;
  style: BowlerStyle;
  pace: PaceBand;
  /** 'right' = right-arm bowler. */
  arm: 'right' | 'left';
  /** 'over' or 'around' the wicket. */
  side: 'over' | 'around';
  /** Line / length execution spread (1 sigma, metres) before difficulty scaling. */
  lineError: number;
  lengthError: number;
  /** Seam / spin skill 0..1 (how much movement the bowler produces). */
  skill: number;
  variations: readonly Variation[];
  /** Front-foot no-ball tendency per delivery (0..1). */
  overstep: number;
}

export const BOWLERS: Record<string, BowlerProfile> = {
  practice: { name: 'Bowling machine', style: 'pace', pace: 'slow', arm: 'right', side: 'over', lineError: 0.05, lengthError: 0.3, skill: 0.3, variations: ['seam-up', 'outswinger', 'inswinger'], overstep: 0 },
  swing: { name: 'R. Okafor', style: 'pace', pace: 'fast-medium', arm: 'right', side: 'over', lineError: 0.09, lengthError: 0.55, skill: 0.8, variations: ['outswinger', 'inswinger', 'seam-up', 'off-cutter', 'leg-cutter', 'slower-ball'], overstep: 0.015 },
  express: { name: 'D. Varga', style: 'pace', pace: 'fast', arm: 'right', side: 'over', lineError: 0.12, lengthError: 0.7, skill: 0.7, variations: ['seam-up', 'outswinger', 'reverse-swing', 'slower-ball', 'off-cutter'], overstep: 0.02 },
  offspin: { name: 'T. Mehra', style: 'finger-spin', pace: 'slow', arm: 'right', side: 'over', lineError: 0.07, lengthError: 0.35, skill: 0.75, variations: ['off-break', 'arm-ball', 'top-spinner', 'back-spinner'], overstep: 0.005 },
  legspin: { name: 'J. Castell', style: 'wrist-spin', pace: 'slow', arm: 'right', side: 'over', lineError: 0.11, lengthError: 0.5, skill: 0.8, variations: ['leg-break', 'googly', 'top-spinner', 'back-spinner'], overstep: 0.005 },
};

export interface DeliveryPlan {
  bowler: BowlerProfile;
  variation: Variation;
  length: LengthKind;
  /** Intended pitching point (x, distance in front of the striker's stumps) or, for a full toss, x and height at the
   * striker's popping crease. */
  targetX: number;
  targetDistance: number;
  targetHeight: number;
  speed: number;
  seamAngle: number;
  wear: number;
  spin: Point;
  seamKick: number;
  release: Point;
  /** Front foot landing z (no-ball if the whole foot is beyond the popping crease, i.e. heel z > BOWLER_CREASE_Z). */
  frontFootZ: number;
}

export interface SolvedDelivery extends DeliveryPlan {
  velocity: Point;
  /** Predicted pitching point (null for a full toss). */
  pitch: Point | null;
  /** Predicted ball times (s from the start of the run-up) at the batting contact zone. */
  contactTime: number;
  lastContactTime: number;
  /** Predicted height and x when the ball passes the striker's popping crease (unstruck). */
  creaseHeight: number;
  creaseX: number;
  /** Did it bounce before the striker's popping crease. */
  bouncedBeforeCrease: boolean;
}

const BAT_CONTACT_Z = 8.4;
const LAST_CONTACT_Z = 9.65;

/** Release point of the bowling hand for a profile (front foot at the crease; hand slightly ahead of it). */
export function releasePoint(b: BowlerProfile): Point {
  const armX = b.arm === 'right' ? 1 : -1; // right-armer's hand is on the +x side of his body when over the wicket
  const sideX = b.side === 'over' ? -0.45 * armX : 0.75 * armX;
  const height = b.style === 'pace' ? 2.1 : 1.95;
  return { x: sideX + 0.25 * armX, y: height, z: BOWLER_CREASE_Z + 0.35 };
}

/** Seam angle, wear and spin vector for a variation. Signs are for the RIGHT-handed batter frame (+x = off side). */
function movement(v: Variation, b: BowlerProfile, speed: number, random: () => number, wear: number): { seamAngle: number; spin: Point; seamKick: number; speedScale: number } {
  const skill = b.skill;
  const jitter = () => (random() - 0.5) * 2;
  const deg = (d: number) => d * Math.PI / 180;
  // Backspin about the lateral axis keeps the seam upright for pace bowlers (~10-12 rev/s).
  const backspin = -(55 + 20 * random());
  switch (v) {
    case 'outswinger': return { seamAngle: deg(14 + 8 * skill + 3 * jitter()), spin: { x: backspin, y: 0, z: 0 }, seamKick: 0.4 * jitter(), speedScale: 1 };
    case 'inswinger': return { seamAngle: -deg(14 + 8 * skill + 3 * jitter()), spin: { x: backspin, y: 0, z: 0 }, seamKick: 0.4 * jitter(), speedScale: 1 };
    case 'reverse-swing': return { seamAngle: deg(18 + 6 * skill) * (random() < 0.5 ? 1 : -1), spin: { x: backspin, y: 0, z: 0 }, seamKick: 0.3 * jitter(), speedScale: 1 };
    case 'seam-up': return { seamAngle: deg(3 * jitter()), spin: { x: backspin, y: 0, z: 0 }, seamKick: (random() < 0.5 ? -1 : 1) * (0.5 + 0.5 * random()) * (0.6 + 0.6 * skill), speedScale: 1 };
    // Cutters: the fingers drag down the side of the ball -> side spin about the travel axis; slower than stock.
    case 'off-cutter': return { seamAngle: deg(2 * jitter()), spin: { x: -20, y: 0, z: 60 + 25 * skill }, seamKick: 0.3 * jitter(), speedScale: 0.86 };
    case 'leg-cutter': return { seamAngle: deg(2 * jitter()), spin: { x: -20, y: 0, z: -(60 + 25 * skill) }, seamKick: 0.3 * jitter(), speedScale: 0.86 };
    case 'slower-ball': return { seamAngle: deg(4 * jitter()), spin: { x: 30, y: 0, z: 0 }, seamKick: 0.2 * jitter(), speedScale: 0.76 };
    // Finger spin (off-break): w mostly along +z (travel) with a top-spin and drift (+y) component; ~22-28 rev/s.
    case 'off-break': return { seamAngle: 0, spin: { x: 45, y: 35, z: 130 + 35 * skill }, seamKick: 0, speedScale: 1 };
    case 'arm-ball': return { seamAngle: deg(8 + 4 * random()), spin: { x: -60, y: 0, z: 10 }, seamKick: 0.2 * jitter(), speedScale: 1.06 };
    // Wrist spin (leg-break): opposite side spin; more revolutions and more dip.
    case 'leg-break': return { seamAngle: 0, spin: { x: 55, y: -35, z: -(140 + 40 * skill) }, seamKick: 0, speedScale: 1 };
    case 'googly': return { seamAngle: 0, spin: { x: 60, y: 30, z: 120 + 30 * skill }, seamKick: 0, speedScale: 0.98 };
    case 'top-spinner': return { seamAngle: 0, spin: { x: 150 + 30 * skill, y: 0, z: 20 * jitter() }, seamKick: 0, speedScale: 0.98 };
    case 'back-spinner': return { seamAngle: 0, spin: { x: -(110 + 20 * skill), y: 0, z: 10 * jitter() }, seamKick: 0, speedScale: 1.04 };
  }
  void speed; void wear;
}

/** Turn a plan's target into release velocity by shooting through the real ball model. */
export function solveDelivery(plan: DeliveryPlan, pitch: SurfaceProfile, outfield: SurfaceProfile, roughSeed = 0x2545f491): SolvedDelivery {
  const sim = ballAt(plan.release, { x: 0, y: 0, z: plan.speed });
  const fullToss = plan.length === 'full-toss';
  const targetZ = fullToss ? STRIKER_CREASE_Z : WICKET_Z - plan.targetDistance;
  const prepare = (yaw: number, pitchAngle: number) => {
    const ch = Math.cos(pitchAngle);
    resetBall(sim, plan.release, { x: plan.speed * ch * Math.sin(yaw), y: plan.speed * Math.sin(pitchAngle), z: plan.speed * ch * Math.cos(yaw) }, 0, 0, plan.spin);
    sim.seamAngle = plan.seamAngle; sim.wear = plan.wear; sim.seamKick = plan.seamKick; sim.pitch = pitch; sim.outfield = outfield; sim.roughSeed = roughSeed;
    sim.orientation.x = 0; sim.orientation.y = 0; sim.orientation.z = 0; sim.orientation.w = 1;
  };
  // Error function: (x, z) of the first bounce, or (x, height) at the crease for a full toss.
  const shoot = (yaw: number, pitchAngle: number): [number, number] => {
    prepare(yaw, pitchAngle);
    for (let i = 0; i < 600; i++) {
      const prev = sim.position.z, prevY = sim.position.y, prevX = sim.position.x;
      const b = advanceBall(sim, STEP, true);
      if (fullToss) {
        if (sim.position.z >= targetZ) {
          const k = (targetZ - prev) / Math.max(1e-6, sim.position.z - prev);
          return [prevX + (sim.position.x - prevX) * k - plan.targetX, prevY + (sim.position.y - prevY) * k - plan.targetHeight];
        }
        if (sim.bounces > 0) return [sim.position.x - plan.targetX, -1 - (targetZ - sim.position.z) * 0.2];
      } else if (b) {
        return [b.x - plan.targetX, b.z - targetZ];
      }
    }
    return [sim.position.x - plan.targetX, 5];
  };
  const dz = targetZ - plan.release.z;
  let yaw = Math.atan2(plan.targetX - plan.release.x, dz);
  // Initial pitch from a drag-free estimate.
  const t = dz / plan.speed;
  let pitchAngle = fullToss
    ? Math.atan2((plan.targetHeight - plan.release.y) + 0.5 * 9.81 * t * t, dz)
    : Math.atan2((BALL_RADIUS - plan.release.y) + 0.5 * 9.81 * t * t, dz);
  for (let iter = 0; iter < 6; iter++) {
    const [ex, ez] = shoot(yaw, pitchAngle);
    if (Math.abs(ex) < 0.003 && Math.abs(ez) < 0.005) break;
    const h = 1e-4;
    const [ax, az] = shoot(yaw + h, pitchAngle);
    const [bx, bz] = shoot(yaw, pitchAngle + h);
    const j11 = (ax - ex) / h, j21 = (az - ez) / h, j12 = (bx - ex) / h, j22 = (bz - ez) / h;
    const det = j11 * j22 - j12 * j21;
    if (Math.abs(det) < 1e-12) break;
    const dyaw = (j22 * ex - j12 * ez) / det, dpitch = (-j21 * ex + j11 * ez) / det;
    yaw -= Math.max(-0.1, Math.min(0.1, dyaw));
    pitchAngle -= Math.max(-0.1, Math.min(0.1, dpitch));
  }
  prepare(yaw, pitchAngle);
  const velocity = { ...sim.velocity };
  // Predict timing cues and crease crossing with an identical copy.
  const probe = copyBall(ballAt(plan.release, velocity), sim);
  let time = RELEASE_TIME, contactTime = RELEASE_TIME, lastContactTime = RELEASE_TIME;
  let creaseHeight = plan.release.y, creaseX = plan.release.x, pitchPoint: Point | null = null, bouncedBeforeCrease = false;
  for (let i = 0; i < 700 && probe.position.z < WICKET_Z + 0.5 && !probe.stopped; i++) {
    const from = { ...probe.position };
    const b = advanceBall(probe, STEP, true);
    if (b && !pitchPoint) pitchPoint = { ...b };
    const to = probe.position;
    if (to.z > from.z) {
      const cross = (z: number) => from.z < z && to.z >= z ? (z - from.z) / (to.z - from.z) : -1;
      const kc = cross(BAT_CONTACT_Z); if (kc >= 0) contactTime = time + STEP * kc;
      const kl = cross(LAST_CONTACT_Z); if (kl >= 0) lastContactTime = time + STEP * kl;
      const kp = cross(STRIKER_CREASE_Z);
      if (kp >= 0) { creaseHeight = from.y + (to.y - from.y) * kp; creaseX = from.x + (to.x - from.x) * kp; bouncedBeforeCrease = probe.bounces > 0; }
    }
    time += STEP;
  }
  if (lastContactTime <= contactTime) lastContactTime = contactTime + 0.05;
  return { ...plan, velocity, pitch: fullToss ? null : pitchPoint, contactTime, lastContactTime, creaseHeight, creaseX, bouncedBeforeCrease };
}

// ------------------------------------------------------------------------------------------------------------------
// Bowling AI
// ------------------------------------------------------------------------------------------------------------------

export interface BallMemory { variation: Variation; length: LengthKind; side: 'off' | 'leg' | 'straight' | 'none'; runs: number; wicket: boolean }

export interface BowlingContext {
  hand: 'left' | 'right';
  difficulty: Difficulty;
  bowler: BowlerProfile;
  history: readonly BallMemory[];
  score: number;
  wickets: number;
  ballsRemaining: number;
  target: number | null;
  /** Ball wear 0..1 (grows through the innings). */
  wear: number;
  pitchKind: string;
}

const DIFFICULTY_ERROR: Record<Difficulty, number> = { practice: 0.6, club: 1, pro: 0.75 };

/**
 * Choose the next delivery from the match state only (never the batter's future movement). Lightweight scoring:
 * every variation/length gets a weight from the plan (attack/defend), the batter's scoring zones, recency (avoid
 * repeats) and the bowler's repertoire; a seeded draw picks one; execution error is applied to line and length.
 */
export function chooseDelivery(ctx: BowlingContext, random: () => number): DeliveryPlan {
  const b = ctx.bowler;
  const h = ctx.hand === 'left' ? -1 : 1; // multiply "off side" x by h
  const recent = ctx.history.slice(-6);
  const offRuns = recent.filter(m => m.side === 'off').reduce((s, m) => s + m.runs, 0);
  const legRuns = recent.filter(m => m.side === 'leg').reduce((s, m) => s + m.runs, 0);
  const shortRuns = recent.filter(m => m.length === 'short' || m.length === 'bouncer').reduce((s, m) => s + m.runs, 0);
  const fullRuns = recent.filter(m => m.length === 'full' || m.length === 'full-toss' || m.length === 'yorker').reduce((s, m) => s + m.runs, 0);
  const needRate = ctx.target !== null && ctx.ballsRemaining > 0 ? (ctx.target - ctx.score) / ctx.ballsRemaining : 0;
  const death = ctx.target !== null && ctx.ballsRemaining <= 3 && needRate >= 1;

  // Variation.
  const last = recent.at(-1)?.variation, prev = recent.at(-2)?.variation;
  const vWeights = b.variations.map(v => {
    let w = v === b.variations[0] ? 3 : 1.4;
    if (v === last) w *= 0.45;
    if (v === last && v === prev) w *= 0.3;
    if (death && (v === 'slower-ball' || v === 'off-cutter' || v === 'leg-cutter')) w *= 1.8;
    if (ctx.difficulty === 'practice' && v !== b.variations[0]) w *= 0.5;
    if (v === 'reverse-swing' && ctx.wear < 0.4) w *= 0.1;
    return w;
  });
  const variation = pick(b.variations, vWeights, random);

  // Length.
  const lengths: LengthKind[] = ['yorker', 'full', 'good', 'short', 'bouncer'];
  const spin = b.style !== 'pace';
  const lWeights = lengths.map(l => {
    let w = l === 'good' ? 5 : l === 'full' ? 2.5 : l === 'short' ? 1.4 : l === 'yorker' ? 0.8 : 0.6;
    if (spin && (l === 'bouncer' || l === 'yorker')) w *= 0.15;
    if (death && l === 'yorker') w *= 4;
    if (shortRuns > fullRuns + 2 && (l === 'short' || l === 'bouncer')) w *= 0.35;
    if (fullRuns > shortRuns + 2 && (l === 'full' || l === 'yorker')) w *= 0.4;
    if (ctx.difficulty === 'practice' && (l === 'bouncer' || l === 'yorker')) w *= 0.2;
    return w;
  });
  let length = pick(lengths, lWeights, random);
  // Line: off-stump channel by default; move away from the batter's scoring side.
  let line = 0.12 + (random() - 0.5) * 0.12;
  if (legRuns > offRuns + 2) line += 0.16;
  if (offRuns > legRuns + 2) line -= 0.1;
  if (variation === 'off-break' || variation === 'googly') line += 0.18; // pitch outside off, turn in
  if (variation === 'leg-break') line -= 0.12; // pitch on leg/middle, turn away
  if (variation === 'inswinger') line += 0.2;
  if (variation === 'outswinger') line -= 0.05;

  // Speed.
  const [lo, hi] = b.style === 'pace' ? PACE_BANDS[b.pace] : SPIN_SPEEDS[b.style];
  const mv = movement(variation, b, 0, random, ctx.wear);
  const speed = (lo + (hi - lo) * random()) * mv.speedScale;

  // Execution error (difficulty-scaled). A big length miss can turn a yorker into a full toss naturally.
  const err = DIFFICULTY_ERROR[ctx.difficulty];
  const gauss = () => { const u = Math.max(1e-9, random()), w = random(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * w); };
  const lineX = (line + gauss() * b.lineError * err) * h;
  const lr = LENGTHS[length as Exclude<LengthKind, 'full-toss'>][spin ? 'spin' : 'pace'];
  let distance = lr[0] + (lr[1] - lr[0]) * random() + gauss() * b.lengthError * err;
  let targetHeight = 0;
  if (distance < 0.2) { length = 'full-toss'; targetHeight = 0.45 + random() * 0.4 + Math.max(0, -distance) * 0.3; distance = 0; }
  distance = Math.min(distance, 13);

  // Mirror movement for a left-handed batter (signs are defined in the right-hander's frame).
  const seamAngle = mv.seamAngle * h;
  const spinVec = { x: mv.spin.x, y: mv.spin.y * h, z: mv.spin.z * h };
  const release = releasePoint(b);
  const frontFootZ = BOWLER_CREASE_Z + 0.1 - 0.25 * random() + (random() < b.overstep ? 0.32 : 0);
  return {
    bowler: b, variation, length, targetX: lineX, targetDistance: distance, targetHeight, speed, seamAngle,
    wear: ctx.wear, spin: spinVec, seamKick: mv.seamKick, release, frontFootZ,
  };
}

function pick<T>(items: readonly T[], weights: number[], random: () => number): T {
  const total = weights.reduce((s, w) => s + w, 0);
  let r = random() * total;
  for (let i = 0; i < items.length; i++) { r -= weights[i]; if (r <= 0) return items[i]; }
  return items[items.length - 1];
}

/** Classify a struck ball's direction for the bowler's memory. */
export function shotSide(velocity: Point | null, hand: 'left' | 'right'): BallMemory['side'] {
  if (!velocity || Math.hypot(velocity.x, velocity.z) < 2) return 'none';
  const ang = Math.atan2(velocity.x * (hand === 'left' ? -1 : 1), -velocity.z) * 180 / Math.PI;
  if (Math.abs(ang) < 20) return 'straight';
  return ang > 0 ? 'off' : 'leg';
}

/** Default bowler for a difficulty and over number (seeded). */
export function bowlerFor(difficulty: Difficulty, choice?: string): BowlerProfile {
  if (choice && BOWLERS[choice]) return BOWLERS[choice];
  if (difficulty === 'practice') return BOWLERS.practice;
  if (difficulty === 'pro') return BOWLERS.express;
  return BOWLERS.swing;
}
