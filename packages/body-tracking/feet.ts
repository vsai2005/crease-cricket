/**
 * Foot contact estimation and foot locking (Motion V3).
 *
 * Each foot's absolute position (pelvis root + ankle-relative-to-pelvis, camera frame metres) is tracked. A foot is
 * PLANTED when it is near its learned ground level and slow; it is released when it lifts or moves fast. Hysteresis
 * (different enter/exit thresholds plus a dwell time) prevents flicker. While planted the foot is LOCKED at the position
 * where it landed, so tracking jitter and small root errors do not make it slide; a large sustained drift (a pivot, or
 * the estimate genuinely moving) re-locks it gradually. On release the output blends from the lock to the tracked foot.
 * Ankle depth comes from MediaPipe's relative z (noisy): it is down-weighted and bounded.
 */
import type { PoseFrame } from '../motion-sdk/index.ts';
import { DEPTH_TRUST, landmark, OneEuro3, type Vec3 } from '../bat-tracking/index.ts';
import type { RootEstimator } from './root.ts';
import { clamp, JointTrack, type TrackState } from './track.ts';

export const FOOT_LIFT_ON = 0.06; // m above ground: released
export const FOOT_LIFT_OFF = 0.035; // m: may plant
export const FOOT_SPEED_ON = 0.7; // m/s: released
export const FOOT_SPEED_OFF = 0.3; // m/s: may plant
export const FOOT_DWELL_MS = 100;
export const FOOT_RELOCK_M = 0.15;
export const FOOT_RELEASE_BLEND_MS = 150;
export const FOOT_MIN_VIS = 0.55;
/** Stage 5.3: an ankle must reach this visibility to be (re)acquired; once tracked it is kept down to FOOT_MIN_VIS.
 * Measured on real inference of a side-on batter: the hidden back ankle sat around visibility 0.5 and flickered in for
 * single frames (17 of 304), making the leg jump. */
export const FOOT_ACQUIRE_VIS = 0.7;
/** Stage 5.3: a planted foot releases only after moving this far (horizontal, m) from its lock, or lifting, for
 * FOOT_RELEASE_FRAMES consecutive tracked frames. Measured: a STILL front ankle jumped 11.5 cm frame-to-frame at p95
 * (max 20 cm), which flipped the old speed-only rule 13 times in 30 s. */
export const FOOT_RELEASE_DIST = 0.12;
export const FOOT_RELEASE_FRAMES = 2;
/** An ankle reported less than this far below the hip midpoint (m) is anatomically implausible for a standing or
 * stepping batter (it is a mis-detection at knee height, seen on real MediaPipe output) and is treated as hidden. */
export const ANKLE_MIN_DROP = 0.35;

export interface FootState {
  /** Output foot position (camera frame metres, relative to the root reference): locked while planted. */
  position: Vec3;
  /** Raw tracked position (same frame). */
  tracked: Vec3;
  planted: boolean;
  /** Height above the learned ground (m, >= 0). */
  lift: number;
  speed: number;
  state: TrackState;
  confidence: number;
}

const v3 = (x = 0, y = 0, z = 0): Vec3 => ({ x, y, z });

class Foot {
  private track = new JointTrack<Vec3>();
  /** Light smoothing before differentiation: raw landmark noise must not read as foot speed. */
  private smooth = new OneEuro3(2.0, 0.4);
  private prev: { p: Vec3; t: number } | null = null;
  private ground: number | null = null;
  private calm = -Infinity;
  private lock: Vec3 | null = null;
  private releasedAt = -Infinity;
  private releasedFrom: Vec3 | null = null;
  planted = true;
  speed = 0;
  private releaseVotes = 0;
  private acquired = false;
  /** True when the last update had a reliable (not held) ankle. */
  get tracked() { return this.trackState === 'tracked'; }
  private get trackState() { return this.track.state; }
  reset() { this.releaseVotes = 0; this.acquired = false; this.track.reset(); this.smooth.reset(); this.prev = null; this.ground = null; this.calm = -Infinity; this.lock = null; this.releasedFrom = null; this.planted = true; this.speed = 0; }

