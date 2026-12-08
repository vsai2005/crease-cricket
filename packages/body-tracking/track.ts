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
  private moving = false;
  /**
   * @param sticky Sticky deadband (for noisy channels such as monocular depth): the output holds while the filtered
   *   input stays within +/-deadband, then follows it fully (no lasting lag offset) until it settles within a quarter
   *   of the deadband. The default backlash deadband trails real movement by the deadband.
   */
  constructor(minCutoff: number, beta: number, private deadband: number, private maxRate: number, private sticky = false) { this.f = new OneEuro(minCutoff, beta); }
  reset() { this.f.reset(); this.out = null; this.t = -Infinity; this.moving = false; }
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
    if (this.sticky) {
      if (!this.moving && Math.abs(x - this.out) > this.deadband) this.moving = true;
      // Settle only when caught up AND the input has stopped changing (otherwise a step stops part-way).
      if (this.moving) { target = x; if (Math.abs(x - this.out) < this.deadband * 0.25 && Math.abs(this.f.derivative) < this.deadband) this.moving = false; }
    } else if (x > this.out + this.deadband) target = x - this.deadband;
    else if (x < this.out - this.deadband) target = x + this.deadband;
    const step = this.maxRate * dt;
    this.out += Math.max(-step, Math.min(step, target - this.out));
    return this.out;
  }
}

export const clamp = (x: number, a: number, b: number) => Math.min(b, Math.max(a, x));

/** Torso shape signature: image lean angle (rad) and shoulder-width / torso-length ratio. */
export interface TorsoShape { lean: number; ratio: number }

/**
 * Stage 5.3 evidence-gated depth. Monocular depth (torso image length) is noisy and pose-dependent. Measured on real
 * MediaPipe output of a rendered avatar: a still body's 5-frame-median distance had sd 6.2 cm and wandered slowly by
 * about +/-10 cm; a straight-drive swing and its held follow-through read as a 0.24-0.37 m step. So depth only moves on
 * evidence of a real translation:
 *   - a sustained change: the 0.5 s median differs from the output by more than MIN_STEP (fixed 15 cm) for at least
 *     LARGE_PERSIST_MS (300 ms), AND
 *   - like-for-like pose: the torso shape matches the shape when the depth was last settled (a translation only scales
 *     the body; a swing, bend or follow-through changes the shape), AND the shape is not changing quickly.
 * Rejected rules (measured): following persistent 5 cm offsets followed the slow wander (12.7 cm still spread);
 * foot-stepping evidence was kept open by the hidden back foot of a side-on batter (17-21 cm). Without visible feet,
 * depth changes below ~MIN_STEP are not reproduced (documented limit).
 */
