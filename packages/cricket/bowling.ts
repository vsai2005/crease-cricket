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
import { advanceBall, ballAt, copyBall, resetBall, seededRandom, swingDraw, SWING_CS_DEFAULT, type Ball, type Point } from './physics';
import type { SurfaceProfile } from './surfaces';
import actionFrames from '../../tools/cricket/bowling_timing.json';

export type BowlerStyle = 'pace' | 'finger-spin' | 'wrist-spin';
export type PaceBand = 'crawl' | 'gentle' | 'slow' | 'medium' | 'fast-medium' | 'fast';
export type LengthKind = 'yorker' | 'full' | 'good' | 'short' | 'bouncer' | 'full-toss';
export type Variation =
  | 'outswinger' | 'inswinger' | 'reverse-swing' | 'seam-up' | 'off-cutter' | 'leg-cutter' | 'slower-ball'
  | 'off-break' | 'leg-break' | 'googly' | 'top-spinner' | 'back-spinner' | 'arm-ball';

export const PACE_BANDS: Record<PaceBand, readonly [number, number]> = {
  // Camera play, Easy (readablePace steps the bowling machine down to it): ~10 camera poses/s on a laptop see the
  // ball only once or twice through the hitting zone at 21 m/s; at 13-17 m/s it is in reach for longer.
  crawl: [12, 15], // 43-54 km/h: camera Beginner's first balls (Playability V4: 10-13; Mirror plan: a little faster)
  gentle: [15, 19], // 54-68 km/h (was 13-17; Mirror plan: a little faster)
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
  // Pace short balls reach the batter at chest height and bouncers at head height (measured before: short 0.85 m,
  // bouncer 1.31 m at the stumps, i.e. a bouncer was only chest high).
  short: { pace: [8.5, 10.5], spin: [5.0, 6.5] },
  bouncer: { pace: [11.0, 13.5], spin: [6.5, 7.5] },
};

export interface BowlerProfile {
  name: string;
  style: BowlerStyle;
  pace: PaceBand;
  /** Release speeds (m/s) of a spinner held below their own pace (atPace). */
  speed?: readonly [number, number];
  /** Share of a spinner's normal revolutions (steady). */
  revs?: number;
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
  /** Release height (m). Pace bowlers release at roughly 1.1-1.2 x stature (a 1.85-1.95 m fast bowler ~2.1-2.25 m);
   * spinners lower. Default 2.1 pace / 1.95 spin. */
  releaseHeight?: number;
  /** A bowling machine: one fixed release point (no crease use, no release spread). */
  machine?: boolean;
}

export const BOWLERS: Record<string, BowlerProfile> = {
  practice: { name: 'Bowling machine', style: 'pace', pace: 'slow', arm: 'right', side: 'over', lineError: 0.05, lengthError: 0.3, skill: 0.3, variations: ['seam-up', 'outswinger', 'inswinger'], overstep: 0, machine: true },
  swing: { name: 'R. Okafor', style: 'pace', pace: 'fast-medium', arm: 'right', side: 'over', lineError: 0.09, lengthError: 0.55, skill: 0.8, variations: ['outswinger', 'inswinger', 'seam-up', 'off-cutter', 'leg-cutter', 'slower-ball'], overstep: 0.015, releaseHeight: 2.08 },
  express: { name: 'D. Varga', style: 'pace', pace: 'fast', arm: 'right', side: 'over', lineError: 0.12, lengthError: 0.7, skill: 0.7, variations: ['seam-up', 'outswinger', 'reverse-swing', 'slower-ball', 'off-cutter'], overstep: 0.02, releaseHeight: 2.22 },
  medium: { name: 'A. Lindholm', style: 'pace', pace: 'medium', arm: 'right', side: 'over', lineError: 0.07, lengthError: 0.45, skill: 0.75, variations: ['inswinger', 'seam-up', 'off-cutter', 'leg-cutter', 'slower-ball'], overstep: 0.01, releaseHeight: 2.13 },
  offspin: { name: 'T. Mehra', style: 'finger-spin', pace: 'slow', arm: 'right', side: 'over', lineError: 0.07, lengthError: 0.35, skill: 0.75, variations: ['off-break', 'arm-ball', 'top-spinner', 'back-spinner'], overstep: 0.005, releaseHeight: 1.95 },
  legspin: { name: 'J. Castell', style: 'wrist-spin', pace: 'slow', arm: 'right', side: 'over', lineError: 0.11, lengthError: 0.5, skill: 0.8, variations: ['leg-break', 'googly', 'top-spinner', 'back-spinner'], overstep: 0.005, releaseHeight: 1.88 },
};

