/**
 * Shared Motion V3 helpers: per-joint tracking state (tracked / estimated / temporarily unavailable / lost) with
 * bounded hold, and a deadband + slew-limited smoother for slow body channels (root, spine, head, feet).
 */
import { OneEuro } from '../bat-tracking/index.ts';

export type TrackState = 'tracked' | 'estimated' | 'unavailable' | 'lost';

/** How long a hidden value is held as 'estimated' before it is 'unavailable', and when it becomes 'lost' (ms). */
export const HOLD_ESTIMATED_MS = 250;
export const HOLD_LOST_MS = 1000;

/**
 * Holds the last reliable value of one channel through short gaps, with confidence decaying linearly to 0 at
 * HOLD_LOST_MS. Never predicts forward: a hidden joint keeps its last reliable value (bounded estimate).
 */
export class JointTrack<T> {
  value: T | null = null;
  private lastSeen = -Infinity;
  private lastConf = 0;
  state: TrackState = 'lost';
  confidence = 0;
  reset() { this.value = null; this.lastSeen = -Infinity; this.state = 'lost'; this.confidence = 0; }
  /** Feed a sample (`v` null when the joint is not reliable this frame). Returns the value to use (possibly held). */
  update(v: T | null, conf: number, tMs: number): T | null {
    if (v !== null) { this.value = v; this.lastSeen = tMs; this.lastConf = conf; this.state = 'tracked'; this.confidence = conf; return v; }
    const gap = tMs - this.lastSeen;
    if (this.value === null || !(gap >= 0) || gap >= HOLD_LOST_MS) { this.state = 'lost'; this.confidence = 0; return this.value; }
    this.state = gap < HOLD_ESTIMATED_MS ? 'estimated' : 'unavailable';
    this.confidence = this.lastConf * (1 - gap / HOLD_LOST_MS);
    return this.value;
  }
}

/**
 * Smoother for slow channels: One Euro filter, then a backlash deadband (output moves only once the input leaves a
 * +/-`deadband` window, which removes standing jitter), then a slew limit (max units per second), which stops a noisy or
 * misdetected sample from teleporting the avatar.
 */
export class SlowChannel {
  private f: OneEuro;
  private out: number | null = null;
  private t = -Infinity;
  constructor(minCutoff: number, beta: number, private deadband: number, private maxRate: number) { this.f = new OneEuro(minCutoff, beta); }
  reset() { this.f.reset(); this.out = null; this.t = -Infinity; }
  get value() { return this.out ?? 0; }
  /** Snap to a value immediately (reference changes, recovery after a long gap). */
  snap(v: number, tMs: number) { this.f.reset(); this.f.filter(v, tMs); this.out = v; this.t = tMs; }
  update(v: number, tMs: number): number {
    if (!Number.isFinite(v)) return this.value;
    const x = this.f.filter(v, tMs);
    if (this.out === null) { this.out = x; this.t = tMs; return x; }
    // dt capped at 50 ms: after a tracking gap the output catches up at the normal rate instead of jumping.
    const dt = Math.min(0.05, Math.max(0, (tMs - this.t) / 1000)); this.t = tMs;
    let target = this.out;
    if (x > this.out + this.deadband) target = x - this.deadband;
    else if (x < this.out - this.deadband) target = x + this.deadband;
    const step = this.maxRate * dt;
    this.out += Math.max(-step, Math.min(step, target - this.out));
    return this.out;
  }
}

export const clamp = (x: number, a: number, b: number) => Math.min(b, Math.max(a, x));
