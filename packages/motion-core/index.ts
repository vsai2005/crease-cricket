import type { MovementMode, PoseFrame } from '../motion-sdk/index.ts';

export const MAX_FRAME_AGE_MS = 200;
export const MAX_POSE_GAP_MS = 170;
export const CALIBRATION_MIN_FRAMES = 20;
export const CALIBRATION_MIN_VISIBILITY = 0.6;
export const CALIBRATION_MAX_FRAME_MOVEMENT = 0.04;

const CALIBRATION_MAX_ANCHOR_DRIFT = 0.23;
const CALIBRATION_MAX_SCALE_DRIFT = 0.25;
const MIN_SHOULDER_WIDTH = 0.045;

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

/** Hard ceiling for any frame age; older results are never used for play. */
export const MAX_ADAPTIVE_FRAME_AGE_MS = 1000;

/**
 * Stale-frame limit that adapts to the device. Slow laptops/phones can have a steady 300-500 ms camera-to-result delay,
 * and a fixed 200 ms limit then rejected every frame (tracking never started). Frames are stale only when they are much
 * older than this device's typical (median) delay, never under MAX_FRAME_AGE_MS and never over the hard ceiling.
 */
export function adaptiveFrameAgeLimit(recentAgesMs: readonly number[]): number {
  const ages = recentAgesMs.filter(Number.isFinite);
  if (ages.length < 5) return MAX_ADAPTIVE_FRAME_AGE_MS;
  const sorted = [...ages].sort((a, b) => a - b);
  const median = sorted[Math.floor(sorted.length / 2)];
  return clamp(median * 1.5, MAX_FRAME_AGE_MS, MAX_ADAPTIVE_FRAME_AGE_MS);
}

function medianOf(values: readonly number[]): number | null {
  const v = values.filter(Number.isFinite);
  if (v.length < 5) return null;
  const s = [...v].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)];
}

/** Largest gap between good poses before smoothing/calibration restart; scales with this device's pose delay. */
export function adaptivePoseGapMs(recentAgesMs: readonly number[]): number {
  const m = medianOf(recentAgesMs);
  return m === null ? MAX_POSE_GAP_MS : clamp(m * 2.2, MAX_POSE_GAP_MS, 900);
}

/** Time without a good pose before tracking is reported lost; scales with this device's pose delay. */
export function adaptiveTrackingTimeoutMs(recentAgesMs: readonly number[], baseMs: number): number {
  const m = medianOf(recentAgesMs);
  return m === null ? baseMs : clamp(m * 2.5, baseMs, 1200);
}

export class FrameClock {
  private latest = -Infinity;

  accept(timestamp: number, now: number): boolean {
    if (!Number.isFinite(timestamp) || !Number.isFinite(now) || timestamp < 0 || timestamp > now
      || timestamp <= this.latest || now - timestamp > MAX_FRAME_AGE_MS) return false;
    this.latest = timestamp;
    return true;
  }
}

export interface BodyPoint {
  x: number;
  y: number;
}

export interface BodySample {
  timestamp: number;
  x: number;
  y: number;
  gripSpan: number;
  torso: number;
  scale: number;
  visibility: number;
  rightAxis: -1 | 1;
  points: ReadonlyArray<BodyPoint>;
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
  if (!Number.isFinite(shoulderWidth) || shoulderWidth < MIN_SHOULDER_WIDTH) return { confidence: 0, sample: null };
  const hipX = (x(LEFT_HIP) + x(RIGHT_HIP)) / 2;

  return {
    confidence,
    sample: {
      timestamp: frame.timestamp,
      x: ((x(LEFT_WRIST) + x(RIGHT_WRIST)) / 2 - shoulderX) / shoulderWidth,
      y: ((y(LEFT_WRIST) + y(RIGHT_WRIST)) / 2 - shoulderY) / shoulderWidth,
      gripSpan: Math.hypot(x(LEFT_WRIST) - x(RIGHT_WRIST), y(LEFT_WRIST) - y(RIGHT_WRIST)) / shoulderWidth,
      torso: mode === 'full' ? (shoulderX - hipX) / shoulderWidth : 0,
      scale: shoulderWidth,
      visibility: confidence,
      rightAxis: x(RIGHT_SHOULDER) > x(LEFT_SHOULDER) ? 1 : -1,
      points: points.map((id) => ({ x: x(id), y: y(id) })),
    },
  };
}