/** A bowler held to a pace band. A spinner already slower than the band keeps their own speeds. */
export function atPace(b: BowlerProfile, band: PaceBand): BowlerProfile {
  if (b.style === 'pace') return { ...b, pace: band };
  return { ...b, pace: band, speed: PACE_BANDS[band][1] < SPIN_SPEEDS[b.style][1] ? PACE_BANDS[band] : undefined };
}

/**
 * A bowler of the attack at each difficulty. Practice: the bowling machine's pace, straighter, with little movement and no
 * no-balls. Club: nobody faster than fast-medium. Pro: as they are.
 */
export function atDifficulty(b: BowlerProfile, difficulty: Difficulty): BowlerProfile {
  if (difficulty === 'practice') return { ...atPace(b, 'slow'), lineError: Math.min(b.lineError, 0.06), lengthError: Math.min(b.lengthError, 0.35), skill: 0.3, overstep: 0 };
  return difficulty === 'club' && b.pace === 'fast' ? atPace(b, 'fast-medium') : b;
}

/**
 * A bowler of the attack held to a slow band (Practice, camera play): no cutters, googlies or slower balls, and half the
 * spin. At 45 km/h a cutter moved up to 1.4 m off the pitch, and one ball in ten was out of reach.
 */
export function steady(b: BowlerProfile): BowlerProfile {
  return { ...b, revs: 0.5, variations: b.variations.filter(v => ['outswinger', 'inswinger', 'seam-up', 'off-break', 'leg-break', 'arm-ball', 'top-spinner'].includes(v)) };
}

/** The most overs one bowler may bowl: a fifth of the innings. */
export const bowlerLimit = (overs: number) => Math.ceil(overs / 5);

/**
 * Who bowls each over (ids in BOWLERS). Pace opens and closes; spin and medium pace share the middle. Nobody bowls more
 * than a fifth of the overs, or two in a row. The seed picks the order, so matches differ.
 */
export function bowlingAttack(overs: number, seed: number): string[] {
  const random = seededRandom((seed ^ 0x2c1b3c6d) | 0), flip = () => random() < 0.5;
  const [a, b] = flip() ? ['swing', 'express'] : ['express', 'swing'];
  const [c, d] = flip() ? ['offspin', 'legspin'] : ['legspin', 'offspin'], m = 'medium';
  if (overs <= 1) return [a]; // the one-over targets (matchLength.ts) are set for pace; spin concedes about half as much
  if (overs === 10) {
    const orders = [[a, b, m, c, d, c, d, m, b, a], [a, b, c, m, d, c, m, d, a, b], [a, b, a, c, m, d, c, d, m, b]];
    return orders[Math.floor(random() * orders.length)];
  }
  return Array.from({ length: overs }, (_, over) => [a, c, m, d, b][over % 5]);
}

// ------------------------------------------------------------------------------------------------------------------
// Bowler timeline (Stage 5.1). Separate, physical controls for each part of a delivery: the run-up, the delivery
// action and the walk back are animation/timing only; the ball's release speed and flight come from the physics plan.
// ------------------------------------------------------------------------------------------------------------------

/** Delivery stride + action (gather to release), seconds. Matches the bowling clip's release marker. */
export const ACTION_TIME = RELEASE_TIME;
export const BOWL_CLIP_RELEASE = actionFrames.release / actionFrames.fps;
export function bowlingPlantTime(style: BowlerStyle) {
  return (style === 'pace' ? actionFrames.fastFfc : actionFrames.spinFfc) / actionFrames.fps;
}
/** Run-up position profile x(u) = D * u^RUNUP_EASE: progressive acceleration, top speed RUNUP_EASE * D / T at the end. */
export const RUNUP_EASE = 1.6;

export interface RunUpProfile {
  /** Approach distance before the delivery stride (m). */
  distance: number;
  /** Speed reached at the end of the approach (m/s). */
  topSpeed: number;
  /** Jog speed walking back to the mark between deliveries (m/s). */
  walkSpeed: number;
}

