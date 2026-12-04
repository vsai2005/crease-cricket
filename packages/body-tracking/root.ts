/**
 * Root-position estimator (Motion V3): where the player is standing in the physical play space, from one ordinary
 * camera. Independent of the body-relative bat coordinates (packages/bat-tracking), which stay unchanged.
 *
 * Pinhole model, image units = image heights (x multiplied by the aspect ratio, as in bat-tracking's `landmark`):
 *   a body at distance Z appears with s = f / Z image units per metre, f = 0.5 / tan(vfov / 2).
 * Cues
 *   - Depth (torso): Z_t = f * TORSO_M / torsoImage. torsoImage is the shoulder-mid to hip-mid length, corrected for
 *     leaning toward/away from the camera with MediaPipe's relative z (bounded). Turning (yaw) and knee-bend crouching
 *     do not change it, so a rotation or a crouch cannot read as a step.
 *   - Depth (ground, when the feet are visible and planted): the image height of planted ankles follows
 *     y = yh + K / Z (camera above the floor). yh (horizon) and K are learned online by regressing planted-ankle y on
 *     1 / Z_t over calm, upright frames; once the fit spans enough depth it is blended in. Leaning and crouching do not
 *     move planted feet, so this cue also resists bending.
 *   - Lateral: X = (x - cx) / s, exact for a pinhole camera whatever the distance (perspective-compensated).
 *   - Vertical (pelvis): Y = -(y - yh) / s relative to the reference: crouching lowers it; it does not change depth.
 * Output is relative to a reference set at calibration, then deadbanded, slew-limited and confidence-gated.
 * The assumed torso length (0.5 m) and field of view (50 deg vertical, typical webcam) set the metric scale: a different
 * camera or body size scales the estimate, it does not change its direction. These are ESTIMATES, not measurements.
 */
import type { PoseFrame } from '../motion-sdk/index.ts';
import { DEPTH_TRUST, landmark, MIN_VISIBILITY, type Vec3 } from '../bat-tracking/index.ts';
import { clamp, DepthGate, JointTrack, SlowChannel, type TorsoShape, type TrackState } from './track.ts';

export const TORSO_M = 0.5;
/** Ground-plane cue (planted-ankle height): OFF. Measured in Stage 6 on real inference: once feet were planted most of
 * the time (Stage 5.3 foot fix) the cue became active, and the front ankle's ~11.5 cm frame-to-frame jitter then drove
 * root depth (16.7 cm still-body spread) and height (0.35 m vertical spread on the moving clip). */
export const GROUND_CUE = false;
export const DEFAULT_VFOV_DEG = 50;
/** Correction for torso foreshortening from MediaPipe's relative z is limited to this factor (z is noisy). */
const MAX_LEAN_CORRECTION = 1.6;
/** Ground-cue fit: minimum depth span (m) and samples before it is trusted. */
const GROUND_MIN_SPAN = 0.25;
const GROUND_MIN_SAMPLES = 20;

export type RootCue = 'torso' | 'torso+ground' | 'hold';
export interface RootSample {
  t: number;
  /** Pelvis offset from the reference, camera frame metres: x = camera right, y = up, z = away from the camera. */
  pelvis: Vec3;
  /** Shoulder-midpoint offset from the reference (same frame). The tracked bat grip is relative to this point. */
  shoulders: Vec3;
  /** Estimated pelvis distance from the camera (m) and current image scale (image units per metre). */
  distance: number;
  scale: number;
  /** Image scale from the FILTERED distance (deadbanded): stable while the player stands still. */
  stableScale: number;
  confidence: number;
  state: TrackState;
  cue: RootCue;
  /** True while the player is close to an edge of the camera view (gentle warning). */
  nearEdge: boolean;
  edge: 'left' | 'right' | 'top' | 'bottom' | 'near' | 'far' | null;
  calibrated: boolean;
  /** Ground-plane estimate: learned image horizon (null = not learned yet; a level camera is assumed). */
  horizon: number | null;
}

/** Raw per-frame measurement. Vertical positions are kept as image values (hy, ty) and converted with the CURRENT
 * horizon for both the live frame and the reference, so learning the horizon later cannot shift the height. */
interface Raw { x: number; hy: number; ty: number; z: number; sx: number; sz: number; s: number; conf: number; cue: RootCue; poseChanging?: boolean; shape?: TorsoShape }

