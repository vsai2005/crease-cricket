/**
 * Adaptive Motion SDK V2: free-position, orientation-tolerant body normalisation and continuous virtual-bat tracking.
 *
 * Pipeline stages (each independent and pure/deterministic for replay tests):
 *   pose landmarks -> landmark filtering -> body normalisation (BodyFrame) -> continuous bat pose (BatTracker)
 *   -> world bat transform (batToWorld) -> [game] character retargeting + kinematic bat collider
 *   -> swing intent + shot classification (SwingIntent) for feedback / Easy-mode assistance only.
 *
 * Coordinate conventions
 *   Image: MediaPipe raw (un-mirrored) camera image; x is multiplied by the aspect ratio so x and y share units.
 *   Body:  u = toward the batter's OFF side, v = up, d = toward the camera (bowler). Units: torso lengths (T).
 *          Uses gravity-vertical image axes, never the shoulder line, so turning sideways cannot flip an axis.
 *          A camera at the bowler's end sees a right-hander's off side on the raw image's -x side whether the player
 *          faces the camera or stands side-on, so u = -dx (right-handed) / +dx (left-handed).
 *   World: game engine metres (ball travels +z toward the batter; right-hander's off side is +x).
 *
 * Bat orientation is ESTIMATED from forearm and hand landmarks; no physical bat is measured.
 */
import type { Handedness, MovementMode, PoseFrame } from '../motion-sdk/index.ts';

export type Vec3 = { x: number; y: number; z: number };
const v3 = (x = 0, y = 0, z = 0): Vec3 => ({ x, y, z });
const add = (a: Vec3, b: Vec3): Vec3 => v3(a.x + b.x, a.y + b.y, a.z + b.z);
const sub = (a: Vec3, b: Vec3): Vec3 => v3(a.x - b.x, a.y - b.y, a.z - b.z);
const mul = (a: Vec3, s: number): Vec3 => v3(a.x * s, a.y * s, a.z * s);
const len = (a: Vec3) => Math.hypot(a.x, a.y, a.z);
const norm = (a: Vec3): Vec3 => { const l = len(a); return l > 1e-9 ? mul(a, 1 / l) : v3(0, -1, 0); };
const clamp = (x: number, a: number, b: number) => Math.min(b, Math.max(a, x));
export const vec = { v3, add, sub, mul, len, norm };

export const LM = {
  nose: 0, lShoulder: 11, rShoulder: 12, lElbow: 13, rElbow: 14, lWrist: 15, rWrist: 16,
  lPinky: 17, rPinky: 18, lIndex: 19, rIndex: 20, lHip: 23, rHip: 24,
} as const;
export const MIN_VISIBILITY = 0.5;

// ---------------------------------------------------------------------------------------------------------------
// One Euro filter (Casiez et al. 2012): low jitter when still, low lag when moving fast.

export class OneEuro {
  private x: number | null = null;
  private dx = 0;
  private t = 0;
  constructor(private minCutoff = 1.4, private beta = 0.35, private dCutoff = 1.0) {}
  private static alpha(cutoff: number, dt: number) { const r = 2 * Math.PI * cutoff * dt; return r / (r + 1); }
  reset() { this.x = null; this.dx = 0; }
  /** @param tMs timestamp in milliseconds. */
  filter(value: number, tMs: number): number {
    if (this.x === null || !(tMs > this.t)) { this.x = value; this.t = tMs; this.dx = 0; return value; }
    const dt = Math.min((tMs - this.t) / 1000, 0.5);
    this.t = tMs;
    const rawDx = (value - this.x) / dt;
    this.dx += OneEuro.alpha(this.dCutoff, dt) * (rawDx - this.dx);
    const cutoff = this.minCutoff + this.beta * Math.abs(this.dx);
    this.x += OneEuro.alpha(cutoff, dt) * (value - this.x);
    return this.x;
  }
  get derivative() { return this.dx; }
}

export class OneEuro3 {
  private f = [new OneEuro(), new OneEuro(), new OneEuro()];
  constructor(minCutoff?: number, beta?: number) { this.f = [0, 1, 2].map(() => new OneEuro(minCutoff, beta)); }
  reset() { this.f.forEach(f => f.reset()); }
  filter(p: Vec3, tMs: number): Vec3 { return v3(this.f[0].filter(p.x, tMs), this.f[1].filter(p.y, tMs), this.f[2].filter(p.z, tMs)); }
}