/** Pace bowlers take a longer, faster approach than spinners (preliminary gameplay values; validate in human tests). */
export const RUN_UPS: Record<BowlerStyle | 'machine', RunUpProfile> = {
  pace: { distance: 11, topSpeed: 6.2, walkSpeed: 5 },
  machine: { distance: 7, topSpeed: 4.6, walkSpeed: 4.5 },
  'finger-spin': { distance: 4.5, topSpeed: 3.6, walkSpeed: 4 },
  'wrist-spin': { distance: 5.5, topSpeed: 3.9, walkSpeed: 4 },
};

export interface BowlingTimeline {
  /** Run-up duration (s), then the action (s); release happens at `release` (s from the start of the delivery). */
  runup: number;
  action: number;
  release: number;
  /** Approach distance, delivery-stride distance (m) and the top speed (m/s). */
  runupDistance: number;
  actionDistance: number;
  topSpeed: number;
  /** Time to walk back from the follow-through to the mark between deliveries (s). */
  walkBack: number;
  /** Fraction of the delivery stride's time elapsed at front-foot contact. */
  plantProgress?: number;
}

/** Follow-through ends about here (the engine's bowler agent walks to z = -5.5 after release). */
const FOLLOW_THROUGH_END_Z = -5.5;

export function runUpProfile(b: BowlerProfile): RunUpProfile {
  return b.style === 'pace' && (b.pace === 'slow' || b.pace === 'gentle') ? RUN_UPS.machine : RUN_UPS[b.style];
}

/**
 * The profile sets the approach distance and release time. The rendering root brakes to a stop at front-foot contact.
 */
export function bowlingTimeline(b: BowlerProfile): BowlingTimeline {
  const r = runUpProfile(b);
  // Whole physics steps: the release keeps the same sub-step phase as RELEASE_TIME, so the ball's path after release is
  // bit-for-bit what it was before the run-up existed (existing fixtures stay equivalent).
  const runup = Math.round(RUNUP_EASE * r.distance / r.topSpeed / STEP) * STEP;
  const actionDistance = r.topSpeed * ACTION_TIME / 2;
  const mark = BOWLER_CREASE_Z - actionDistance - r.distance;
  return { runup, action: ACTION_TIME, release: runup + ACTION_TIME, runupDistance: r.distance, actionDistance, topSpeed: r.topSpeed,
    walkBack: Math.abs(FOLLOW_THROUGH_END_Z - mark) / r.walkSpeed, plantProgress: bowlingPlantTime(b.style) / BOWL_CLIP_RELEASE };
}

/**
 * Bowler ground offset along the approach (m, + toward the batter) relative to the release spot, at time `t` from the
 * start of the delivery: negative before release, 0 at release. Pure function shared by the renderer and tests.
 */
export function bowlerApproach(tl: BowlingTimeline, t: number): { offset: number; speed: number; phase: 'mark' | 'runup' | 'action' | 'released' } {
  if (!(t > 0)) return { offset: -(tl.runupDistance + tl.actionDistance), speed: 0, phase: 'mark' };
  if (t < tl.runup) {
    const u = t / tl.runup;
    return { offset: -(tl.actionDistance + tl.runupDistance * (1 - Math.pow(u, RUNUP_EASE))), speed: tl.topSpeed * Math.pow(u, RUNUP_EASE - 1), phase: 'runup' };
  }
  if (t < tl.release) {
    const duration = tl.action * (tl.plantProgress ?? bowlingPlantTime('pace') / BOWL_CLIP_RELEASE);
    const k = (t - tl.runup) / duration;
    if (k >= 1 || tl.actionDistance === 0) return { offset: 0, speed: 0, phase: 'action' };
    // Cubic Hermite. Match run-up speed at the start, then hold the root through release while the pelvis moves in the clip.
    const slope = tl.topSpeed * duration / tl.actionDistance;
    const rest = 1 - k;
    return { offset: -tl.actionDistance * rest * rest * (1 + (2 - slope) * k),
      speed: tl.actionDistance / duration * rest * (slope + (6 - 3 * slope) * k), phase: 'action' };
  }
  return { offset: 0, speed: 0, phase: 'released' };
}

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
  /** Physics plan step 2: this ball's conventional swing coefficient (seeded draw, physics.swingDraw). */
  swingCs?: number;
  spin: Point;
  seamKick: number;
  release: Point;
  /** Where on the crease the ball was released from: close to the stumps, normal, or wide of the crease (angle). */
  crease: 'close' | 'normal' | 'wide';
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

/**
 * Side of the stumps the bowler runs in on, as a world x sign. The bowler runs toward +z, so his right hand is on his
 * -x side and his left on +x: right-arm OVER the wicket runs in on +x with the bowling arm next to the stumps (+x is the
 * right-hander's off side, so the ball angles in to a right-hander); right-arm around on -x; left-arm mirrored.
 */
