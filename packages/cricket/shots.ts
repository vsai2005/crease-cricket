import type { Point } from './physics';

export const SHOTS = ['straight', 'cover', 'pull', 'sweep', 'defend', 'loft'] as const;
export type Shot = typeof SHOTS[number];
export type ContactQuality = 'miss' | 'edge' | 'good' | 'perfect';
export type Handedness = 'left' | 'right';

export const BAT_REACH = 0.04;

const SHOT_PROFILES = {
  straight: { angle: 0, speed: 37, lift: 3.1, maxHeight: 1.5 },
  cover: { angle: 0.68, speed: 36, lift: 3.7, maxHeight: 1.48 },
  pull: { angle: -1.54, speed: 33, lift: 6.1, maxHeight: 1.9 },
  sweep: { angle: -2.12, speed: 30, lift: 1.65, maxHeight: 0.89 },
  defend: { angle: 0.28, speed: 9, lift: -1.6, maxHeight: 1.45 },
  loft: { angle: 0.24, speed: 32, lift: 16.2, maxHeight: 1.39 },
} as const satisfies Record<Shot, { angle: number; speed: number; lift: number; maxHeight: number }>;

const QUALITY_SPEED = { edge: 0.5, good: 0.78, perfect: 1 } as const;
const TIMING_EPSILON = 1e-9;

export function classifyTiming(error: number, early: number, late: number): ContactQuality {
  const fraction = error <= 0 ? -error / early : error / late;
  if (fraction <= 0.24 + TIMING_EPSILON) return 'perfect';
  if (fraction <= 0.64 + TIMING_EPSILON) return 'good';
  if (fraction <= 1 + TIMING_EPSILON) return 'edge';
  return 'miss';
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
): Point {
  const profile = SHOT_PROFILES[shot];
  const hand = handedness === 'left' ? -1 : 1;
  if (quality === 'edge' && shot !== 'defend') {
    const direction = timingError < 0 ? -1 : 1;
    return { x: direction * hand * (1.2 + power * 2.3), y: 2.2 + power * 2.1, z: 9 + power * 11 };
  }

  const factor = QUALITY_SPEED[quality] * (0.57 + power * 0.48);
  const timingDrift = timingError * 1.6;
  const angle = profile.angle + timingDrift;
  return {
    x: Math.sin(angle) * profile.speed * factor * hand,
    y: profile.lift * factor,
    z: -Math.cos(angle) * profile.speed * factor,
  };
}