// ---------------------------------------------------------------------------------------------------------------
// Body normalisation

export interface BodyFrame {
  timestamp: number;
  /** Shoulder midpoint in image units (x scaled by aspect). */
  origin: Vec3;
  /** Torso length in image-height units (orientation-tolerant scale). */
  scale: number;
  /** Estimated body yaw in degrees: 0 = facing the camera, +/-90 = side-on (sign: which shoulder is nearer). */
  yawDeg: number;
  /** Lowest visibility among shoulders and the visible hand(s). */
  confidence: number;
  handsVisible: 0 | 1 | 2;
  handSign: 1 | -1;
  aspect: number;
}

type Lm = { x: number; y: number; z: number; v: number };
export function landmark(frame: PoseFrame, id: number): Lm {
  const l = frame.landmarks, a = frame.aspectRatio > 0 ? frame.aspectRatio : 4 / 3;
  const v = l[id * 4 + 3];
  const x = l[id * 4], y = l[id * 4 + 1];
  const inside = x >= -0.02 && x <= 1.02 && y >= -0.02 && y <= 1.02;
  return { x: x * a, y, z: l[id * 4 + 2] * a, v: Number.isFinite(v) && inside ? v : 0 };
}
const mid = (a: Lm, b: Lm): Lm => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, z: (a.z + b.z) / 2, v: Math.min(a.v, b.v) });

/**
 * Scale tracker: torso length when hips are visible, else nose-to-shoulder distance x 3.1, else the last value.
 * Updated only outside swings (frozen while `hold` is set) and slew-limited so a crouch or lean cannot jump it.
 */
export class ScaleTracker {
  private value: number | null = null;
  private recent: number[] = [];
  get current() { return this.value; }
  reset() { this.value = null; this.recent = []; }
  update(frame: PoseFrame, hold: boolean): number | null {
    const ls = landmark(frame, LM.lShoulder), rs = landmark(frame, LM.rShoulder);
    const lh = landmark(frame, LM.lHip), rh = landmark(frame, LM.rHip), nose = landmark(frame, LM.nose);
    const sm = mid(ls, rs);
    let raw: number | null = null;
    if (lh.v >= MIN_VISIBILITY && rh.v >= MIN_VISIBILITY) { const hm = mid(lh, rh); raw = Math.hypot(sm.x - hm.x, sm.y - hm.y); }
    else if (nose.v >= MIN_VISIBILITY) raw = Math.hypot(sm.x - nose.x, sm.y - nose.y) * 3.1;
    if (raw === null || !(raw > 0.02)) return this.value;
    if (hold && this.value !== null) return this.value;
    this.recent.push(raw); if (this.recent.length > 15) this.recent.shift();
    const median = [...this.recent].sort((a, b) => a - b)[Math.floor(this.recent.length / 2)];
    if (this.value === null) this.value = median;
    else this.value = clamp(median, this.value * 0.96, this.value * 1.04); // <= 4 % per pose
    return this.value;
  }
}

/** Estimate the body frame. Returns null when shoulders or both hands are not reliably visible. */
export function bodyFrame(frame: PoseFrame, handedness: Handedness, scale: number | null): BodyFrame | null {
  if (!frame.landmarks || frame.landmarks.length < 33 * 4 || scale === null) return null;
  const ls = landmark(frame, LM.lShoulder), rs = landmark(frame, LM.rShoulder);
  if (ls.v < MIN_VISIBILITY && rs.v < MIN_VISIBILITY) return null;
  // A side-on player may hide one shoulder: fall back to the visible one.
  const origin = ls.v >= MIN_VISIBILITY && rs.v >= MIN_VISIBILITY ? mid(ls, rs) : (ls.v >= rs.v ? ls : rs);
  const lw = landmark(frame, LM.lWrist), rw = landmark(frame, LM.rWrist);
  const handsVisible = ((lw.v >= MIN_VISIBILITY ? 1 : 0) + (rw.v >= MIN_VISIBILITY ? 1 : 0)) as 0 | 1 | 2;
  if (!handsVisible) return null;
  // Yaw: shoulder line depth vs width. Width shrinks and depth grows as the player turns side-on.
  const dx = rs.x - ls.x, dz = rs.z - ls.z;
  const yawDeg = Math.atan2(dz, Math.abs(dx) + 1e-6) * 180 / Math.PI;
  const handConf = Math.max(lw.v, rw.v);
  return {
    timestamp: frame.timestamp, origin: v3(origin.x, origin.y, origin.z), scale, yawDeg: clamp(yawDeg, -90, 90),
    confidence: Math.min(Math.max(ls.v, rs.v), handConf), handsVisible, handSign: handedness === 'left' ? -1 : 1,
    aspect: frame.aspectRatio > 0 ? frame.aspectRatio : 4 / 3,
  };
}