function movementBetween(a: BodySample, b: BodySample): number {
  const refScale = (a.scale + b.scale) / 2;
  if (!Number.isFinite(refScale) || refScale <= 0 || a.points.length !== b.points.length) return Infinity;
  let maxMove = Math.hypot(b.x - a.x, b.y - a.y);
  if (!Number.isFinite(maxMove)) return Infinity;
  for (let index = 0; index < a.points.length; index++) {
    const move = Math.hypot(b.points[index].x - a.points[index].x, b.points[index].y - a.points[index].y) / refScale;
    if (!Number.isFinite(move)) return Infinity;
    if (move > maxMove) maxMove = move;
  }
  return maxMove;
}

export class StanceCalibration {
  private anchor: BodySample | null = null;
  private previous: BodySample | null = null;
  private mean: BodySample | null = null;
  private samples = 0;
  private visibilitySum = 0;
  private movementSum = 0;
  private maxMovement = 0;
  progress = 0;
  quality = 0;
  stance: BodySample | null = null;

  reset(): void {
    this.anchor = this.previous = this.mean = this.stance = null;
    this.samples = this.visibilitySum = this.movementSum = this.maxMovement = this.progress = this.quality = 0;
  }

  private startWindow(sample: BodySample): void {
    this.reset();
    this.anchor = this.previous = this.mean = sample;
    this.samples = 1;
    this.visibilitySum = sample.visibility;
  }

  push(sample: BodySample | null): void {
    if (this.stance) return;
    if (!sample || !Number.isFinite(sample.visibility) || sample.visibility < CALIBRATION_MIN_VISIBILITY
      || sample.gripSpan > 0.7 || sample.y < -0.2) {
      this.reset();
      return;
    }
    const { anchor, previous, mean } = this;
    if (!anchor || !previous || !mean) {
      this.startWindow(sample);
      return;
    }
    if (sample.timestamp <= previous.timestamp) return;
    const frameMovement = movementBetween(previous, sample);
    const anchorMovement = movementBetween(anchor, sample);
    if (sample.timestamp - previous.timestamp > MAX_POSE_GAP_MS
      || frameMovement > CALIBRATION_MAX_FRAME_MOVEMENT
      || anchorMovement > CALIBRATION_MAX_ANCHOR_DRIFT
      || Math.abs(sample.scale - anchor.scale) > anchor.scale * CALIBRATION_MAX_SCALE_DRIFT) {
      this.startWindow(sample);
      return;
    }
    this.samples++;
    this.previous = sample;
    this.visibilitySum += sample.visibility;
    this.movementSum += frameMovement;
    if (frameMovement > this.maxMovement) this.maxMovement = frameMovement;
    const average = (old: number, next: number) => old + (next - old) / this.samples;
    this.mean = {
      timestamp: sample.timestamp,
      x: average(mean.x, sample.x),
      y: average(mean.y, sample.y),
      gripSpan: average(mean.gripSpan, sample.gripSpan),
      torso: average(mean.torso, sample.torso),
      scale: average(mean.scale, sample.scale),
      visibility: this.visibilitySum / this.samples,
      rightAxis: anchor.rightAxis,
      points: sample.points,
    };
    this.progress = clamp(this.samples / CALIBRATION_MIN_FRAMES, 0, 1);
    const meanMovement = this.movementSum / (this.samples - 1);
    const stability = clamp(1 - (0.5 * meanMovement + 0.5 * this.maxMovement) / CALIBRATION_MAX_FRAME_MOVEMENT, 0, 1);
    const visibilityScore = clamp(this.visibilitySum / this.samples, 0, 1);
    this.quality = clamp(this.progress * (0.5 * stability + 0.5 * visibilityScore), 0, 1);
    if (this.samples >= CALIBRATION_MIN_FRAMES) this.stance = this.mean;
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
    const x = (sample.x - stance.x) * stance.rightAxis;
    const y = sample.y - stance.y;
    const gripSpan = sample.gripSpan;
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
