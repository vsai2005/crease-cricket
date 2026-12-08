import type { Handedness, Shot } from '../cricket';
import { BATTING_CONTACT_PROGRESS } from '../cricket/config';

export { BATTING_CONTACT_PROGRESS };

export type BattingPose = {
  torsoYaw: number;
  batPitch: number;
  batYaw: number;
  batRoll: number;
  frontFoot: number;
  hipDrop: number;
};

type BattingKey = readonly [torsoYaw: number, batPitch: number, batYaw: number, batRoll: number, frontFoot: number, hipDrop: number];
const STANCE: BattingKey = [0, -0.24, 0, -0.17, 0, 0];
const BACKLIFT: BattingKey = [-0.32, 0.83, -0.18, -0.52, 0.11, 0.04];
const BACKLIFT_PROGRESS = 0.17;
const FOLLOW_PROGRESS = 0.72;

const SHOT_KEYFRAMES = {
  straight: [
    [0.19, -0.78, 0.11, -0.1, 0.55, 0.1],
    [0.52, -2.22, 0.41, 0.26, 0.55, 0.06],
  ],
  cover: [
    [0.39, -0.71, 0.68, 0.29, 0.61, 0.11],
    [0.95, -1.94, 1, 0.4, 0.61, 0.07],
  ],
  pull: [
    [-0.48, -0.34, -0.92, -0.84, -0.13, 0.07],
    [-1.12, -0.81, -1.58, -1.23, -0.13, 0.04],
  ],
  sweep: [
    [-0.55, -0.41, -0.94, -1.23, 0.39, 0.29],
    [-1.13, -0.62, -1.62, -1.4, 0.39, 0.28],
  ],
  defend: [
    [0.08, -0.49, 0.1, -0.06, 0.48, 0.14],
    [0.12, -0.58, 0.16, -0.1, 0.48, 0.1],
  ],
  loft: [
    [0.25, -1.05, 0.17, 0.07, 0.48, 0.07],
    [0.64, -2.76, 0.5, 0.54, 0.48, 0.02],
  ],
} as const satisfies Record<Shot, readonly [BattingKey, BattingKey]>;

function eased(progress: number): number {
  return progress * progress * (3 - 2 * progress);
}

function mix(from: number, to: number, progress: number): number {
  return from + (to - from) * progress;
}

function mixBatting(from: BattingKey, to: BattingKey, progress: number, hand: number): BattingPose {
  return {
    torsoYaw: mix(from[0], to[0], progress) * hand,
    batPitch: mix(from[1], to[1], progress),
    batYaw: mix(from[2], to[2], progress) * hand,
    batRoll: mix(from[3], to[3], progress) * hand,
    frontFoot: mix(from[4], to[4], progress),
    hipDrop: mix(from[5], to[5], progress),
  };
}

/** Sample assisted local joint offsets in radians/metres. Apply mirroring in the pose or the rig. */
export function sampleBattingPose(shot: Shot, progress: number, handedness: Handedness = 'right'): BattingPose {
  const hand = handedness === 'left' ? -1 : 1;
  if (!Number.isFinite(progress) || progress <= 0 || progress >= 1) return mixBatting(STANCE, STANCE, 0, hand);
  const [contact, follow] = SHOT_KEYFRAMES[shot];
  if (progress < BACKLIFT_PROGRESS) return mixBatting(STANCE, BACKLIFT, eased(progress / BACKLIFT_PROGRESS), hand);
  if (progress < BATTING_CONTACT_PROGRESS) {
    const swing = (progress - BACKLIFT_PROGRESS) / (BATTING_CONTACT_PROGRESS - BACKLIFT_PROGRESS);
    return mixBatting(BACKLIFT, contact, swing, hand);
  }
  if (progress < FOLLOW_PROGRESS) {
    const finish = (progress - BATTING_CONTACT_PROGRESS) / (FOLLOW_PROGRESS - BATTING_CONTACT_PROGRESS);
    return mixBatting(contact, follow, finish, hand);
  }
  const recover = (progress - FOLLOW_PROGRESS) / (1 - FOLLOW_PROGRESS);
  return mixBatting(follow, STANCE, eased(recover), hand);
}

export type BowlingPose = {
  stride: number;
  armAngle: number;
  torsoPitch: number;
};

/** Sample run-up and overarm delivery. Place the release at `time === releaseTime`. */
export function sampleBowlingPose(time: number, releaseTime: number): BowlingPose {
  if (!Number.isFinite(time) || !Number.isFinite(releaseTime) || releaseTime <= 0 || time <= 0) {
    return { stride: 0, armAngle: -0.24, torsoPitch: 0 };
  }
  if (time <= releaseTime) {
    const approach = time / releaseTime;
    const armAngle = approach < 0.5
      ? mix(-0.24, 0.79, eased(approach * 2))
      : mix(0.79, 3.38, eased((approach - 0.5) * 2));
    return { stride: approach, armAngle, torsoPitch: 0.16 * Math.sin(approach * Math.PI / 2) };
  }
  const afterRelease = time - releaseTime;
  const finalArmAngle = 2 * Math.PI - 0.24;
  if (afterRelease <= 0.55) {
    const follow = eased(afterRelease / 0.55);
    return { stride: 1 + 0.17 * follow, armAngle: mix(3.38, finalArmAngle, follow), torsoPitch: mix(0.16, 0, follow) };
  }
  const recover = eased(Math.min(1, (afterRelease - 0.55) / 0.75));
  return { stride: mix(1.17, 0, recover), armAngle: finalArmAngle, torsoPitch: 0 };
}

/** Clip metadata measured from public/assets/*.glb (assets/processing/animation-report.json). */
export const BATTING_CLIPS = {
  straight: { name: 'Shot_Straight', contact: 0.5, duration: 1.2 },
  cover: { name: 'Shot_Cover', contact: 0.5, duration: 1.2 },
  pull: { name: 'Shot_Pull', contact: 0.466667, duration: 1.1 },
  sweep: { name: 'Shot_Sweep', contact: 0.533333, duration: 1.3 },
  defend: { name: 'Shot_Defend', contact: 0.433333, duration: 1.0 },
  loft: { name: 'Shot_Loft', contact: 0.6, duration: 1.4 },
} as const satisfies Record<Shot, { name: string; contact: number; duration: number }>;

export const BOWLING_CLIP = { name: 'Deliver', release: 0.733333, duration: 1.6 } as const;

/**
 * Map engine swing progress (contact at BATTING_CONTACT_PROGRESS) onto clip time so the clip's
 * Bat_Contact marker lands exactly on the engine's impact event.
 */
export function battingClipTime(shot: Shot, progress: number): number {
  const clip = BATTING_CLIPS[shot];
  const p = Number.isFinite(progress) ? Math.min(1, Math.max(0, progress)) : 0;
  const c = BATTING_CONTACT_PROGRESS;
  return p <= c ? (p / c) * clip.contact : clip.contact + ((p - c) / (1 - c)) * (clip.duration - clip.contact);
}

/** Map engine delivery time (release at `releaseTime`) onto the Deliver clip so Ball_Release matches. */
export function bowlingClipTime(time: number, releaseTime: number): number {
  const t = Number.isFinite(time) ? Math.max(0, time) : 0;
  if (t <= releaseTime) return (t / releaseTime) * BOWLING_CLIP.release;
  return Math.min(BOWLING_CLIP.duration, BOWLING_CLIP.release + (t - releaseTime));
}