/** Image point (aspect-scaled) -> body coordinates (u off side, v up, d toward camera) in torso lengths. */
export function toBody(body: BodyFrame, p: { x: number; y: number; z: number }): Vec3 {
  const s = body.scale;
  return v3(-(p.x - body.origin.x) / s * body.handSign, -(p.y - body.origin.y) / s, -(p.z - body.origin.z) / s * DEPTH_TRUST);
}
/** MediaPipe's estimated z is noisier than x/y; it is down-weighted everywhere. */
export const DEPTH_TRUST = 0.6;

// ---------------------------------------------------------------------------------------------------------------
// Continuous bat pose

export interface BatPose {
  timestamp: number;
  /** Grip (between the two hands) in body coordinates. */
  grip: Vec3;
  /** Unit vector from grip toward the bat tip (estimated), body coordinates. */
  dir: Vec3;
  /** Tracking confidence 0..1; samples below TRUST_MIN never drive contact. */
  confidence: number;
  trusted: boolean;
  /** Image-space (aspect-scaled) grip and tip, for the diagnostics overlay. */
  imageGrip: Vec3;
  imageTip: Vec3;
  yawDeg: number;
  /** Tip speed in torso lengths per second (filtered). */
  tipSpeed: number;
  /** Hands actually seen this pose (a briefly hidden hand is held from its last offset). */
  handsSeen: 0 | 1 | 2;
  /**
   * Motion V3 only: world-metre displacement of the shoulder midpoint (the point `grip` is relative to) from the
   * player's reference position, from the same camera frame. batToWorld adds it exactly once. Absent in V2 mode.
   */
  root?: Vec3;
}
export const TRUST_MIN = 0.6;
/** Nominal torso length for body-relative measurements, in metres. */
export const BODY_TO_METRES = 0.5;
export const BAT_LENGTH_M = 0.84;
export const BAT_LENGTH_T = BAT_LENGTH_M / BODY_TO_METRES;

// A cropped fingertip should not shift the grip to the wrist on one frame.
// Retain only the small hand-centre offset while the wrist itself is visible.
class HandCenter {
  private offset: Vec3 | null = null;
  private measured = -Infinity;
  reset() { this.offset = null; }
  update(frame: PoseFrame, w: number, i: number, p: number, scale: number): Lm | null {
    const wrist = landmark(frame, w);
    if (wrist.v < MIN_VISIBILITY) { this.reset(); return null; }
    const index = landmark(frame, i), pinky = landmark(frame, p);
    const visible = [wrist,index,pinky].filter(q => q.v >= MIN_VISIBILITY);
    const n = visible.length;
    const center = { ...mul(visible.reduce((a,b)=>add(a,b),v3()),1/n), v:wrist.v };
    if (n === 3) {
      const offset = v3(center.x-wrist.x, center.y-wrist.y, center.z-wrist.z);
      this.offset = Math.hypot(offset.x,offset.y,offset.z*DEPTH_TRUST) <= scale*.3 ? offset : null;
      this.measured = frame.timestamp;
    } else if (this.offset) {
      const age = frame.timestamp-this.measured;
      const x = frame.landmarks[w*4];
      if (age>=0 && age<160 && Math.min(x,1-x,wrist.y,1-wrist.y)<.12) {
        const weight = clamp((160-age)/80,0,1);
        return {...add(mul(center,1-weight),mul(add(wrist,this.offset),weight)),v:wrist.v};
      }
      this.reset();
    }
    return center;
  }
}