export class RootEstimator {
  private readonly f: number;
  private ref: Raw | null = null;
  private refFrames: Raw[] = [];
  private px = new SlowChannel(1.0, 0.8, 0.012, 3.0);
  private py = new SlowChannel(1.0, 0.8, 0.012, 2.0);
  // Depth: sticky 10 cm deadband. Real MediaPipe torso-length noise on a still body was +/-5 % of distance (about
  // +/-0.17 m at 3.2 m) and a 3 cm backlash deadband let the batter shuffle by 20 cm.
  // Stage 5.3: depth is evidence-gated (DepthGate), replacing the sticky 10 cm deadband that real noise exceeded.
  private pz = new DepthGate(2.5);
  // Shoulder channels drive the bat offset: the deadband keeps a stationary player's bat identical to Motion V2
  // (measured: 8 mm deadband let 1.2 cm of landmark noise through; 15 mm holds it under 1 cm).
  // The shoulders are pelvis + a separately filtered LEAN vector (shoulder midpoint minus pelvis, relative to the
  // reference). Filtering shoulders and pelvis independently let one channel's deadband release without the other,
  // and the bat (which follows the shoulders) jumped by the difference: measured 25 cm of depth spread on a still body.
  private sx = new SlowChannel(1.4, 0.8, 0.015, 4.0);
  private sy = new SlowChannel(1.4, 0.8, 0.015, 4.0);
  private sz = new SlowChannel(0.8, 0.5, 0.06, 3.0, true);
  private track = new JointTrack<Raw>();
  private fit: { u: number; y: number }[] = [];
  /** Last raw distances: a median of 5 rejects spikes (measured on real MediaPipe output from a rendered avatar:
   * frame-to-frame distance change median 7 cm, p90 35 cm) at the cost of about two frames of depth lag. */
  private zs: number[] = [];
  /** Same spike filter for the shoulder-vs-hip relative depth (MediaPipe z), which also moves the bat. */
  private dzs: number[] = [];
  /** Torso shape (image lean angle, shoulder-width / torso ratio) of the previous frame, for the pose-change gate. */
  private shape: { t: number; lean: number; ratio: number } | null = null;
  /** Torso shape changing faster than this (rad/s, ratio/s) means "pose changing": depth updates pause. */
  static readonly POSE_RATE = { lean: 0.6, ratio: 0.8 };
  /** Raw camera model of the current frame (null when the body was not measured this frame). */
  private cur: { s: number; hz: number; hm: Vec3; a: number } | null = null;
  private horizon: { yh: number; K: number } | null = null;
  last: RootSample | null = null;
  /** Frozen while a delivery is live: the reference never moves mid-ball. */
  frozen = false;

  constructor(vfovDeg = DEFAULT_VFOV_DEG) { this.f = 0.5 / Math.tan(vfovDeg * Math.PI / 360); }

  reset() {
    this.ref = null; this.refFrames = []; this.fit = []; this.zs = []; this.dzs = []; this.shape = null; this.horizon = null; this.last = null; this.track.reset();
    for (const c of [this.px, this.py, this.pz, this.sx, this.sy, this.sz]) c.reset();
  }
  /** Re-centre: the player's current position becomes the reference (no character jump: outputs snap to 0). */
  recenter() { this.ref = null; this.refFrames = []; }
  get calibrated() { return this.ref !== null; }
  get groundFit() { return this.horizon; }

