/**
 * Full-body orientation estimates for retargeting (Motion V3), from the same pose landmarks used for the bat (no extra
 * inference). Angles are in degrees in the camera frame unless stated: yaw 0 = facing the camera, -90 = facing the
 * camera's left (a right-handed batter side-on, front shoulder toward the camera/bowler).
 *
 *   hips / shoulders yaw: from the hip / shoulder line (image x / scale and MediaPipe relative z, which gives the
 *     sign when the body is side-on). Twist = shoulders - hips, limited to +/-60.
 *   lean: torso vector (perspective-corrected) split along the hips' forward and left directions.
 *   head: yaw from the ear line (or eye line), pitch from nose vs ear midpoint, roll from the ear line tilt; all
 *     relative to the shoulders and to a learned neutral, then limited (yaw +/-80, pitch -40..50, roll +/-35).
 * Head turning never changes the body yaw (they are separate channels) and never moves the gameplay camera.
 */
import type { PoseFrame } from '../motion-sdk/index.ts';
import { landmark, MIN_VISIBILITY, type Vec3 } from '../bat-tracking/index.ts';
import { clamp, JointTrack, SlowChannel, type TrackState } from './track.ts';

export const LIMITS = {
  twist: 60, leanFwd: [-25, 65] as const, leanSide: [-35, 35] as const,
  headYaw: 80, headPitch: [-40, 50] as const, headRoll: 35,
};

export interface Orientation {
  hipsYaw: number; shouldersYaw: number; twist: number;
  leanFwd: number; leanSide: number;
  head: { yaw: number; pitch: number; roll: number; state: TrackState; confidence: number };
  state: TrackState; confidence: number;
}

const R2D = 180 / Math.PI;
/** Wrap to (-180, 180]. */
export const wrapDeg = (a: number) => { let x = ((a + 180) % 360 + 360) % 360 - 180; if (x === -180) x = 180; return x; };

/** Yaw of a body whose LEFT-side point is `l` and right-side point is `r` (camera frame metres x, z). */
export function lineYaw(l: { x: number; z: number }, r: { x: number; z: number }) { return Math.atan2(l.z - r.z, l.x - r.x) * R2D; }

/** Continuous yaw channel: unwraps across +/-180 before smoothing so a turn through the back cannot spin. */
class YawChannel {
  private c: SlowChannel;
  private last: number | null = null;
  constructor(cut: number, beta: number, db: number, rate: number) { this.c = new SlowChannel(cut, beta, db, rate); }
  reset() { this.c.reset(); this.last = null; }
  get value() { return this.last === null ? 0 : wrapDeg(this.c.value); }
  update(a: number, t: number) {
    const prev = this.c.value;
    const un = this.last === null ? a : prev + wrapDeg(a - prev);
    this.last = a;
    return wrapDeg(this.c.update(un, t));
  }
}

export class OrientationEstimator {
  private hips = new YawChannel(1.2, 0.5, 2, 400);
  private shoulders = new YawChannel(1.6, 0.6, 2, 500);
  private fwd = new SlowChannel(1.2, 0.5, 1.5, 250);
  private side = new SlowChannel(1.2, 0.5, 1.5, 250);
  private hYaw = new SlowChannel(1.4, 0.6, 2, 500);
  private hPitch = new SlowChannel(1.4, 0.6, 2, 300);
  private hRoll = new SlowChannel(1.4, 0.6, 2, 300);
  private headTrack = new JointTrack<{ yaw: number; pitch: number; roll: number }>();
  private bodyTrack = new JointTrack<number>();
  private neutral: { pitch: number; roll: number; n: number } = { pitch: 0, roll: 0, n: 0 };
  last: Orientation | null = null;
  reset() {
    for (const c of [this.hips, this.shoulders, this.fwd, this.side, this.hYaw, this.hPitch, this.hRoll]) c.reset();
    this.headTrack.reset(); this.bodyTrack.reset(); this.neutral = { pitch: 0, roll: 0, n: 0 }; this.last = null;
  }