export class DepthGate {
  static readonly MIN_STEP = 0.15;
  static readonly SHAPE_TOL = { lean: 0.15, ratio: 0.25 };
  static readonly LARGE_PERSIST_MS = 300;
  static readonly LONG_STEP = 0.08;
  private recentHist: { t: number; z: number }[] = [];
  private longHist: { t: number; z: number }[] = [];
  private noiseHist: { t: number; r: number }[] = [];
  private out: number | null = null;
  private moving = false;
  private lastEvidence = -Infinity;
  private lastT = -Infinity;
  private lastPoseChange = -Infinity;
  private settledShape: TorsoShape | null = null;
  private medians: { t: number; m: number }[] = [];
  private largeSince = -Infinity;
  /** Second, independent cue (ground contact, see RootEstimator), last 0.5 s. */
  private footHist: { t: number; z: number; torso: number }[] = [];
  private fusedSince = -Infinity;
  private fusedTarget = 0;
  private lastFootT = -Infinity;
  private lastNoiseUpdate = -Infinity;
  private fusedMove = false;
  sigma = 0;
  /** Which rule decided the last update (diagnostics: tools/v3trace.mjs). */
  branch = '';
  constructor(private maxRate = 2.5) {}
  reset() { this.lastFootT = -Infinity; this.lastNoiseUpdate = -Infinity; this.footHist = []; this.fusedSince = -Infinity; this.fusedMove = false; this.recentHist = []; this.longHist = []; this.noiseHist = []; this.out = null; this.moving = false; this.lastEvidence = -Infinity; this.lastT = -Infinity; this.lastPoseChange = -Infinity; this.settledShape = null; this.medians = []; this.largeSince = -Infinity; this.sigma = 0; }
  get value() { return this.out ?? 0; }
  get isMoving() { return this.moving; }
  snap(z: number, tMs: number) { this.reset(); this.recentHist = [{ t: tMs, z }]; this.out = z; this.lastT = tMs; }
  /** Fused (two-cue) step: both cues beyond these (m) in the same direction, their mean beyond FUSED_STEP, for
   * FUSED_PERSIST_MS. Measured on real inference (still / 10-20 cm step clips). */
  static readonly FOOT_GRACE_MS = 3000;
  /** Two estimates of the same depth further apart than this (m) mean the ground cue misread (a foot at the frame edge,
   * a mis-detected toe): measured +0.4 to +1.9 m ground readings against -0.1 to -0.4 m on the torso. Not used. */
  static readonly CUE_AGREE = 0.35;
  static readonly FUSED = { torso: 0.055, foot: 0.05, step: 0.07, persistMs: 120, footWeight: 0.78, windowMs: 280 };
  /**
   * @param foot optional second depth cue (same units and reference as `z`): NaN while unsteady this frame, undefined
   *   when not in view. Without it the gate behaves exactly as in Stage 5.3 (torso cue only, 15 cm step threshold).
   */
  update(z: number, tMs: number, stepping: boolean, poseChanging = false, shape?: TorsoShape, foot?: number): number {
    if (!Number.isFinite(z)) return this.value;
    if (poseChanging) this.lastPoseChange = tMs;
    const poseSettling = tMs - this.lastPoseChange < 400;
    const med = (v: number[]) => { const q = [...v].sort((a, b) => a - b); return q[q.length >> 1]; };
    if (!poseSettling) { this.recentHist.push({ t: tMs, z }); this.longHist.push({ t: tMs, z }); if (foot !== undefined && Number.isFinite(foot) && Math.abs(foot - z) < DepthGate.CUE_AGREE) this.footHist.push({ t: tMs, z: foot, torso: z }); }
    while (this.longHist.length > 1 && tMs - this.longHist[0].t > 1000) this.longHist.shift();
    while (this.recentHist.length > 1 && tMs - this.recentHist[0].t > 500) this.recentHist.shift();
    while (this.footHist.length && tMs - this.footHist[0].t > DepthGate.FUSED.windowMs) this.footHist.shift();
    this.branch = 'init';
    if (this.out === null) { if (this.recentHist.length) { this.out = med(this.recentHist.map(h => h.z)); this.settledShape = shape ?? null; } this.lastT = tMs; return this.value; }
    const dt = Math.min(0.05, Math.max(0, (tMs - this.lastT) / 1000)); this.lastT = tMs;
    // Decisions need a real median: after a hold (swing / pose change) the 0.5 s window refills first. With only 1-2
    // samples the "median" is a single noisy reading (measured: 19.7 cm false moves on a still body).
    if (poseSettling || this.recentHist.length < 4) { this.branch = poseSettling ? 'pose-hold' : 'refill'; return this.out; }
    const recent = med(this.recentHist.map(h => h.z));
    this.medians.push({ t: tMs, m: recent }); while (this.medians.length > 1 && tMs - this.medians[0].t > 300) this.medians.shift();
    const medianStill = this.medians.length >= 2 && Math.max(...this.medians.map(x => x.m)) - Math.min(...this.medians.map(x => x.m)) < 0.02;
    const sameShape = !shape || !this.settledShape
      || (Math.abs(shape.lean - this.settledShape.lean) < DepthGate.SHAPE_TOL.lean && Math.abs(shape.ratio - this.settledShape.ratio) < DepthGate.SHAPE_TOL.ratio);
    if (!this.moving) {
      // sigma (robust residual spread, last 6 s) is reported for diagnostics only. Adaptive thresholds were tried and
      // rejected: every variant was contaminated on real inference (a step's own ramp, swing frames between holds),
      // inflating sigma to 0.11-0.37 m and blocking real steps; frame-difference sigma underestimated the slow wander.
      this.noiseHist.push({ t: tMs, r: z - this.out });
      while (this.noiseHist.length > 1 && tMs - this.noiseHist[0].t > 6000) this.noiseHist.shift();
      if (this.noiseHist.length >= 8 && tMs - this.lastNoiseUpdate >= 250) {
        this.lastNoiseUpdate = tMs;
        const rs = this.noiseHist.map(n => n.r), m = med(rs);
        this.sigma = 1.4826 * med(rs.map(v => Math.abs(v - m)));
      }
      if (shape && sameShape && this.settledShape) this.settledShape = { lean: this.settledShape.lean * 0.97 + shape.lean * 0.03, ratio: this.settledShape.ratio * 0.97 + shape.ratio * 0.03 };
    }
    // Two-cue path. Both cues are offsets from the same calibration, so each is an estimate of the depth offset. A step
    // is accepted when both moved away from the output the same way for FUSED.persistMs. Neither cue's slow wander alone
    // can move it (measured on a still body: the two cues never agreed by more than 3.2 cm; the torso cue alone wandered
    // 13-15 cm). The step size comes mostly from the ground cue (FUSED.footWeight): it is geometric, while the torso
    // length also changes with posture (measured: a 20 cm step read 20 cm on the ground cue, 25-34 cm on the torso).
    const footOk = this.footHist.length >= 2 && tMs - this.footHist.at(-1)!.t < 180;
    if (footOk) this.lastFootT = tMs;
    // No foot in view at all (hidden, or below the image after stepping toward the camera): the torso rule applies at
    // once; the grace below is only for a briefly unsteady contact point.
    if (foot === undefined) this.lastFootT = -Infinity;
    const recentF = footOk ? med(this.footHist.map(h => h.z)) : NaN;
    if (footOk && !this.moving) {
      const torso = med(this.footHist.map(h => h.torso));
      const w = DepthGate.FUSED.footWeight, fused = w * recentF + (1 - w) * torso;
      const eT = torso - this.out, eF = recentF - this.out, eU = fused - this.out;
      const agree = Math.sign(eT) === Math.sign(eF) && Math.abs(eT) > DepthGate.FUSED.torso && Math.abs(eF) > DepthGate.FUSED.foot && Math.abs(eU) > DepthGate.FUSED.step;
      if (this.fusedMove) this.fusedTarget = fused;
      if (agree && sameShape) { if (this.fusedSince === -Infinity) this.fusedSince = tMs; } else this.fusedSince = -Infinity;
      if (!this.fusedMove && this.fusedSince !== -Infinity && tMs - this.fusedSince >= DepthGate.FUSED.persistMs) { this.fusedMove = true; this.lastEvidence = tMs; this.fusedSince = -Infinity; }
      if (this.fusedMove) {
        const step = this.maxRate * dt;
        this.out += Math.max(-step, Math.min(step, fused - this.out));
        this.fusedTarget = fused;
        if ((Math.abs(fused - this.out) < 0.02 && medianStill) || tMs - this.lastEvidence > 2500) { this.fusedMove = false; if (shape) this.settledShape = { ...shape }; this.noiseHist = []; }
      }
      this.branch = this.fusedMove ? 'fused-move' : agree ? (sameShape ? 'fused-wait' : 'fused-shape') : 'fused-idle';
      return this.out;
    }
    this.fusedSince = -Infinity;
    if (this.fusedMove) {
      // The second cue dropped out mid-move: finish at its last two-cue target (the torso alone overstates steps).
      const step = this.maxRate * dt;
      this.out += Math.max(-step, Math.min(step, this.fusedTarget - this.out));
      if (Math.abs(this.fusedTarget - this.out) < 0.005 || tMs - this.lastEvidence > 2500) this.fusedMove = false;
      this.branch = 'fused-finish';
      return this.out;
    }
    // The second cue is briefly missing (a foot re-planting after a step, a frame or two of occlusion): wait for it rather
    // than fall back to the torso cue alone, which overstated a 20 cm step as 45 cm in that gap. The torso-only rule
    // below is for setups where the feet are not seen at all.
    if (tMs - this.lastFootT < DepthGate.FOOT_GRACE_MS) { this.branch = foot === undefined ? 'foot-grace' : Number.isFinite(foot) ? 'foot-disagree' : 'foot-unsteady'; return this.out; }
    // The change must PERSIST for LARGE_PERSIST_MS: on a still body a single 0.5 s median excursion once exceeded the
    // threshold (14 cm false move); a real step persists.
    // The slow (1.0 s) median must also have moved by LONG_STEP: real-inference depth wanders ~+/-10 cm on a still body,
    // so an output held at one extreme of the wander saw 0.5 s excursions above MIN_STEP (16.7 cm still spread, Stage 6).
    const longMed = this.longHist.length >= 6 ? med(this.longHist.map(h => h.z)) : recent;
    const large = Math.abs(recent - this.out) > DepthGate.MIN_STEP && Math.abs(longMed - this.out) > DepthGate.LONG_STEP;
    if (large && sameShape) { if (this.largeSince === -Infinity) this.largeSince = tMs; } else this.largeSince = -Infinity;
    const persistent = this.largeSince !== -Infinity && tMs - this.largeSince >= DepthGate.LARGE_PERSIST_MS;
    if (!this.moving && (stepping || persistent) && sameShape) { this.moving = true; this.lastEvidence = tMs; this.largeSince = -Infinity; }
    if (this.moving) {
      // Once a step is recognised, follow the robust median until within 3 cm AND the median itself has stopped moving
      // (sigma only decides the START: it may include the slow ramp before recognition, and the 0.5 s median lags
      // mid-step; either made earlier versions stop 8-10 cm short), at most 2.5 s.
      const step = this.maxRate * dt;
      this.out += Math.max(-step, Math.min(step, recent - this.out));
      if ((Math.abs(recent - this.out) < 0.03 && medianStill) || tMs - this.lastEvidence > 2500) {
        this.moving = false; if (shape) this.settledShape = { ...shape }; this.noiseHist = [];
      }
    }
    this.branch = this.moving ? 'torso-move' : large ? (sameShape ? 'torso-wait' : 'torso-shape') : 'torso-idle';
    return this.out;
  }
}

