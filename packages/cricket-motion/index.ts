import { clamp, MAX_POSE_GAP_MS, type MotionSample } from '../motion-core/index.ts';
import type { Handedness, MovementMode, SwingEvent, SwingPhase } from '../motion-sdk/index.ts';

const SETTINGS = {
  compact: { lift: 0.22, drop: 0.24, speed: 1.55 },
  full: { lift: 0.29, drop: 0.32, speed: 1.8 },
};

export class SwingDetector {
  phase: SwingPhase = 'idle';
  private latest = -Infinity;
  private stanceSince = -Infinity;
  private backliftSince = 0;
  private cooldownUntil = 0;
  private peakY = 0;
  private peakX = 0;

  constructor(private readonly handedness: Handedness, private readonly mode: MovementMode) {}

  interrupt(): void {
    this.phase = 'idle';
    this.stanceSince = -Infinity;
  }

  push(sample: MotionSample): SwingEvent | null {
    if (!Number.isFinite(sample.timestamp) || sample.timestamp <= this.latest) return null;
    if (sample.timestamp - this.latest > MAX_POSE_GAP_MS) this.interrupt();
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
      if (sample.y < this.peakY) {
        this.peakY = sample.y;
        this.peakX = lateral;
      }
      if (elapsed >= 55 && sample.vy >= speed && sample.y - this.peakY >= drop * 0.45) {
        this.phase = 'downswing';
      }
      const descent = sample.y - this.peakY;
      const pathSupportsSwing = this.mode === 'compact' || Math.abs(sample.torso) >= 0.06
        || Math.abs(this.peakX - lateral) >= 0.14 || descent >= drop * 1.4;
      if (this.phase === 'downswing' && descent >= drop && sample.vy >= speed && pathSupportsSwing) {
        this.phase = 'follow-through';
        this.cooldownUntil = sample.timestamp + 650;
        return {
          timestamp: sample.timestamp,
          power: clamp((Math.hypot(sample.vx, sample.vy) - speed) / 5 + 0.25, 0.15, 1),
          direction: clamp((lateral - this.peakX) / Math.max(descent, drop), -1, 1),
        };
      }
      if (nearStance && elapsed > 200) this.interrupt();
    }
    return null;
  }
}