  /**
   * @param planted which ankles are planted (from FootTracker); enables the ground cue.
   * @param stepping a tracked foot is moving (from FootTracker): evidence that depth may really be changing.
   */
  update(frame: PoseFrame, planted: [boolean, boolean] = [false, false], stepping = false, hold = false): RootSample | null {
    const t = frame.timestamp;
    this.cur = null;
    const raw = this.measure(frame, planted);
    const held = this.track.update(raw, raw?.conf ?? 0, t);
    if (!held) return this.last = null;
    if (!this.ref) {
      if (!raw) return this.last = null;
      this.refFrames.push(raw);
      // Reference from the MEDIAN of the first 12 frames: a mean of 8 let start-up transients put the reference off by
      // ~20 cm on real inference, corrected once ~0.5 s later (a visible jump right after calibration).
      if (this.refFrames.length < 12) return this.last = null;
      const avg = (k: keyof Raw) => { const v = this.refFrames.map(r => r[k] as number).sort((a, b) => a - b); return v[v.length >> 1]; };
      this.ref = { x: avg('x'), hy: avg('hy'), ty: avg('ty'), z: avg('z'), sx: avg('sx'), sz: avg('sz'), s: avg('s'), conf: 1, cue: 'torso' };
      for (const c of [this.px, this.py, this.pz, this.sx, this.sy, this.sz]) c.snap(0, t);
    }
    const r = this.ref, live = raw ?? held;
    const tracked = this.track.state === 'tracked';
    const yh = this.horizon?.yh ?? 0.5;
    const yOf = (q: Raw) => -(q.hy - yh) / q.s, syOf = (q: Raw) => yOf(q) - q.ty / q.s;
    // While estimated / unavailable the last reliable position is held (no prediction); 'lost' keeps it too, flagged.
    const pelvis = tracked
      ? { x: this.px.update(live.x - r.x, t), y: this.py.update(yOf(live) - yOf(r), t), z: this.pz.update(live.z - r.z, t, stepping, hold || !!raw?.poseChanging, raw?.shape) }
      : { x: this.px.value, y: this.py.value, z: this.pz.value };
    const lean = tracked
      ? { x: this.sx.update((live.sx - live.x) - (r.sx - r.x), t), y: this.sy.update((syOf(live) - yOf(live)) - (syOf(r) - yOf(r)), t), z: this.sz.update((live.sz - live.z) - (r.sz - r.z), t) }
      : { x: this.sx.value, y: this.sy.value, z: this.sz.value };
    const shoulders = { x: pelvis.x + lean.x, y: pelvis.y + lean.y, z: pelvis.z + lean.z };
    const edge = this.edgeOf(frame, live);
    return this.last = {
      t, pelvis, shoulders, distance: live.z, scale: live.s, stableScale: this.f / Math.max(0.3, r.z + pelvis.z), confidence: this.track.confidence, state: this.track.state,
      cue: tracked ? live.cue : 'hold', nearEdge: edge !== null, edge, calibrated: true, horizon: this.horizon?.yh ?? null,
    };
  }

  private measure(frame: PoseFrame, planted: [boolean, boolean]): Raw | null {
    if (!frame.landmarks || frame.landmarks.length < 33 * 4) return null;
    const ls = landmark(frame, 11), rs = landmark(frame, 12), lh = landmark(frame, 23), rh = landmark(frame, 24);
    if (ls.v < MIN_VISIBILITY || rs.v < MIN_VISIBILITY || lh.v < MIN_VISIBILITY || rh.v < MIN_VISIBILITY) return null;
    const a = frame.aspectRatio > 0 ? frame.aspectRatio : 4 / 3;
    const sm = { x: (ls.x + rs.x) / 2, y: (ls.y + rs.y) / 2, z: (ls.z + rs.z) / 2 };
    const hm = { x: (lh.x + rh.x) / 2, y: (lh.y + rh.y) / 2, z: (lh.z + rh.z) / 2 };
    const l2 = Math.hypot(sm.x - hm.x, sm.y - hm.y);
    if (!(l2 > 0.02)) return null;
    // Relative depth of the shoulders (MediaPipe z, image units at the hip distance), bounded: it is noisy.
    const dz = clamp(sm.z - hm.z, -0.9 * l2, 0.9 * l2);
    // Perspective-correct torso vector in hip-distance image units: a point dz nearer appears (1 + dz / f) times
    // further from the image centre, so undo that before measuring (otherwise a lean toward the camera reads as a step).
    const k = 1 + dz / this.f;
    const cx = 0.5 * a, cy = 0.5;
    const tx = (sm.x - cx) * k - (hm.x - cx), ty = (sm.y - cy) * k - (hm.y - cy);
    const torsoImg = Math.min(Math.hypot(tx, ty, dz), l2 * MAX_LEAN_CORRECTION);
    const zTorso = this.f * TORSO_M / torsoImg;
    // Ground cue from planted, visible ankles.
    const la = landmark(frame, 27), ra = landmark(frame, 28);
    const feet = [planted[0] && la.v >= 0.6 ? la.y : NaN, planted[1] && ra.v >= 0.6 ? ra.y : NaN].filter(Number.isFinite);
    const upright = Math.abs(sm.x - hm.x) < 0.2 * l2 && Math.abs(dz) < 0.25 * l2;
    let z = zTorso, cue: RootCue = 'torso';
    if (feet.length && GROUND_CUE) {
      const fy = feet.reduce((s, y) => s + y, 0) / feet.length;
      if (upright && !this.frozen) this.learnGround(1 / zTorso, fy);
      const g = this.horizon;
      if (g && fy - g.yh > 0.05) { const zg = g.K / (fy - g.yh); if (zg > 0.5 && zg < 8) { z = 0.65 * zg + 0.35 * zTorso; cue = 'torso+ground'; } }
    }
    this.zs.push(z); if (this.zs.length > 5) this.zs.shift();
    z = [...this.zs].sort((p, q) => p - q)[Math.floor(this.zs.length / 2)];
    const s = this.f / z;
    const x = (hm.x - 0.5 * a) / s;
    // Shoulder midpoint: pelvis plus the measured torso vector (image xy / s; depth from relative z, bounded).
    this.dzs.push(dz); if (this.dzs.length > 5) this.dzs.shift();
    const dzm = [...this.dzs].sort((p, q) => p - q)[Math.floor(this.dzs.length / 2)];
    const sx = x + tx / s, sz = z + dzm / s * DEPTH_TRUST;
    const conf = Math.min(ls.v, rs.v, lh.v, rh.v);
    this.cur = { s, hz: z, hm: { x: hm.x, y: hm.y, z: hm.z }, a };
    // Pose-change gate: torso lean angle in the image and shoulder width relative to torso length. A translation keeps
    // both (it only scales the body); a swing, bend or turn changes them quickly.
    const lean = Math.atan2(sm.x - hm.x, hm.y - sm.y), ratio = Math.hypot(ls.x - rs.x, ls.y - rs.y) / l2;
    let poseChanging = false;
    if (this.shape && frame.timestamp > this.shape.t) {
      const dt = (frame.timestamp - this.shape.t) / 1000;
      poseChanging = Math.abs(lean - this.shape.lean) / dt > RootEstimator.POSE_RATE.lean || Math.abs(ratio - this.shape.ratio) / dt > RootEstimator.POSE_RATE.ratio;
    }
    this.shape = { t: frame.timestamp, lean, ratio };
    return { x, hy: hm.y, ty, z, sx, sz, s, conf, cue, poseChanging, shape: { lean, ratio } };
  }