/**
 * Turns body frames into a filtered, continuous bat pose. The bat follows the hands every pose; nothing here waits for
 * a swing or a shot label. `sampleAt` gives the render-rate (visible) bat: a short ease toward the latest pose.
 */
export class BatTracker {
  // Stage 5.2: beta raised from 0.5 / 0.4 to 3 / 2.5. Synthetic swings (tests/batFilter.test.ts): the old values left
  // the bat tip 17.5 cm (7 poses/s) / 34.5 cm (30 poses/s) behind the unfiltered estimate mid-swing; 3 / 2.5 -> 9.0 /
  // 15.0 cm. Real MediaPipe inference of a still body (rendered avatar): sideways tip spread 2.80 cm (old) vs 2.81 cm;
  // beta 6 / 5 had been tried first and measured 4.66 cm, so the intermediate value was chosen.
  private leftCenter = new HandCenter();
  private rightCenter = new HandCenter();
  private gripF = new OneEuro3(1.6, 3);
  private dirF = new OneEuro3(1.2, 2.5);
  private last: BatPose | null = null;
  private prev: BatPose | null = null;
  private lastDir: Vec3 = v3(0.25, -0.9, 0.35);
  /** Right-hand minus left-hand position (image units) from the last pose where both were visible. */
  private handOffset: Vec3 | null = null;
  released = false;
  private handOffsetT = -Infinity;
  clearFingerOffsets() { this.leftCenter.reset(); this.rightCenter.reset(); }
  reset() { this.clearFingerOffsets(); this.gripF.reset(); this.dirF.reset(); this.last = this.prev = null; this.handOffset = null; this.released=false; this.lastDir=v3(.25,-.9,.35); }
  get latest() { return this.last; }

  update(frame: PoseFrame, body: BodyFrame): BatPose | null {
    let L = this.leftCenter.update(frame, LM.lWrist, LM.lIndex, LM.lPinky, body.scale), R = this.rightCenter.update(frame, LM.rWrist, LM.rIndex, LM.rPinky, body.scale);
    const handsSeen = ((L ? 1 : 0) + (R ? 1 : 0)) as 0 | 1 | 2;
    if (!handsSeen) return null;
    // Hysteresis keeps the lower hand from repeatedly grabbing the handle at the boundary.
    const topLeft = body.handSign === 1;
    if (L && R) {
      const separation = Math.hypot(L.x-R.x,L.y-R.y,(L.z-R.z)*DEPTH_TRUST)*BODY_TO_METRES/body.scale;
      this.released = separation > (this.released ? .23 : .32);
    }
    if (this.released) {
      this.handOffset=null;
      if(topLeft) R=null; else L=null;
      if(!L && !R) return null;
    }
    // A hand flickering in and out of view must not make the grip jump by half the hand separation: for up to 600 ms
    // keep the hidden hand at its last offset from the visible one (lower confidence, never invented beyond that).
    if (L && R) { this.handOffset = v3(R.x - L.x, R.y - L.y, R.z - L.z); this.handOffsetT = frame.timestamp; }
    else if (this.handOffset && frame.timestamp - this.handOffsetT < 600) {
      const o = this.handOffset;
      if (L && !R) R = { x: L.x + o.x, y: L.y + o.y, z: L.z + o.z, v: L.v * 0.8 };
      else if (R && !L) L = { x: R.x - o.x, y: R.y - o.y, z: R.z - o.z, v: R.v * 0.8 };
    }
    const hands = [L, R].filter(Boolean) as Lm[];
    const wsum = hands.reduce((s, h) => s + h.v, 0);
    const gripImg = v3(hands.reduce((s, h) => s + h.x * h.v, 0) / wsum, hands.reduce((s, h) => s + h.y * h.v, 0) / wsum, hands.reduce((s, h) => s + h.z * h.v, 0) / wsum);
    // Bat direction ~ forearm direction (elbow -> wrist) blended with the hand axis (wrist -> index knuckle).
    let dirImg = v3();
    for (const [e, w, i] of [[LM.lElbow, LM.lWrist, LM.lIndex], [LM.rElbow, LM.rWrist, LM.rIndex]] as const) {
      if(this.released && (w===LM.lWrist)!==topLeft) continue;
      const E = landmark(frame, e), W = landmark(frame, w), I = landmark(frame, i);
      if (W.v < MIN_VISIBILITY) continue;
      if (E.v >= MIN_VISIBILITY) dirImg = add(dirImg, norm(v3(W.x - E.x, W.y - E.y, (W.z - E.z) * DEPTH_TRUST)));
      if (I.v >= MIN_VISIBILITY) dirImg = add(dirImg, mul(norm(v3(I.x - W.x, I.y - W.y, (I.z - W.z) * DEPTH_TRUST)), 0.6));
    }
    const grip = toBody(body, gripImg);
    let dir: Vec3;
    if (len(dirImg) > 1e-6) {
      const d = norm(dirImg);
      dir = norm(v3(-d.x * body.handSign, -d.y, -d.z));
      this.lastDir = dir;
    } else dir = this.lastDir; // controlled fallback: hold the last orientation
    const t = frame.timestamp;
    const fg = this.gripF.filter(grip, t);
    const fd = norm(this.dirF.filter(dir, t));
    const tip = add(fg, mul(fd, BAT_LENGTH_T));
    let tipSpeed = 0;
    if (this.last && t > this.last.timestamp) {
      const lastTip = add(this.last.grip, mul(this.last.dir, BAT_LENGTH_T));
      tipSpeed = len(sub(tip, lastTip)) / ((t - this.last.timestamp) / 1000);
    }
    const confidence = Math.min(body.confidence, handsSeen === 2 ? 1 : 0.8);
    const s = body.scale;
    const imageTip = v3(gripImg.x - fd.x * BAT_LENGTH_T * s * body.handSign, gripImg.y - fd.y * BAT_LENGTH_T * s, gripImg.z);
    const pose: BatPose = { timestamp: t, grip: fg, dir: fd, confidence, trusted: confidence >= TRUST_MIN, imageGrip: gripImg, imageTip, yawDeg: body.yawDeg, tipSpeed, handsSeen };
    this.prev = this.last; this.last = pose;
    return pose;
  }