export function bowlerSideX(b: Pick<BowlerProfile, 'arm' | 'side'>): 1 | -1 {
  return ((b.side === 'over' ? 1 : -1) * (b.arm === 'right' ? 1 : -1)) as 1 | -1;
}
/** Release-pose geometry of the drawn bowler (rig measured): the front foot's centre is this far ahead of the bowling
 * hand at release. The engine's front foot (DeliveryPlan.frontFootZ, centre; no-ball when the heel, 0.15 m behind it,
 * is past the popping crease) and the hand therefore stay consistent on screen. */
export const RELEASE_BEHIND_FOOT = 0.31;
/**
 * Release point. `crease`: close to the stumps (-0.15 m), normal, or wide of the crease (+0.35 m outward: a wider
 * angle into / across the batter); `jitter` (-1..1) is the natural spread of the release (+-4 cm lateral); `jitterZ`
 * (-1..1) moves the front foot (and the hand with it) +-12.5 cm along the pitch: front foot centre at
 * BOWLER_CREASE_Z - 0.025 + 0.125 jitterZ, i.e. the heel 13-28 cm behind the popping crease (a legal delivery). The
 * height is the bowler's own (constant per bowler: the renderer sizes the bowler to it).
 * Playability V4: the lateral signs were mirrored (right-arm over released on the leg side at x -0.20 and the drawn
 * bowler ran through the non-striker's stumps), and the hand was 0.35 m ahead of the crease, which put the drawn front
 * foot 0.6 m over the line on every ball.
 */
export function releasePoint(b: BowlerProfile, crease: 'close' | 'normal' | 'wide' = 'normal', jitter = 0, jitterZ = 0): Point {
  const armX = b.arm === 'right' ? 1 : -1, side = bowlerSideX(b);
  const height = b.releaseHeight ?? (b.style === 'pace' ? 2.1 : 1.95);
  const shift = crease === 'wide' ? 0.35 : crease === 'close' ? -0.15 : 0;
  // Body 0.6 m from middle stump on the bowler's side; the bowling hand 0.25 m to the body's right (-x) for a right-armer.
  return { x: side * (0.6 + shift) - 0.25 * armX + 0.04 * jitter, y: height, z: BOWLER_CREASE_Z - 0.025 + 0.125 * jitterZ - RELEASE_BEHIND_FOOT };
}

/** Seam angle, wear and spin vector for a variation. Signs are for the RIGHT-handed batter frame (+x = off side). */
/** Physics plan step 4: spinners impart 20-25 rev/s (skilled bowlers toward 25); the variation sets the spin axis. */
const SPIN_VARIATIONS: ReadonlySet<Variation> = new Set<Variation>(['off-break', 'leg-break', 'googly', 'top-spinner', 'back-spinner']);
export function spinnerRevs(skill: number): number { return 20 + 5 * Math.min(1, Math.max(0, skill)); }

function movement(v: Variation, b: BowlerProfile, speed: number, random: () => number, wear: number): { seamAngle: number; spin: Point; seamKick: number; speedScale: number } {
  const m = movementAxis(v, b, speed, random, wear);
  if (SPIN_VARIATIONS.has(v)) {
    const w = m.spin, n = Math.hypot(w.x, w.y, w.z), k = n > 1e-9 ? spinnerRevs(b.skill) * (b.revs ?? 1) * 2 * Math.PI / n : 0;
    m.spin = { x: w.x * k, y: w.y * k, z: w.z * k };
  }
  return m;
}

