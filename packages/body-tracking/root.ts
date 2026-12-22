/**
 * Root-position estimator (Motion V3): where the player is standing in the physical play space, from one ordinary
 * camera. Independent of the body-relative bat coordinates (packages/bat-tracking), which stay unchanged.
 *
 * Pinhole model, image units = image heights (x multiplied by the aspect ratio, as in bat-tracking's `landmark`):
 *   a body at distance Z appears with s = f / Z image units per metre, f = 0.5 / tan(vfov / 2).
 * Torso length estimates optical depth. A stable foot contact supplies an independent ground-ray estimate.
 * Calibration uses the torso and both legs to estimate camera pitch when they agree. All positions are then
 * expressed along camera-right, level-up and level-forward axes. The assumed torso length and FOV still set
 * the approximate metric scale.
 */
import type { PoseFrame } from '../motion-sdk/index.ts';
import { DEPTH_TRUST, landmark, MIN_VISIBILITY, type Vec3 } from '../bat-tracking/index.ts';
import { BodyDepth, clamp, DepthGate, JointTrack, SlowChannel, type TorsoShape, type TrackState } from './track.ts';

/** Landmarks used by the whole-body depth fit: nose, ears, shoulders, hips, knees, ankles (not the swinging arms). */
const BODY_IDS = [0, 7, 8, 11, 12, 23, 24, 25, 26, 27, 28] as const;

/**
 * Mirror plan phase 2: distance of the body from the camera from ALL visible core joints, not only the torso length.
 * MediaPipe's world landmarks are a metric 3D skeleton (hip-centred, camera-aligned); a 2D similarity fit (scale +
 * in-plane rotation, Procrustes) of the image landmarks to that skeleton gives image units per metre, s, and the
 * distance is f / s. Bending, crouching and turning change both point sets alike, so the fit is far steadier than the
 * torso length (measured on real inference: still body ~2.5 cm spread vs ~+/-10 cm). Returns NaN when unavailable.
 */
export function bodyDistance(frame: PoseFrame, f: number): number {
  const L = frame.landmarks, W = frame.world, a = frame.aspectRatio > 0 ? frame.aspectRatio : 4 / 3;
  if (!W || W.length < 33 * 3 || !L || L.length < 33 * 4) return NaN;
  const ids = BODY_IDS.filter(i => L[i * 4 + 3] >= 0.5 && Number.isFinite(W[i * 3]) && Number.isFinite(W[i * 3 + 1]));
  if (ids.length < 6 || !ids.some(i => i === 23 || i === 24) || !ids.some(i => i === 11 || i === 12)) return NaN;
  // Weak perspective (no per-joint depth correction): correcting with MediaPipe's per-joint world z was measured on real
  // inference to raise the still-body noise from 2.5 to 4.1 cm sd (7-12 cm drawn drift) without removing the swing bias;
  // smoothing that z (0.3-1 s) did not help. Cost: a forward lean toward the camera reads a few cm nearer.
  const n = ids.length;
  let px = 0, py = 0, wx = 0, wy = 0;
  for (const i of ids) { px += L[i * 4] * a; py += L[i * 4 + 1]; wx += W[i * 3]; wy += W[i * 3 + 1]; }
  px /= n; py /= n; wx /= n; wy /= n;
  let dot = 0, cross = 0, ww = 0;
  for (const i of ids) {
    const ix = L[i * 4] * a - px, iy = L[i * 4 + 1] - py, bx = W[i * 3] - wx, by = W[i * 3 + 1] - wy;
    dot += ix * bx + iy * by; cross += ix * by - iy * bx; ww += bx * bx + by * by;
  }
  if (!(ww > 0.05)) return NaN; // a skeleton under ~0.2 m across is not a usable fit
  const s = Math.hypot(dot, cross) / ww;
  return s > 0 ? f / s : NaN;
}

export const TORSO_M = 0.5;
export const DEFAULT_VFOV_DEG = 50;
const MAX_LEAN_CORRECTION = 1.6;
const MAX_PITCH = 34 * Math.PI / 180;
const PITCH_AGREEMENT = 7 * Math.PI / 180;
const PITCH_SPREAD = 6 * Math.PI / 180;
const CONTACTS = [[31, 29, 27], [32, 30, 28]] as const;
type ContactReading = { id: number; y: number; opticalZ: number };
type GroundAnchor = { id: number; ray: number; distance: number; heights: number[] };
const median = (values: number[]) => values.sort((a, b) => a - b)[values.length >> 1];