/**
 * Mirror plan phase 2: depth from the WHOLE-BODY cue (see bodyDistance in root.ts). Measured on real MediaPipe output
 * of the rendered avatar: still body 5-frame spread ~2.5 cm (torso cue: slow +/-10 cm wander), a 0.5 m dolly read
 * 0.52 m. So a short sticky deadband replaces the evidence gate: any step larger than DEADBAND is followed 1:1 and
 * fully (no lag offset). Depth still holds while the pose changes quickly (a swing reads ~20 cm nearer) and for
 * SETTLE_MS after it.
 */
export class BodyDepth {
  static readonly DEADBAND = 0.06;
  static readonly SETTLE_MS = 250;
  private ch = new SlowChannel(1.5, 0.8, BodyDepth.DEADBAND, 3.0, true);
  private lastHold = -Infinity;
  branch = '';
  reset() { this.ch.reset(); this.lastHold = -Infinity; this.branch = ''; }
  get value() { return this.ch.value; }
  snap(z: number, tMs: number) { this.ch.snap(z, tMs); this.lastHold = -Infinity; }
  update(z: number, tMs: number, hold: boolean): number {
    if (hold) { this.lastHold = tMs; this.branch = 'body-hold'; return this.value; }
    if (tMs - this.lastHold < BodyDepth.SETTLE_MS) { this.branch = 'body-settle'; return this.value; }
    this.branch = 'body';
    return this.ch.update(z, tMs);
  }
}