function movementAxis(v: Variation, b: BowlerProfile, speed: number, random: () => number, wear: number): { seamAngle: number; spin: Point; seamKick: number; speedScale: number } {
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
    // Side spin ~13-17 rev/s: cutters grip and move 8-15 cm off the pitch (it was ~4 cm, indistinguishable from seam-up).
    case 'off-cutter': return { seamAngle: deg(2 * jitter()), spin: { x: -20, y: 0, z: 85 + 25 * skill }, seamKick: 0.3 * jitter(), speedScale: 0.86 };
    case 'leg-cutter': return { seamAngle: deg(2 * jitter()), spin: { x: -20, y: 0, z: -(85 + 25 * skill) }, seamKick: 0.3 * jitter(), speedScale: 0.86 };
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
export function solveDelivery(plan: DeliveryPlan, pitch: SurfaceProfile, outfield: SurfaceProfile, roughSeed = 0x2545f491, releaseTime = RELEASE_TIME, wind?: Point): SolvedDelivery {
  const sim = ballAt(plan.release, { x: 0, y: 0, z: plan.speed });
  // The bowler aims with the wind (the solver shoots through the same air the real ball flies through).
  if (wind) { sim.wind.x = wind.x; sim.wind.y = wind.y; sim.wind.z = wind.z; }
  const fullToss = plan.length === 'full-toss';
  const targetZ = fullToss ? STRIKER_CREASE_Z : WICKET_Z - plan.targetDistance;
  const prepare = (yaw: number, pitchAngle: number) => {
    const ch = Math.cos(pitchAngle);
    resetBall(sim, plan.release, { x: plan.speed * ch * Math.sin(yaw), y: plan.speed * Math.sin(pitchAngle), z: plan.speed * ch * Math.cos(yaw) }, 0, 0, plan.spin);
    sim.seamAngle = plan.seamAngle; sim.wear = plan.wear; sim.swingCs = plan.swingCs ?? SWING_CS_DEFAULT; sim.seamKick = plan.seamKick; sim.pitch = pitch; sim.outfield = outfield; sim.roughSeed = roughSeed;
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
  let time = releaseTime, contactTime = releaseTime, lastContactTime = releaseTime;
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
  /** Round 3 player bowling: what the player asked for (the bowler's accuracy still applies). */
  request?: BowlRequest | null;
}

/** Player bowling (round 3): a requested length, line and variation for the next ball. */
export type BowlLine = 'wide-off' | 'off' | 'middle' | 'leg';
export interface BowlRequest { length?: LengthKind; line?: BowlLine; variation?: Variation }
/** Intended line (x at the pitch, off side positive, before the handedness sign) for each requested line. */
export const BOWL_LINES: Record<BowlLine, number> = { 'wide-off': 0.42, off: 0.21, middle: 0.0, leg: -0.14 };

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
  // New batter (a wicket in the last two balls): attack the stumps, pitched up, before they are settled.
  const newBatter = recent.slice(-2).some(m => m.wicket);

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
  const picked = pick(b.variations, vWeights, random);
  const variation = ctx.request?.variation && b.variations.includes(ctx.request.variation) ? ctx.request.variation : picked;

  // Length.
  const lengths: LengthKind[] = ['yorker', 'full', 'good', 'short', 'bouncer'];
  const spin = b.style !== 'pace';
  const lWeights = lengths.map(l => {
    let w = l === 'good' ? 5 : l === 'full' ? 2.5 : l === 'short' ? 1.4 : l === 'yorker' ? 0.8 : 0.6;
    if (spin && (l === 'bouncer' || l === 'yorker')) w *= 0.15;
    if (death && l === 'yorker') w *= 4;
    if (newBatter && (l === 'full' || (l === 'yorker' && !spin))) w *= 1.4;
    if (newBatter && (l === 'short' || l === 'bouncer')) w *= 0.7;
    if (shortRuns > fullRuns + 2 && (l === 'short' || l === 'bouncer')) w *= 0.35;
    if (fullRuns > shortRuns + 2 && (l === 'full' || l === 'yorker')) w *= 0.4;
    if (ctx.difficulty === 'practice' && (l === 'bouncer' || l === 'yorker')) w *= 0.2;
    // Sequencing (set-up): after a short ball the batter is pushed back, so pitch it up next; after a full ball, the
    // occasional short one.
    const lastLen = recent.at(-1)?.length;
    if ((lastLen === 'short' || lastLen === 'bouncer') && (l === 'full' || l === 'yorker')) w *= 1.8;
    if ((lastLen === 'short' || lastLen === 'bouncer') && (l === 'short' || l === 'bouncer')) w *= 0.6;
    if ((lastLen === 'full' || lastLen === 'yorker') && l === 'short' && !spin) w *= 1.4;
    return w;
  });
  const pickedLength = pick(lengths, lWeights, random);
  let length: LengthKind = ctx.request?.length && ctx.request.length !== 'full-toss' ? ctx.request.length : pickedLength;
  // Line: off-stump channel by default; move away from the batter's scoring side.
  // Realism loop 3: the corridor of uncertainty, about the 4th-5th stump line (0.16-0.26 m from middle). On off stump
  // (0.12 +- 0.06) a batter leaving every ball was out 53-78 % of the time; real bowlers hit the stumps far less.
  let line = 0.21 + (random() - 0.5) * 0.1;
  // The practice machine is set just outside off, where it can be hit (a coach's setting, not a wicket-taking line).
  if (ctx.difficulty === 'practice') line += 0.07;
  if (legRuns > offRuns + 2) line += 0.16;
  if (offRuns > legRuns + 2) line -= 0.1;
  if (newBatter) line -= 0.06;
  // Two leaves in a row outside off: attack the stumps (make the batter play).
  if (recent.length >= 2 && recent.slice(-2).every(m => m.side === 'none' && m.runs === 0 && !m.wicket)) line -= 0.08;
  // Pitch just outside off and turn in to threaten off/middle (+0.18 pitched so wide that a 17 cm off-break missed
  // the stumps: 3 % of off-breaks would have hit them).
  if (ctx.request?.line) line = BOWL_LINES[ctx.request.line]; // the player's line replaces the plan's (variation offsets below still apply)
  if (variation === 'off-break' || variation === 'googly') line += 0.08;
  if (variation === 'leg-break') line -= 0.12; // pitch on leg/middle, turn away
  if (variation === 'inswinger') line += 0.2;
  if (variation === 'outswinger') line -= 0.05;

  // Speed.
  const [lo, hi] = b.style === 'pace' ? PACE_BANDS[b.pace] : b.speed ?? SPIN_SPEEDS[b.style];
  const mv = movement(variation, b, 0, random, ctx.wear);
  const speed = (lo + (hi - lo) * random()) * mv.speedScale;

  // Execution error (difficulty-scaled). A big length miss can turn a yorker into a full toss naturally.
  const err = DIFFICULTY_ERROR[ctx.difficulty];
  const gauss = () => { const u = Math.max(1e-9, random()), w = random(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * w); };
  const lineX = (line + gauss() * b.lineError * err) * h;
  // At crawl speed a ball cannot carry to a spinner's fuller lengths: it became a high lob, sometimes a metre wide.
  const lr = LENGTHS[length as Exclude<LengthKind, 'full-toss'>][spin && b.pace !== 'crawl' ? 'spin' : 'pace'];
  let distance = lr[0] + (lr[1] - lr[0]) * random() + gauss() * b.lengthError * err;
  let targetHeight = 0;
  if (distance < 0.2) { length = 'full-toss'; targetHeight = 0.45 + random() * 0.4 + Math.max(0, -distance) * 0.3; distance = 0; }
  distance = Math.min(distance, 13);

  // Mirror movement for a left-handed batter (signs are defined in the right-hander's frame).
  const seamAngle = mv.seamAngle * h;
  const spinVec = { x: mv.spin.x, y: mv.spin.y * h, z: mv.spin.z * h };
  // Crease use: skilled bowlers vary the angle (wide of the crease more often for the ball angled in, i.e. the
  // inswinger / off-break; close to the stumps for the one that holds its line), with a natural release spread.
  const angleIn = variation === 'inswinger' || variation === 'off-break' || variation === 'googly';
  const pWide = b.skill < 0.6 ? 0.03 : (angleIn ? 0.3 : 0.12) * (b.style === 'pace' ? 1 : 0.6);
  const pClose = b.skill < 0.6 ? 0.03 : variation === 'outswinger' || variation === 'leg-break' ? 0.25 : 0.1;
  const rc = b.machine ? 1 : random(), crease: DeliveryPlan['crease'] = rc < pWide ? 'wide' : rc < pWide + pClose ? 'close' : 'normal';
  const footJ = random();
  const jitterZ = b.machine ? 0 : (0.5 - footJ) * 2;
  const release = b.machine ? releasePoint(b) : releasePoint(b, crease, (random() - 0.5) * 2, jitterZ);
  // Front foot centre, consistent with the release (see releasePoint); an overstep carries the hand forward with it.
  const over = random() < b.overstep ? 0.32 : 0;
  const frontFootZ = BOWLER_CREASE_Z - 0.025 + 0.125 * jitterZ + over;
  release.z += over;
  // Physics plan step 2: how much this ball swings (one seeded draw, last so the earlier draws keep their order).
  const swingCs = swingDraw(random, ctx.wear);
  return {
    bowler: b, variation, length, targetX: lineX, targetDistance: distance, targetHeight, speed, seamAngle,
    wear: ctx.wear, swingCs, spin: spinVec, seamKick: mv.seamKick, release, crease, frontFootZ,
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
