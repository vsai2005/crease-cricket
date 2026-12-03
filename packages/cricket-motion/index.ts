import { clamp, MAX_POSE_GAP_MS, type MotionSample } from '../motion-core/index.ts';
import type { Handedness, MovementMode, SwingEvent as BaseSwingEvent, SwingPhase } from '../motion-sdk/index.ts';

export {
  createSeededRandom,
  DEFAULT_SYNTHETIC_NOISE,
  generateIdleTrajectory,
  generateShotTrajectory,
  type SyntheticTrajectoryOptions,
  type WristPoint,
} from './synthetic.ts';

export const SHOTS = ['straight', 'cover', 'pull', 'sweep', 'defend', 'loft'] as const;
export type Shot = typeof SHOTS[number];

export interface SwingEvent extends BaseSwingEvent {
  shot: Shot;
}

export interface SwingFeatures {
  /** Handedness-mirrored horizontal direction in [-1, 1]: positive = off side, negative = leg side. */
  horizontalDirection: number;
  /** Vertical follow-through direction in [-1, 1]: positive = downward/low, negative = upward/high. */
  verticalDirection: number;
  /** Peak wrist speed during the swing in shoulder-widths per second. */
  peakSpeed: number;
}

const SETTINGS = {
  compact: { lift: 0.22, drop: 0.24, speed: 1.55 },
  full: { lift: 0.29, drop: 0.32, speed: 1.8 },
};

const COMMIT_WINDOW_MS = 75;
const DEFEND_MAX_SPEED = 4.2;
const OFF_SIDE_THRESHOLD = 0.35;
const LEG_SIDE_THRESHOLD = -0.35;
const LOFT_VERTICAL_THRESHOLD = 0;
const SWEEP_VERTICAL_THRESHOLD = 0.25;

/** Classify a cricket shot from handedness-mirrored wrist path features and peak speed. */
export function classifyShot(features: SwingFeatures): Shot {
  if (features.peakSpeed < DEFEND_MAX_SPEED) return 'defend';
  if (features.horizontalDirection > OFF_SIDE_THRESHOLD) return 'cover';
  if (features.horizontalDirection < LEG_SIDE_THRESHOLD) {
    return features.verticalDirection > SWEEP_VERTICAL_THRESHOLD ? 'sweep' : 'pull';
  }
  return features.verticalDirection < LOFT_VERTICAL_THRESHOLD ? 'loft' : 'straight';
}

export class SwingDetector {
  phase: SwingPhase = 'idle';
  private latest = -Infinity;
  private stanceSince = -Infinity;
  private backliftSince = 0;
  private cooldownUntil = 0;
  private peakY = 0;
  private peakX = 0;
  private maxDescent = 0;
  private peakDownVy = 0;
  private peakSpeed = 0;
  private armedSince = -Infinity;
  private armedX = 0;
  private armedY = 0;

  /** Largest gap between poses before the stroke is abandoned; set to the device-adaptive gap on slow devices. */
  maxGapMs = MAX_POSE_GAP_MS;

  constructor(private readonly handedness: Handedness, private readonly mode: MovementMode) {}

  private resetStroke(): void {
    this.backliftSince = 0;
    this.peakY = 0;
    this.peakX = 0;
    this.maxDescent = 0;
    this.peakDownVy = 0;
    this.peakSpeed = 0;
    this.armedSince = -Infinity;
    this.armedX = 0;
    this.armedY = 0;
  }

  interrupt(): void {
    this.phase = 'idle';
    this.stanceSince = -Infinity;
    this.resetStroke();
  }

  push(sample: MotionSample): SwingEvent | null {
    if (!Number.isFinite(sample.timestamp) || sample.timestamp <= this.latest) return null;
    if (sample.timestamp - this.latest > this.maxGapMs) this.interrupt();
    this.latest = sample.timestamp;
    if (sample.gripSpan > 0.9) {
      this.interrupt();
      return null;
    }
    const hand = this.handedness === 'right' ? 1 : -1;
    const lateral = sample.x * hand;
    const nearStance = Math.hypot(sample.x, sample.y) < 0.21 && Math.hypot(sample.vx, sample.vy) < 0.65;
    if (this.phase === 'follow-through' && sample.timestamp >= this.cooldownUntil) this.interrupt();
    if (this.phase === 'idle') {
      if (!nearStance || sample.timestamp < this.cooldownUntil) this.stanceSince = -Infinity;
      else if (this.stanceSince === -Infinity) this.stanceSince = sample.timestamp;
      else if (sample.timestamp - this.stanceSince >= 95) this.phase = 'ready';
    } else if (this.phase === 'ready') {
      const { lift } = SETTINGS[this.mode];
      if (sample.y <= -lift && lateral >= -0.12 && sample.vy < -0.4) {
        this.resetStroke();
        this.phase = 'backlift';
        this.backliftSince = sample.timestamp;
        this.peakY = sample.y;
        this.peakX = lateral;
      }
    } else if (this.phase === 'backlift' || this.phase === 'downswing') {
      const { drop, speed } = SETTINGS[this.mode];
      const elapsed = sample.timestamp - this.backliftSince;
      if (elapsed > 1000) {
        this.interrupt();
        return null;
      }
      if (this.phase === 'backlift' && sample.y < this.peakY) {
        this.peakY = sample.y;
        this.peakX = lateral;
      }
      const descent = sample.y - this.peakY;
      const sampleSpeed = Math.hypot(sample.vx, sample.vy);
      if (descent > this.maxDescent) this.maxDescent = descent;
      if (this.phase === 'backlift' && elapsed >= 55 && sample.vy >= speed && descent >= drop * 0.45) {
        this.phase = 'downswing';
        this.peakDownVy = sample.vy;
        this.peakSpeed = sampleSpeed;
      }
      if (this.phase === 'downswing') {
        if (sample.vy > this.peakDownVy) this.peakDownVy = sample.vy;
        if (sampleSpeed > this.peakSpeed) this.peakSpeed = sampleSpeed;
        const pathSupportsSwing = this.mode === 'compact' || Math.abs(sample.torso) >= 0.06
          || Math.abs(this.peakX - lateral) >= 0.14 || this.maxDescent >= drop * 1.4;
        if (this.armedSince === -Infinity && this.maxDescent >= drop && this.peakDownVy >= speed && pathSupportsSwing) {
          this.armedSince = sample.timestamp;
          this.armedX = lateral;
          this.armedY = sample.y;
        }
        if (this.armedSince !== -Infinity && sample.timestamp - this.armedSince >= COMMIT_WINDOW_MS) {
          const denom = Math.max(this.maxDescent, drop);
          const direction = clamp((lateral - this.peakX) / denom, -1, 1);
          const segDx = lateral - this.armedX;
          const segDy = sample.y - this.armedY;
          const verticalDirection = clamp(segDy / Math.max(Math.hypot(segDx, segDy), 0.2), -1, 1);
          const shot = classifyShot({
            horizontalDirection: direction,
            verticalDirection,
            peakSpeed: this.peakSpeed,
          });
          const power = clamp((this.peakSpeed - speed) / 5 + 0.25, 0.15, 1);
          this.phase = 'follow-through';
          this.cooldownUntil = sample.timestamp + 650;
          this.resetStroke();
          return {
            timestamp: sample.timestamp,
            power,
            direction,
            shot,
          };
        }
      }
      if (this.armedSince === -Infinity && nearStance && elapsed > 200) this.interrupt();
    }
    return null;
  }
}
