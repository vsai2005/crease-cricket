import type { MovementMode, PoseFrame } from '../motion-sdk/index.ts';

export const MAX_FRAME_AGE_MS = 200;
export const MAX_POSE_GAP_MS = 170;

const LEFT_SHOULDER = 11;
const RIGHT_SHOULDER = 12;
const LEFT_WRIST = 15;
const RIGHT_WRIST = 16;
const LEFT_HIP = 23;
const RIGHT_HIP = 24;
const LEFT_ANKLE = 27;
const RIGHT_ANKLE = 28;
const COMPACT_POINTS = [LEFT_SHOULDER, RIGHT_SHOULDER, LEFT_WRIST, RIGHT_WRIST];
const FULL_POINTS = [...COMPACT_POINTS, LEFT_HIP, RIGHT_HIP, LEFT_ANKLE, RIGHT_ANKLE];

export const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

export class FrameClock {
  private latest = -Infinity;

  accept(timestamp: number, now: number): boolean {
    if (!Number.isFinite(timestamp) || !Number.isFinite(now) || timestamp < 0 || timestamp > now
      || timestamp <= this.latest || now - timestamp > MAX_FRAME_AGE_MS) return false;
    this.latest = timestamp;
    return true;
  }
}

export interface BodySample {
  timestamp: number;
  x: number;
  y: number;
  gripSpan: number;
  torso: number;
  scale: number;
  rightAxis: -1 | 1;
}

interface BodyReading {
  confidence: number;
  sample: BodySample | null;
}

export function readBody(frame: PoseFrame, mode: MovementMode): BodyReading {
  const { landmarks, aspectRatio } = frame;
  const x = (id: number) => landmarks[id * 4] * aspectRatio;
  const y = (id: number) => landmarks[id * 4 + 1];
  const confidenceAt = (id: number) => {
    const confidence = landmarks[id * 4 + 3];
    // Ignore landmarks extrapolated outside the input image.
    return Number.isFinite(confidence) && x(id) >= 0 && x(id) <= aspectRatio && y(id) >= 0 && y(id) <= 1
      ? clamp(confidence, 0, 1) : 0;
  };
  if (!frame.capabilities.image2D || !Number.isFinite(aspectRatio) || aspectRatio <= 0) {
    return { confidence: 0, sample: null };
  }
  const points = mode === 'full' ? FULL_POINTS : COMPACT_POINTS;
  const confidence = Math.min(...points.map(confidenceAt));
  if (confidence < 0.5) return { confidence, sample: null };

  const shoulderX = (x(LEFT_SHOULDER) + x(RIGHT_SHOULDER)) / 2;
  const shoulderY = (y(LEFT_SHOULDER) + y(RIGHT_SHOULDER)) / 2;
  const shoulderWidth = Math.hypot(x(RIGHT_SHOULDER) - x(LEFT_SHOULDER), y(RIGHT_SHOULDER) - y(LEFT_SHOULDER));
  const hipsVisible = Math.min(confidenceAt(LEFT_HIP), confidenceAt(RIGHT_HIP)) >= 0.5;
  const hipX = (x(LEFT_HIP) + x(RIGHT_HIP)) / 2;
  const hipY = (y(LEFT_HIP) + y(RIGHT_HIP)) / 2;
  const scale = mode === 'full' ? Math.max(shoulderWidth, Math.hypot(hipX - shoulderX, hipY - shoulderY)) : shoulderWidth;
  if (scale < 0.045) return { confidence: 0, sample: null };

  return {
    confidence,
    sample: {
      timestamp: frame.timestamp,
      x: (x(LEFT_WRIST) + x(RIGHT_WRIST)) / 2 - shoulderX,
      y: (y(LEFT_WRIST) + y(RIGHT_WRIST)) / 2 - shoulderY,
      gripSpan: Math.hypot(x(LEFT_WRIST) - x(RIGHT_WRIST), y(LEFT_WRIST) - y(RIGHT_WRIST)),
      torso: mode === 'full' && hipsVisible ? (shoulderX - hipX) / scale : 0,
      scale,
      rightAxis: x(RIGHT_SHOULDER) > x(LEFT_SHOULDER) ? 1 : -1,
    },
  };
}

export class StanceCalibration {
  private anchor: BodySample | null = null;
  private mean: BodySample | null = null;
  private samples = 0;
  progress = 0;
  stance: BodySample | null = null;

  reset(): void {
    this.anchor = this.mean = this.stance = null;
    this.samples = this.progress = 0;
  }

  push(sample: BodySample | null): void {
    if (this.stance) return;
    if (!sample || sample.gripSpan > sample.scale * 0.7 || sample.y < -sample.scale * 0.2) {
      this.reset();
      return;
    }
    const { anchor, mean } = this;
    if (!anchor || !mean || sample.timestamp - mean.timestamp > MAX_POSE_GAP_MS
      || Math.hypot(sample.x - anchor.x, sample.y - anchor.y) > anchor.scale * 0.23
      || Math.abs(sample.scale - anchor.scale) > anchor.scale * 0.25) {
      this.reset();
      this.anchor = this.mean = sample;
      this.samples = 1;
      return;
    }
    if (sample.timestamp <= mean.timestamp) return;
    this.samples++;
    const average = (old: number, next: number) => old + (next - old) / this.samples;
    this.mean = {
      timestamp: sample.timestamp,
      x: average(mean.x, sample.x),
      y: average(mean.y, sample.y),
      gripSpan: average(mean.gripSpan, sample.gripSpan),
      torso: average(mean.torso, sample.torso),
      scale: average(mean.scale, sample.scale),
      rightAxis: anchor.rightAxis,
    };
    this.progress = Math.min(1, this.samples / 10, (sample.timestamp - anchor.timestamp) / 650);
    if (this.progress === 1) this.stance = this.mean;
  }
}

export interface MotionSample {
  timestamp: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  gripSpan: number;
  torso: number;
}

export class StanceFilter {
  private previous: MotionSample | null = null;

  reset(): void {
    this.previous = null;
  }

  push(sample: BodySample, stance: BodySample): MotionSample {
    const x = (sample.x - stance.x) / stance.scale * stance.rightAxis;
    const y = (sample.y - stance.y) / stance.scale;
    const gripSpan = sample.gripSpan / stance.scale;
    const torso = (sample.torso - stance.torso) * stance.rightAxis;
    const previous = this.previous;
    const dt = previous ? sample.timestamp - previous.timestamp : 0;
    const base = { timestamp: sample.timestamp, x, y, vx: 0, vy: 0, gripSpan, torso };
    if (!previous || dt > MAX_POSE_GAP_MS || dt <= 0) {
      this.previous = base;
      return base;
    }
    const alpha = 1 - Math.exp(-dt / 32);
    const filteredX = previous.x + alpha * (x - previous.x);
    const filteredY = previous.y + alpha * (y - previous.y);
    this.previous = {
      ...base,
      x: filteredX,
      y: filteredY,
      vx: (filteredX - previous.x) * 1000 / dt,
      vy: (filteredY - previous.y) * 1000 / dt,
      torso: previous.torso + alpha * (torso - previous.torso),
    };
    return this.previous;
  }
}