  update(abs: Vec3 | null, conf: number, t: number): FootState | null {
    // Visibility hysteresis: acquire at FOOT_ACQUIRE_VIS, keep down to FOOT_MIN_VIS (the caller already dropped < MIN).
    if (abs && !this.acquired && conf < FOOT_ACQUIRE_VIS) abs = null;
    this.acquired = abs !== null;
    const held = this.track.update(abs, conf, t);
    if (!held) return null;
    const tracked = this.track.state === 'tracked';
    const p = tracked ? this.smooth.filter(held, t) : held;
    if (tracked && this.prev && t > this.prev.t) {
      const dt = (t - this.prev.t) / 1000;
      // Depth (from MediaPipe's noisy relative z) counts less toward speed than image-plane motion.
      const raw = Math.hypot(p.x - this.prev.p.x, p.y - this.prev.p.y, (p.z - this.prev.p.z) * 0.35) / dt;
      this.speed += (raw - this.speed) * Math.min(1, dt * 18); // ~55 ms smoothing
    }
    if (tracked) this.prev = { p: { ...p }, t };
    this.ground ??= p.y;
    const lift = Math.max(0, p.y - this.ground);
    if (this.planted) {
      const away = this.lock ? Math.hypot(p.x - this.lock.x, p.z - this.lock.z) : 0;
      const wants = tracked && (lift > FOOT_LIFT_ON || (this.speed > FOOT_SPEED_ON && away > FOOT_RELEASE_DIST) || away > FOOT_RELEASE_DIST * 1.5);
      this.releaseVotes = wants ? this.releaseVotes + 1 : 0;
      if (this.releaseVotes >= FOOT_RELEASE_FRAMES) {
        this.releaseVotes = 0;
        this.planted = false; this.releasedAt = t; this.releasedFrom = this.lock ? { ...this.lock } : { ...p }; this.lock = null; this.calm = -Infinity;
      }
    } else if (tracked && lift < FOOT_LIFT_OFF && this.speed < FOOT_SPEED_OFF) {
      if (this.calm === -Infinity) this.calm = t;
      if (t - this.calm >= FOOT_DWELL_MS) {
        this.planted = true; this.lock = { ...p };
        // The ground is (re)learned only when a foot lands: blended with the previous level, constant while planted.
        this.ground = this.ground + (p.y - this.ground) * 0.5;
      }
    } else this.calm = -Infinity;
    if (this.planted) {
      this.lock ??= { ...p };
      const d = Math.hypot(p.x - this.lock.x, p.z - this.lock.z);
      if (tracked && d > FOOT_RELOCK_M) { const k = 0.2; this.lock = v3(this.lock.x + (p.x - this.lock.x) * k, this.lock.y, this.lock.z + (p.z - this.lock.z) * k); }
    }
    let out: Vec3;
    if (this.planted && this.lock) out = { ...this.lock, y: this.ground };
    else {
      const k = this.releasedFrom ? clamp((t - this.releasedAt) / FOOT_RELEASE_BLEND_MS, 0, 1) : 1;
      const from = this.releasedFrom ?? p;
      out = v3(from.x + (p.x - from.x) * k, Math.max(this.ground, from.y + (p.y - from.y) * k), from.z + (p.z - from.z) * k);
    }
    return { position: out, tracked: { ...p }, planted: this.planted, lift, speed: this.speed, state: this.track.state, confidence: this.track.confidence };
  }
}

/**
 * Both feet. `pelvis` is the root estimator's pelvis offset (camera frame); `scale` its image units per metre; the hip
 * midpoint is read from the frame. Feet need visible ankles; in Compact framing (legs out of view) both report null.
 */
export class FootTracker {
  readonly left = new Foot();
  readonly right = new Foot();
  reset() { this.left.reset(); this.right.reset(); }
  get planted(): [boolean, boolean] { return [this.left.planted, this.right.planted]; }
  /** A tracked foot is moving (stepping): evidence of real root translation. */
  get stepping(): boolean { return (this.left.tracked && !this.left.planted) || (this.right.tracked && !this.right.planted); }

  /** `root` must already have processed this frame (same raw camera model, so feet and root share one frame). */
  update(frame: PoseFrame, root: RootEstimator): [FootState | null, FootState | null] {
    const t = frame.timestamp;
    const lh = landmark(frame, 23), rh = landmark(frame, 24);
    const hip = root.toCamera({ x: (lh.x + rh.x) / 2, y: (lh.y + rh.y) / 2, z: (lh.z + rh.z) / 2 }, DEPTH_TRUST);
    const abs = (id: number): { p: Vec3; c: number } | null => {
      const a = landmark(frame, id);
      if (a.v < FOOT_MIN_VIS) return null;
      const p = root.toCamera(a, DEPTH_TRUST);
      if (!p || (hip && hip.y - p.y < ANKLE_MIN_DROP)) return null;
      return { p, c: a.v };
    };
    const L = abs(27), R = abs(28);
    return [this.left.update(L?.p ?? null, L?.c ?? 0, t), this.right.update(R?.p ?? null, R?.c ?? 0, t)];
  }
}