  /**
   * Map an image landmark of THIS frame (aspect-scaled x, y; MediaPipe relative z) to camera-frame metres relative to
   * the reference pelvis, with the same raw camera model as the root (no filter lag), so a body point and the root are
   * in one consistent frame. Depth uses the relative z down-weighted by `depthTrust` and bounded. Null if unmeasured.
   */
  toCamera(p: { x: number; y: number; z: number }, depthTrust = 0.6): Vec3 | null {
    const c = this.cur, r = this.ref;
    if (!c || !r) return null;
    const yh = this.horizon?.yh ?? 0.5;
    const refY = -(r.hy - yh) / r.s;
    return { x: (p.x - 0.5 * c.a) / c.s - r.x, y: -(p.y - yh) / c.s - refY, z: c.hz + clamp((p.z - c.hm.z) / c.s * depthTrust, -0.7, 0.7) - r.z };
  }

  private learnGround(u: number, y: number) {
    this.fit.push({ u, y }); if (this.fit.length > 90) this.fit.shift();
    if (this.fit.length < GROUND_MIN_SAMPLES) return;
    const n = this.fit.length, mu = this.fit.reduce((s, p) => s + p.u, 0) / n, my = this.fit.reduce((s, p) => s + p.y, 0) / n;
    let suu = 0, suy = 0, umin = Infinity, umax = -Infinity;
    for (const p of this.fit) { suu += (p.u - mu) ** 2; suy += (p.u - mu) * (p.y - my); umin = Math.min(umin, p.u); umax = Math.max(umax, p.u); }
    // Require a real spread of distances (1/Z span) before trusting the fit.
    if (!(suu > 0) || 1 / umin - 1 / umax < GROUND_MIN_SPAN) return;
    const K = suy / suu, yh = my - K * mu;
    if (K > 0.05 && yh > -0.5 && yh < 0.9) this.horizon = { yh, K };
  }

  private edgeOf(frame: PoseFrame, r: Raw): RootSample['edge'] {
    const a = frame.aspectRatio > 0 ? frame.aspectRatio : 4 / 3;
    const ids = [11, 12, 23, 24, 0];
    let minX = Infinity, maxX = -Infinity, minY = Infinity;
    for (const id of ids) { const p = landmark(frame, id); if (p.v < 0.3) continue; minX = Math.min(minX, p.x / a); maxX = Math.max(maxX, p.x / a); minY = Math.min(minY, p.y); }
    if (minX < 0.06) return 'left';
    if (maxX > 0.94) return 'right';
    if (minY < 0.03) return 'top';
    const la = landmark(frame, 27), ra = landmark(frame, 28);
    if ((la.v > 0.3 && la.y > 0.98) || (ra.v > 0.3 && ra.y > 0.98)) return 'bottom';
    if (this.ref && r.z < this.ref.z - 1.2) return 'near';
    if (this.ref && r.z > this.ref.z + 1.5) return 'far';
    return null;
  }
}