  /** Pose at render time `tMs`: bounded linear extrapolation (<= 50 ms) from the last two poses, otherwise held. */
  /**
   * Visible (render-rate) bat: exactly the latest tracked pose, i.e. the pose the physics collider uses (Stage 7: no
   * render smoothing or extrapolation). Measured on real-inference swing recordings: the latest pose was as close to
   * the real-time bat as a 30 ms ease (tip error median 17-26 vs 16-26 cm) and closer than the old 50 ms extrapolation
   * (23-30 cm); the ease left the drawn bat ~10 cm off the collider mid-swing.
   */
  sampleAt(_tMs: number): BatPose | null { return this.last; }
}

// ---------------------------------------------------------------------------------------------------------------
// Automatic calibration (no T-pose, no stance, no practice swing)

export const AUTO_CAL_MS = 800;
export const AUTO_CAL_POSES = 5;

export type CalibrationHint = 'step-in' | 'hands' | 'hold' | 'ready';

/**
 * Ready once the player has been visible (shoulders + at least one hand) for AUTO_CAL_MS with a stable scale.
 * Also learns the player's comfortable ("neutral") grip position, updated slowly during calm non-swing periods.
 */
export class AutoCalibration {
  private since = -Infinity;
  private count = 0;
  private scales: number[] = [];
  neutral: Vec3 | null = null;
  ready = false;
  progress = 0;
  hint: CalibrationHint = 'step-in';
  reset() { this.since = -Infinity; this.count = 0; this.scales = []; this.ready = false; this.progress = 0; this.hint = 'step-in'; }
  /** Full reset including the learned neutral grip (new player / new session). */
  forget() { this.reset(); this.neutral = null; }

