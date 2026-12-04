import { RULES } from './config';
import { launchVelocity, type Point } from './physics';

export const SHOTS = ['straight', 'cover', 'pull', 'sweep', 'defend', 'loft'] as const;
export type Shot = typeof SHOTS[number];
export type ContactQuality = 'miss' | 'edge' | 'good' | 'perfect';
export type Handedness = 'left' | 'right';
export type Range = readonly [min: number, max: number];

export type ShotProfile = {
  /** Horizontal launch angle in degrees: 0 = toward bowler (-z), positive = off side, negative = leg side. */
  horizontalAngleDeg: Range;
  /** Launch elevation angle in degrees above horizontal. */
  elevationDeg: Range;
  /** Launch speed in m/s. */
  speed: Range;
  /** Maximum reachable ball height at contact in metres. */
  maxHeight: number;
};

export const BAT_REACH = 0.04;

export const SHOT_PROFILES = {
  // Drives are played down: a straight drive at 2-8 degrees reached the bowler 15 m away at waist height (a return
  // catch on 45 % of perfectly timed drives, measured) and cover drives at 2-10 degrees carried to cover, so both now
  // start level-to-down from a contact that is often 0.6-1 m high and bounce before the inner ring.
  straight: { horizontalAngleDeg: [-10, 10], elevationDeg: [-6, 3], speed: [28, 46], maxHeight: 1.5 },
  cover: { horizontalAngleDeg: [20, 70], elevationDeg: [-3, 5], speed: [26, 44], maxHeight: 1.48 },
  pull: { horizontalAngleDeg: [-150, -90], elevationDeg: [8, 22], speed: [24, 40], maxHeight: 1.9 },
  sweep: { horizontalAngleDeg: [-170, -120], elevationDeg: [0, 5], speed: [20, 34], maxHeight: 0.89 },
  defend: { horizontalAngleDeg: [-15, 35], elevationDeg: [0, 6], speed: [1.2, 4], maxHeight: 1.45 },
  loft: { horizontalAngleDeg: [-15, 35], elevationDeg: [25, 45], speed: [26, 42], maxHeight: 1.39 },
} as const satisfies Record<Shot, ShotProfile>;

const PERFECT_TIMING_FRACTION = 0.24;
const GOOD_TIMING_FRACTION = 0.64;
const TIMING_EPSILON = 1e-9;

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function rangeCenter(range: Range): number {
  return (range[0] + range[1]) / 2;
}

function rangeHalfSpan(range: Range): number {
  return (range[1] - range[0]) / 2;
}

export function classifyTiming(error: number, early: number, late: number): ContactQuality {
  const fraction = error <= 0 ? -error / early : error / late;
  if (fraction <= PERFECT_TIMING_FRACTION + TIMING_EPSILON) return 'perfect';
  if (fraction <= GOOD_TIMING_FRACTION + TIMING_EPSILON) return 'good';
  if (fraction <= 1 + TIMING_EPSILON) return 'edge';
  return 'miss';
}

/** Direction change per metre of the ball's line at contact (off side positive), and its bound. */
export const LINE_DEG_PER_M = 30;
export const LINE_MAX_DEG = 15;

/**
 * The ball's line at contact turns the stroke: a ball wider outside off goes squarer on the off side, one on the pads
 * comes round to leg. Without it a timed stroke always went to the same spot (always a four through a gap, or always
 * to a fielder). Rotates the launch velocity about the vertical axis in place. `ballX` is the ball's x at contact.
 */
export function applyLine(v: Point, ballX: number, handedness: Handedness): Point {
  const hand = handedness === 'left' ? -1 : 1;
  const deg = clamp(ballX * hand * LINE_DEG_PER_M, -LINE_MAX_DEG, LINE_MAX_DEG);
  // Positive angle = toward the off side (+x * hand) from straight (-z).
  const a = deg * Math.PI / 180 * hand, c = Math.cos(a), sn = Math.sin(a);
  const x = v.x * c - v.z * sn, z = v.x * sn + v.z * c;
  v.x = x; v.z = z;
  return v;
}

export function canReachBall(shot: Shot, position: Point, reach: number): boolean {
  return Math.abs(position.x) <= reach && position.y >= BAT_REACH && position.y <= SHOT_PROFILES[shot].maxHeight;
}

export function strikeVelocity(
  shot: Shot,
  quality: Exclude<ContactQuality, 'miss'>,
  power: number,
  timingError: number,
  handedness: Handedness,
  timingWindow?: number,
  out?: Point,
): Point {
  const profile = SHOT_PROFILES[shot];
  const hand: 1 | -1 = handedness === 'left' ? -1 : 1;
  const clampedPower = clamp(power, 0, 1);
  if (quality === 'edge' && shot !== 'defend') {
    const direction = timingError < 0 ? -1 : 1;
    const x = direction * hand * (1.2 + clampedPower * 2.3);
    const y = 2.2 + clampedPower * 2.1;
    const z = 9 + clampedPower * 11;
    if (out) {
      out.x = x;
      out.y = y;
      out.z = z;
      return out;
    }
    return { x, y, z };
  }

  const defaultWindow = timingError <= 0 ? RULES.club.early : RULES.club.late;
  const window = timingWindow !== undefined && timingWindow > 0 ? timingWindow : defaultWindow;
  const signedSpread = clamp(timingError / (window * GOOD_TIMING_FRACTION), -1, 1);
  const absSpread = Math.abs(signedSpread);

  const horizontalAngleDeg = rangeCenter(profile.horizontalAngleDeg) + signedSpread * rangeHalfSpan(profile.horizontalAngleDeg);
  const elevationDeg = rangeCenter(profile.elevationDeg) + signedSpread * rangeHalfSpan(profile.elevationDeg);
  const [minSpeed, maxSpeed] = profile.speed;
  const rawSpeed = rangeCenter(profile.speed) + rangeHalfSpan(profile.speed) * (0.4 * (clampedPower - 0.5) - absSpread);
  const speed = clamp(rawSpeed, minSpeed, maxSpeed);

  return launchVelocity(horizontalAngleDeg, elevationDeg, speed, hand, out);
}