  /** @param scale image units per metre (from the root estimator) */
  update(frame: PoseFrame, scale: number | null): Orientation | null {
    const t = frame.timestamp;
    if (!scale || !(scale > 0) || !frame.landmarks || frame.landmarks.length < 33 * 4) return this.hold(t);
    const L = (id: number) => landmark(frame, id);
    const ls = L(11), rs = L(12), lh = L(23), rh = L(24);
    const m = (p: { x: number; y: number; z: number }) => ({ x: p.x / scale, y: -p.y / scale, z: p.z / scale });
    const bodyOk = ls.v >= MIN_VISIBILITY && rs.v >= MIN_VISIBILITY && lh.v >= MIN_VISIBILITY && rh.v >= MIN_VISIBILITY;
    this.bodyTrack.update(bodyOk ? 1 : null, bodyOk ? Math.min(ls.v, rs.v, lh.v, rh.v) : 0, t);
    if (!bodyOk) return this.hold(t);
    const S = [m(ls), m(rs)], Hh = [m(lh), m(rh)];
    const hipsYaw = this.hips.update(lineYaw(Hh[0], Hh[1]), t);
    let shouldersYaw = this.shoulders.update(lineYaw(S[0], S[1]), t);
    const twist = clamp(wrapDeg(shouldersYaw - hipsYaw), -LIMITS.twist, LIMITS.twist);
    shouldersYaw = wrapDeg(hipsYaw + twist);
    // Torso vector (shoulder mid - hip mid), metres, y up.
    const sm = { x: (S[0].x + S[1].x) / 2, y: (S[0].y + S[1].y) / 2, z: (S[0].z + S[1].z) / 2 };
    const hm = { x: (Hh[0].x + Hh[1].x) / 2, y: (Hh[0].y + Hh[1].y) / 2, z: (Hh[0].z + Hh[1].z) / 2 };
    const u = { x: sm.x - hm.x, y: sm.y - hm.y, z: sm.z - hm.z };
    const psi = hipsYaw / R2D;
    const fwdC = u.x * Math.sin(psi) - u.z * Math.cos(psi), leftC = u.x * Math.cos(psi) + u.z * Math.sin(psi);
    const leanFwd = clamp(this.fwd.update(Math.atan2(fwdC, Math.max(1e-3, u.y)) * R2D, t), LIMITS.leanFwd[0], LIMITS.leanFwd[1]);
    const leanSide = clamp(this.side.update(Math.atan2(leftC, Math.max(1e-3, u.y)) * R2D, t), LIMITS.leanSide[0], LIMITS.leanSide[1]);
    // Head.
    const head = this.headAngles(frame, scale, shouldersYaw);
    const hv = this.headTrack.update(head, head ? 0.9 : 0, t);
    let hy = this.hYaw.value, hp = this.hPitch.value, hr = this.hRoll.value;
    if (head && this.headTrack.state === 'tracked') {
      if (this.neutral.n < 15 && Math.abs(head.yaw) < 25) { const n = ++this.neutral.n; this.neutral.pitch += (head.pitch - this.neutral.pitch) / n; this.neutral.roll += (head.roll - this.neutral.roll) / n; }
      hy = this.hYaw.update(head.yaw, t); hp = this.hPitch.update(head.pitch - this.neutral.pitch, t); hr = this.hRoll.update(head.roll - this.neutral.roll, t);
    } else if (!hv || this.headTrack.state === 'lost') { hy = this.hYaw.update(0, t); hp = this.hPitch.update(0, t); hr = this.hRoll.update(0, t); }
    const o: Orientation = {
      hipsYaw, shouldersYaw, twist, leanFwd, leanSide,
      head: { yaw: clamp(hy, -LIMITS.headYaw, LIMITS.headYaw), pitch: clamp(hp, LIMITS.headPitch[0], LIMITS.headPitch[1]), roll: clamp(hr, -LIMITS.headRoll, LIMITS.headRoll), state: this.headTrack.state, confidence: this.headTrack.confidence },
      state: 'tracked', confidence: this.bodyTrack.confidence,
    };
    return this.last = o;
  }

  private hold(t: number): Orientation | null {
    this.bodyTrack.update(null, 0, t);
    if (!this.last) return null;
    return this.last = { ...this.last, state: this.bodyTrack.state, confidence: this.bodyTrack.confidence };
  }

  /** Head angles relative to the shoulders (yaw) and absolute (pitch, roll), or null when the head is not reliable. */
  private headAngles(frame: PoseFrame, scale: number, shouldersYaw: number): { yaw: number; pitch: number; roll: number } | null {
    const L = (id: number) => landmark(frame, id);
    const m = (p: { x: number; y: number; z: number }) => ({ x: p.x / scale, y: -p.y / scale, z: p.z / scale });
    const nose = L(0), le = L(7), re = L(8), ley = L(2), rey = L(5);
    if (nose.v < MIN_VISIBILITY) return null;
    let pair: [ReturnType<typeof m>, ReturnType<typeof m>] | null = null;
    if (le.v >= MIN_VISIBILITY && re.v >= MIN_VISIBILITY) pair = [m(le), m(re)];
    else if (ley.v >= MIN_VISIBILITY && rey.v >= MIN_VISIBILITY) pair = [m(ley), m(rey)];
    if (!pair) return null;
    const [l, r] = pair, n = m(nose);
    const yaw = wrapDeg(lineYaw(l, r) - shouldersYaw);
    const mid = { x: (l.x + r.x) / 2, y: (l.y + r.y) / 2, z: (l.z + r.z) / 2 };
    const fwdLen = Math.hypot(n.x - mid.x, n.z - mid.z);
    const pitch = Math.atan2(-(n.y - mid.y), Math.max(1e-3, fwdLen)) * R2D;
    const roll = Math.atan2(-(l.y - r.y), Math.max(1e-3, Math.hypot(l.x - r.x, l.z - r.z))) * R2D;
    return { yaw, pitch, roll };
  }
}

/** Vector helper re-export for callers. */
export type { Vec3 };