  push(body: BodyFrame | null, pose: BatPose | null, opts: { swinging: boolean; frozen: boolean }): void {
    if (!body) { if (!this.ready) this.reset(); this.hint = 'step-in'; return; }
    if (!pose || body.handsVisible === 0) { if (!this.ready) this.reset(); this.hint = 'hands'; return; }
    if (!this.ready) {
      if (this.since === -Infinity) this.since = body.timestamp;
      this.count++;
      this.scales.push(body.scale); if (this.scales.length > 10) this.scales.shift();
      const mean = this.scales.reduce((s, x) => s + x, 0) / this.scales.length;
      const spread = Math.max(...this.scales) / Math.max(1e-6, Math.min(...this.scales));
      if (spread > 1.35) { this.since = body.timestamp; this.count = 1; this.scales = [body.scale]; }
      void mean;
      const held = body.timestamp - this.since;
      this.progress = clamp(Math.min(held / AUTO_CAL_MS, this.count / AUTO_CAL_POSES), 0, 1);
      this.hint = 'hold';
      if (this.progress >= 1) { this.ready = true; this.hint = 'ready'; this.neutral ??= { ...pose.grip }; }
    }
    // Baseline update: only calm, trusted, non-swing poses, and never while a delivery is live (frozen).
    if (this.ready && !opts.swinging && !opts.frozen && pose.trusted && pose.tipSpeed < 1.2) {
      const k = 0.04;
      this.neutral = this.neutral ? add(this.neutral, mul(sub(pose.grip, this.neutral), k)) : { ...pose.grip };
    }
  }
}

// ---------------------------------------------------------------------------------------------------------------
// World mapping (shared by rendering and physics so the bat you see is the bat that hits)

/** Camera bat control: Beginner (auto-hit, Playability V4), Easy (swing to hit) or Natural (physical contact only). */
export type ControlMode = 'beginner' | 'easy' | 'natural';
export interface BatWorld { grip: Vec3; tip: Vec3; dir: Vec3; trusted: boolean; timestamp: number }

/** World grip position when the player's hands are at their learned neutral position (right-hander; x mirrors). */
export const NEUTRAL_GRIP_WORLD = v3(-0.12, 0.95, 9.15);
/** Full movement preserves reach across assistance settings. Compact amplifies small movements. */
export const MODE_GAIN: Record<ControlMode, Record<MovementMode, number>> = {
  beginner: { compact: 1.7, full: 1 },
  easy: { compact: 1.7, full: 1 },
  natural: { compact: 1.25, full: 1.0 },
};

export function batToWorld(pose: BatPose, opts: { hand: Handedness; mode: ControlMode; movement: MovementMode; sensitivity?: number; neutral?: Vec3 | null }): BatWorld {
  const hs = opts.hand === 'left' ? -1 : 1;
  const gain = MODE_GAIN[opts.mode][opts.movement] * clamp(opts.sensitivity ?? 1, 0.6, 1.8);
  const n = opts.neutral ?? v3(0, -1, 0.5);
  const rel = sub(pose.grip, n);
  const K = BODY_TO_METRES * gain;
  // Keep the grip inside a plausible reach envelope around the batter (joint limits for the character).
  const gx = clamp(rel.x * K, -0.75, 0.85), gy = clamp(rel.y * K, -0.75, 1.0), gz = clamp(rel.z * K, -0.5, 0.6);
  // Root (Motion V3): the player's own movement through the play space, added after the reach clamp so the clamp
  // cannot cancel a step. Already in world axes (independent of batting hand), so no handedness flip here.
  const r = pose.root;
  const rx = r && Number.isFinite(r.x) ? r.x : 0, ry = r && Number.isFinite(r.y) ? r.y : 0, rz = r && Number.isFinite(r.z) ? r.z : 0;
  const grip = v3(NEUTRAL_GRIP_WORLD.x * hs + gx * hs + rx, Math.max(0.18, NEUTRAL_GRIP_WORLD.y + gy + ry), NEUTRAL_GRIP_WORLD.z - gz + rz);
  let dir = norm(v3(pose.dir.x * hs, pose.dir.y, -pose.dir.z));
  // The bat cannot go through the ground: tilt it toward horizontal (keeping the grip) so the toe stays above the turf.
  const minY = (0.02 - grip.y) / BAT_LENGTH_M;
  if (dir.y < minY) { const h = Math.hypot(dir.x, dir.z) || 1, k = Math.sqrt(Math.max(0, 1 - minY * minY)) / h; dir = v3(dir.x * k, minY, dir.z * k); }
  return { grip, tip: add(grip, mul(dir, BAT_LENGTH_M)), dir, trusted: pose.trusted, timestamp: pose.timestamp };
}