export type RootCue = 'body' | 'torso' | 'torso+ground' | 'hold';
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
interface Raw { x: number; hy: number; ty: number; z: number; sx: number; sz: number; s: number; conf: number; pitch?: number; poseChanging?: boolean;
  /** Body mode: no whole-body fit this frame (z is the last good median; depth holds, x / y still follow). */
  noDepth?: boolean; shape?: TorsoShape; contacts?: ContactReading[];
  /** Ground-contact image height of the feet (5-frame median): NaN while the contact point is unsteady, undefined when no
   * foot is in view (hidden, or below the bottom of the image). */
  fy: number | undefined }

/** Ground-cue depth relative to the reference; keeps "no foot in view" (undefined) apart from "unsteady" (NaN). */
const footRel = (z: number | undefined, ref: number) => (z === undefined ? undefined : z - ref);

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
  /** Whole-body depth channel (used when the pose engine supplies world landmarks; decided on the first measurement). */
  private bz = new BodyDepth();
  private bodyCue: boolean | null = null;
  /** Body-mode frames without a fit before the reference exists; after BODY_GIVE_UP of them the torso cue is used. */
  private bodyMisses = 0;
  static readonly BODY_GIVE_UP = 30;
  /** The depth rule that decided the last update (diagnostics). */
  get depthBranch() { return this.bodyCue ? this.bz.branch : this.pz.branch; }
  // Shoulder channels drive the bat offset: the deadband keeps a stationary player's bat identical to Motion V2
  // (measured: 8 mm deadband let 1.2 cm of landmark noise through; 15 mm holds it under 1 cm).
  // The shoulders are pelvis + a separately filtered LEAN vector (shoulder midpoint minus pelvis, relative to the
  // reference). Filtering shoulders and pelvis independently let one channel's deadband release without the other,
  // and the bat (which follows the shoulders) jumped by the difference: measured 25 cm of depth spread on a still body.
  private sx = new SlowChannel(1.4, 0.8, 0.015, 4.0);
  private sy = new SlowChannel(1.4, 0.8, 0.015, 4.0);
  private sz = new SlowChannel(0.8, 0.5, 0.06, 3.0, true);
  private track = new JointTrack<Raw>();
  /** Last raw distances: a median of 5 rejects spikes (measured on real MediaPipe output from a rendered avatar:
   * frame-to-frame distance change median 7 cm, p90 35 cm) at the cost of about two frames of depth lag. */
  private zs: number[] = [];
  /** Ground-contact heights (planted feet) for the 5-frame median of the second depth cue. */
  private fys: number[] = [];
  /** Ground-contact reference: image height and torso depth when it was taken (null until a planted foot was seen). */
  private groundAnchors: GroundAnchor[] = [];
  private footRef: { fy: number; z: number } | null = null;
  /** Same spike filter for the shoulder-vs-hip relative depth (MediaPipe z), which also moves the bat. */
  private dzs: number[] = [];
  // At high frame rates, differentiating consecutive noisy landmarks can hold depth indefinitely.
  // Measure shape change over at least one 30 Hz interval when history permits.
  private shapes: (TorsoShape & { t: number })[] = [];
  /** Torso shape changing faster than this (rad/s, ratio/s) means "pose changing": depth updates pause. */
  static readonly POSE_RATE = { lean: 0.6, ratio: 0.8 };
  /** Raw camera model of the current frame (null when the body was not measured this frame). */
  private cur: { s: number; hz: number; hm: Vec3; a: number } | null = null;
  private sinPitch = 0;
  private cosPitch = 1;
  private pitchCalibrated = false;
  last: RootSample | null = null;
  /** Frozen while a delivery is live: the reference never moves mid-ball. */
  frozen = false;

  constructor(vfovDeg = DEFAULT_VFOV_DEG) { this.f = 0.5 / Math.tan(vfovDeg * Math.PI / 360); }

  reset() {
    this.ref = null; this.refFrames = []; this.zs = []; this.fys = []; this.groundAnchors = []; this.footRef = null; this.dzs = []; this.shapes = []; this.cur = null; this.setPitch([]); this.last = null; this.track.reset();
    for (const c of [this.px, this.py, this.pz, this.sx, this.sy, this.sz]) c.reset();
    this.bz.reset(); this.bodyCue = null; this.bodyMisses = 0;
  }
  /** Re-centre: the player's current position becomes the reference (no character jump: outputs snap to 0). */
  recenter() {
    this.ref = null; this.refFrames = []; this.groundAnchors = []; this.footRef = null;
    this.zs = []; this.dzs = []; this.fys = []; this.shapes = []; this.setPitch([]);
  }
  get calibrated() { return this.ref !== null; }
  get hasCameraPitch() { return this.pitchCalibrated && this.cur !== null; }
  private get horizon() { return this.pitchCalibrated ? 0.5 - this.f * this.sinPitch / this.cosPitch : null; }
  get groundFit() {
    const yh = this.horizon;
    if (yh === null) return null;
    const anchor = this.groundAnchors[0];
    const height = anchor ? anchor.distance / anchor.ray : this.footRef ? this.footRef.z / this.groundRay(this.footRef.fy) : null;
    return height === null ? null : { yh, K: this.f * height / this.cosPitch };
  }

  /**
   * The planted flags are supplied by existing callers. The ground cue checks contact steadiness directly.
   * @param stepping a tracked foot is moving (from FootTracker): evidence that depth may really be changing.
   */
  update(frame: PoseFrame, _planted: [boolean, boolean] = [false, false], stepping = false, hold = false): RootSample | null {
    const t = frame.timestamp;
    this.cur = null;
    const raw = this.measure(frame);
    const held = this.track.update(raw, raw?.conf ?? 0, t);
    if (!held) return this.last = null;
    if (!this.ref) {
      if (!raw) return this.last = null;
      // The reference is a standing pose: frames during a swing or a quick pose change are not used (a reference taken
      // mid-swing biased the torso cue by ~10 cm on a recorded clip).
      if (!hold && !raw.poseChanging && !raw.noDepth) this.refFrames.push(raw);
      // Reference from the MEDIAN of the first 12 frames: a mean of 8 let start-up transients put the reference off by
      // ~20 cm on real inference, corrected once ~0.5 s later (a visible jump right after calibration).
      if (this.refFrames.length < 12) return this.last = null;
      this.setPitch(this.refFrames.flatMap(q => q.pitch === undefined ? [] : [q.pitch]));
      const mid = (k: 'x' | 'hy' | 'ty' | 'z' | 'sx' | 'sz' | 's') => median(this.refFrames.map(q => q[k]));
      this.ref = { x: mid('x'), hy: mid('hy'), ty: mid('ty'), z: mid('z'), sx: mid('sx'), sz: mid('sz'), s: mid('s'), conf: 1, fy: NaN };
      const fys = this.refFrames.map(q => q.fy).filter((v): v is number => v !== undefined && Number.isFinite(v));
      const refY = this.opticalY(this.ref);
      this.footRef = fys.length >= 6 ? { fy: median(fys), z: this.levelZ(refY, this.ref.z) } : null;
      this.calibrateContacts();
      this.refFrames = [];
      for (const c of [this.px, this.py, this.pz, this.sx, this.sy, this.sz]) c.snap(0, t);
      this.bz.snap(0, t);
    }
    const r = this.ref, live = raw ?? held;
    const tracked = this.track.state === 'tracked';
    const liveY = this.opticalY(live), refY = this.opticalY(r);
    const zRef = this.levelZ(refY, r.z);
    const ground = footRel(this.footDepth(frame, raw, zRef), zRef);
    const pelvis = tracked
      ? {
        x: this.px.update(live.x - r.x, t),
        y: this.py.update(this.levelY(liveY - refY, live.z - r.z), t),
        z: this.bodyCue
          ? this.bz.update(this.levelZ(liveY, live.z) - zRef, t, hold || !!raw?.poseChanging || !!raw?.noDepth)
          : this.pz.update(this.levelZ(liveY, live.z) - zRef, t, stepping, hold || !!raw?.poseChanging, raw?.shape, ground),
      }
      : { x: this.px.value, y: this.py.value, z: this.bodyCue ? this.bz.value : this.pz.value };
    const torsoY = -live.ty / live.s + r.ty / r.s;
    const torsoZ = (live.sz - live.z) - (r.sz - r.z);
    const lean = tracked
      ? {
        x: this.sx.update((live.sx - live.x) - (r.sx - r.x), t),
        y: this.sy.update(this.levelY(torsoY, torsoZ), t),
        z: this.sz.update(this.levelZ(torsoY, torsoZ) * DEPTH_TRUST, t),
      }
      : { x: this.sx.value, y: this.sy.value, z: this.sz.value };
    const shoulders = { x: pelvis.x + lean.x, y: pelvis.y + lean.y, z: pelvis.z + lean.z };
    const edge = this.edgeOf(frame, live);
    return this.last = {
      t, pelvis, shoulders, distance: live.z, scale: live.s, stableScale: this.f / Math.max(0.3, r.z + this.cosPitch * pelvis.z - this.sinPitch * pelvis.y), confidence: this.track.confidence, state: this.track.state,
      cue: !tracked ? 'hold' : this.bodyCue ? 'body' : Number.isFinite(ground) ? 'torso+ground' : 'torso',
      nearEdge: edge !== null, edge, calibrated: true, horizon: this.horizon,
    };
  }

  private opticalY(q: Raw) { return (0.5 - q.hy) / q.s; }
  private levelY(y: number, z: number) { return y * this.cosPitch - z * this.sinPitch; }
  private levelZ(y: number, z: number) { return y * this.sinPitch + z * this.cosPitch; }
  /** Apply the calibrated orientation even when the current frame has no reliable pelvis depth. */
  toLevelVector(p: Vec3): Vec3 { return { x: p.x, y: this.levelY(p.y, p.z), z: this.levelZ(p.y, p.z) }; }

  private setPitch(samples: number[]) {
    const mid = median(samples);
    this.pitchCalibrated = samples.length >= 8 && samples.at(-3)! - samples[2] < PITCH_SPREAD;
    const pitch = this.pitchCalibrated ? mid : 0;
    this.sinPitch = Math.sin(pitch);
    this.cosPitch = Math.cos(pitch);
  }

  /**
   * Height of the camera above the floor cancels in the ratio of the two ground-ray intersections.
   * Intersect in level coordinates: dividing by image height offset alone overstates a step when the camera tilts.
   */
  private groundRay(y: number): number {
    const v = (0.5 - y) / this.f;
    const down = this.sinPitch - v * this.cosPitch;
    return down > 0.04 ? (this.cosPitch + v * this.sinPitch) / down : NaN;
  }

  private calibrateContacts() {
    if (!this.pitchCalibrated) return;
    for (const shoe of CONTACTS) {
      for (const id of shoe) {
        const points = this.refFrames.flatMap(q => q.contacts?.filter(p => p.id === id) ?? []);
        if (points.length < 8) continue;
        const y = median(points.map(p => p.y));
        const z = median(points.map(p => p.opticalZ));
        const ray = this.groundRay(y);
        if (!Number.isFinite(ray)) continue;
        const distance = this.levelZ((0.5 - y) * z / this.f, z);
        if (!Number.isFinite(distance) || distance <= 0) continue;
        this.groundAnchors.push({ id, ray, distance, heights: [y] });
        break;
      }
    }
  }

  private footDepth(frame: PoseFrame, raw: Raw | null, refZ: number): number | undefined {
    if (raw && this.groundAnchors.length) {
      let visible = false, sum = 0, count = 0;
      for (const anchor of this.groundAnchors) {
        const p = landmark(frame, anchor.id), ray = this.groundRay(p.y);
        if (p.v < 0.6 || p.y >= 0.985 || !Number.isFinite(ray)) { anchor.heights.length = 0; continue; }
        visible = true;
        const y = anchor.heights;
        y.push(p.y); if (y.length > 3) y.shift();
        if (y.length < 2 || Math.max(...y) - Math.min(...y) > 0.025) continue;
        const stable = y.length === 2 ? (y[0] + y[1]) / 2 : median([...y]);
        sum += anchor.distance * (this.groundRay(stable) / anchor.ray - 1);
        count++;
      }
      return count ? refZ + sum / count : visible ? NaN : undefined;
    }
    if (!raw || raw.fy === undefined) return undefined;
    const ray = this.groundRay(raw.fy);
    if (!Number.isFinite(ray)) return NaN;
    if (!this.footRef) {
      if (this.ref && !this.frozen) this.footRef = { fy: raw.fy, z: refZ + (this.bodyCue ? this.bz.value : this.pz.value) };
      return NaN;
    }
    return this.footRef.z * ray / this.groundRay(this.footRef.fy);
  }

  /** Check the torso's apparent up against a confident support leg, or the midpoint of both legs. */
  private measurePitch(frame: PoseFrame, hip: Vec3, torsoX: number, torsoY: number, torsoZ: number): number | undefined {
    if (!(torsoY > 0) || Math.abs(torsoX) > 0.23 * torsoY) return;
    const left = landmark(frame, 27), right = landmark(frame, 28);
    const usable = (p: typeof left) => p.v >= 0.7 && p.y > 0 && p.y < 0.995;
    const leftOk = usable(left), rightOk = usable(right);
    if (!leftOk && !rightOk) return;
    const y = (p: typeof left) => (0.5 - p.y) * (1 + (p.z - hip.z) / this.f);
    let legY: number, legZ: number, tolerance = PITCH_AGREEMENT;
    if (leftOk && rightOk) {
      legY = 0.5 - hip.y - (y(left) + y(right)) / 2;
      legZ = hip.z - (left.z + right.z) / 2;
    } else {
      const support = leftOk ? left : right;
      const joint = landmark(frame, leftOk ? 23 : 24);
      if (Math.min(support.v, joint.v) < 0.8) return;
      legY = y(joint) - y(support);
      legZ = joint.z - support.z;
      tolerance *= 0.6;
    }
    if (legY < 0.45 * torsoY || Math.hypot(legY, legZ) < 1.3 * Math.hypot(torsoY, torsoZ)) return;
    const torso = Math.atan2(-torsoZ, torsoY), legs = Math.atan2(-legZ, legY);
    if (Math.abs(torso) <= MAX_PITCH && Math.abs(torso - legs) < tolerance) return (torso + legs) / 2;
  }

  private measure(frame: PoseFrame): Raw | null {
    if (!frame.landmarks || frame.landmarks.length < 33 * 4) return null;
    const ls = landmark(frame, 11), rs = landmark(frame, 12), lh = landmark(frame, 23), rh = landmark(frame, 24);
    if (ls.v < MIN_VISIBILITY || rs.v < MIN_VISIBILITY || lh.v < MIN_VISIBILITY || rh.v < MIN_VISIBILITY
      || ![ls.z, rs.z, lh.z, rh.z].every(Number.isFinite)) return null;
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
    const zBody = bodyDistance(frame, this.f);
    // The cue is chosen by CAPABILITY (the engine supplies world landmarks), not by the first fit: a player who starts
    // close to the laptop with the legs out of view must not lock the whole session onto the torso cue.
    if (this.bodyCue === null) this.bodyCue = !!frame.world && frame.world.length >= 33 * 3;
    // Body mode without a fit this frame (legs hidden...): keep the last body median for scale and hold depth; never mix
    // the cues (they differ by ~10 % in absolute scale).
    let noDepth = this.bodyCue && !Number.isFinite(zBody);
    if (noDepth && !this.ref && ++this.bodyMisses >= RootEstimator.BODY_GIVE_UP) { this.bodyCue = false; this.zs = []; this.refFrames = []; noDepth = false; }
    if (noDepth && !this.zs.length) return null;
    // Body cue: median of 3 (it is steady; less lag). Torso cue: median of 5 (spikes).
    if (!noDepth) { this.zs.push(this.bodyCue ? zBody : zTorso); if (this.zs.length > (this.bodyCue ? 3 : 5)) this.zs.shift(); }
    const z = median([...this.zs]);
    const s = this.f / z;
    const x = (hm.x - 0.5 * a) / s;
    // Shoulder midpoint: pelvis plus the measured torso vector (image xy / s; depth from relative z, bounded).
    this.dzs.push(dz); if (this.dzs.length > 5) this.dzs.shift();
    const dzm = [...this.dzs].sort((p, q) => p - q)[Math.floor(this.dzs.length / 2)];
    const sx = x + tx / s, sz = z + dzm / s;
    const conf = Math.min(ls.v, rs.v, lh.v, rh.v);
    this.cur = { s, hz: z, hm: { x: hm.x, y: hm.y, z: hm.z }, a };
    // Pose-change gate: torso lean angle in the image and shoulder width relative to torso length. A translation keeps
    // both (it only scales the body); a swing, bend or turn changes them quickly.
    const lean = Math.atan2(sm.x - hm.x, hm.y - sm.y), ratio = Math.hypot(ls.x - rs.x, ls.y - rs.y) / l2;
    let poseChanging = false;
    const t = frame.timestamp;
    if (this.shapes.length && t <= this.shapes[this.shapes.length-1].t) this.shapes = [];
    while (this.shapes.length > 1 && t - this.shapes[1].t >= 33) this.shapes.shift();
    const prior = this.shapes[0];
    if (prior) {
      const dt = (t - prior.t) / 1000;
      poseChanging = Math.abs(lean - prior.lean) / dt > RootEstimator.POSE_RATE.lean || Math.abs(ratio - prior.ratio) / dt > RootEstimator.POSE_RATE.ratio;
    }
    this.shapes.push({ t, lean, ratio });
    // Ground contact: lowest visible point (ankle, heel, toe) of either foot (the nearer foot). Whether it is planted is
    // decided by its own steadiness below, not the foot tracker's plant state: that re-plants only after a dwell, which
    // delayed the return from a 20 cm step by 2.7 s (0.96 s without it), with no false movement on still recordings.
    let fy = NaN;
    const pitch = this.ref ? undefined : this.measurePitch(frame, hm, tx, -ty, dz);
    const horizon = this.horizon ?? 0.5 - this.f * Math.tan(pitch ?? 0);
    if (!this.groundAnchors.length) for (const id of [27, 28, 29, 30, 31, 32]) {
      const q = landmark(frame, id);
      if (q.v >= 0.5 && q.y > horizon + 0.05 && q.y < 0.985 && !(q.y <= fy)) fy = q.y;
    }
    if (Number.isFinite(fy)) { this.fys.push(fy); if (this.fys.length > 5) this.fys.shift(); } else this.fys = [];
    const footInView = Number.isFinite(fy);
    // Usable only while the contact point is steady: a foot near the frame edge, half hidden or swapping between ankle,
    // heel and toe jumps by several cm of image height (measured on the moving clip: 0.55-0.89 between frames).
    const fyMed = this.fys.length >= 3 && Math.max(...this.fys) - Math.min(...this.fys) < 0.03 ? [...this.fys].sort((p, q) => p - q)[this.fys.length >> 1] : NaN;
    const contacts = pitch === undefined ? undefined : CONTACTS.flatMap(shoe => shoe.flatMap(id => {
      const q = landmark(frame, id);
      return q.v >= 0.7 && q.y > horizon + 0.05 && q.y < 0.96 ? [{ id, y: q.y, opticalZ: z + (q.z - hm.z) / s }] : [];
    }));
    return { x, hy: hm.y, ty, z, sx, sz, s, conf, contacts, pitch, poseChanging, noDepth, shape: { lean, ratio }, fy: footInView ? fyMed : undefined };
  }

  /**
   * Map a landmark in the current frame into the same leveled axes as the pelvis. Trust relative depth
   * only for the joint offset. Absolute depth comes from the shared camera model.
   */
  toCamera(p: { x: number; y: number; z: number }, depthTrust = 0.6): Vec3 | null {
    const c = this.cur, r = this.ref;
    if (!c || !r || !Number.isFinite(p.x) || !Number.isFinite(p.y) || !Number.isFinite(p.z)) return null;
    const ry = this.opticalY(r), hipY = (0.5 - c.hm.y) / c.s;
    const dz = clamp((p.z - c.hm.z) / c.s, -1.2, 1.2);
    const z = c.hz + dz;
    const y = (0.5 - p.y) * (this.pitchCalibrated ? z / this.f : 1 / c.s);
    const hipZ = this.levelZ(hipY, c.hz);
    const x = this.pitchCalibrated ? (p.x - 0.5 * c.a) * z / this.f : (p.x - 0.5 * c.a) / c.s;
    return {
      x: x - r.x,
      y: this.levelY(y, z) - this.levelY(ry, r.z),
      z: hipZ + clamp((this.levelZ(y, z) - hipZ) * depthTrust, -0.7, 0.7) - this.levelZ(ry, r.z),
    };
  }

  private edgeOf(frame: PoseFrame, r: Raw): RootSample['edge'] {
    const a = frame.aspectRatio > 0 ? frame.aspectRatio : 4 / 3;
    // In portrait framing a side-on batter can lose both wrists before the torso approaches the edge.
    const ids = [11, 12, 15, 16, 23, 24, 0];
    let minX = Infinity, maxX = -Infinity, minY = Infinity;
    for (const id of ids) { const p = landmark(frame, id); if (p.v < 0.3) continue; minX = Math.min(minX, p.x / a); maxX = Math.max(maxX, p.x / a); minY = Math.min(minY, p.y); }
    // Warn while the outside fingers are visible. Give wrists and fingers
    // a little extra clearance in the narrower portrait view.
    const clearance = a < 1 ? .10 : .075;
    for (const id of [15,16,17,18,19,20]) {
      const p = landmark(frame,id);
      if (p.v < MIN_VISIBILITY) continue;
      minX = Math.min(minX,p.x/a);
      maxX = Math.max(maxX,p.x/a);
      if (p.x/a < clearance) return 'left';
      if (p.x/a > 1-clearance) return 'right';
      if (p.y < .05) return 'top';
      if (p.y > .95) return 'bottom';
    }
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
