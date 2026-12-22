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
import type { RootEstimator } from './root.ts';
import { clamp, HOLD_LOST_MS, JointTrack, SlowChannel, type TrackState } from './track.ts';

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

type HeadAngles = Pick<Orientation['head'], 'yaw' | 'roll' | 'confidence'> & {pitch:number|null};
const neutralHead = () => ({ pitch:0, roll:0, n:0, start:-Infinity });

export class OrientationEstimator {
  private hips = new YawChannel(1.2, 0.5, 2, 400);
  private shoulders = new YawChannel(1.6, 0.6, 2, 500);
  private fwd = new SlowChannel(1.2, 0.5, 1.5, 250);
  private side = new SlowChannel(1.2, 0.5, 1.5, 250);
  private hYaw = new SlowChannel(1.4, 0.6, 2, 500);
  private hPitch = new SlowChannel(1.4, 0.6, 2, 300);
  private hRoll = new SlowChannel(1.4, 0.6, 2, 300);
  private headTrack = new JointTrack<HeadAngles>();
  private bodyTrack = new JointTrack<number>();
  private neutral = neutralHead();
  private lastPitch = -Infinity;
  last: Orientation | null = null;
  reset() {
    for (const c of [this.hips, this.shoulders, this.fwd, this.side, this.hYaw, this.hPitch, this.hRoll]) c.reset();
    this.headTrack.reset(); this.bodyTrack.reset(); this.neutral = neutralHead(); this.lastPitch = -Infinity; this.last = null;
  }

  /** Use the leveled root projection when calibrated, with the existing image-relative fallback. */
  update(frame: PoseFrame, scale: number | null, root?: RootEstimator): Orientation | null {
    const t = frame.timestamp;
    if (!scale || !(scale > 0) || frame.landmarks.length < 33 * 4) return this.hold(t);
    const L = (id: number) => landmark(frame, id);
    const ls = L(11), rs = L(12), lh = L(23), rh = L(24);
    const m = (p: Vec3): Vec3 => {
      const measured = root?.hasCameraPitch ? root.toCamera(p, 1) : null;
      if (measured) return measured;
      const fallback = { x: p.x / scale, y: -p.y / scale, z: p.z / scale };
      return root ? root.toLevelVector(fallback) : fallback;
    };
    const shouldersOk = ls.v >= MIN_VISIBILITY && rs.v >= MIN_VISIBILITY;
    const bodyOk = shouldersOk && lh.v >= MIN_VISIBILITY && rh.v >= MIN_VISIBILITY;
    if (!bodyOk) {
      if (!shouldersOk || !this.last) return this.hold(t);
      // Keep the last pelvis and lean when hips leave the frame. Visible shoulders
      // can still twist, so the head must be measured against their current angle.
      const hipsYaw = this.last.hipsYaw;
      const turn = this.shoulders.update(lineYaw(m(ls), m(rs)), t);
      const twist = clamp(wrapDeg(turn - hipsYaw), -LIMITS.twist, LIMITS.twist);
      const shouldersYaw = wrapDeg(hipsYaw + twist);
      this.last = { ...this.last, shouldersYaw, twist };
      return this.hold(t, this.headAngles(frame, m, shouldersYaw));
    }
    this.bodyTrack.update(1, Math.min(ls.v, rs.v, lh.v, rh.v), t);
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
    return this.last = {
      hipsYaw, shouldersYaw, twist, leanFwd, leanSide,
      head: this.updateHead(this.headAngles(frame, m, shouldersYaw), t),
      state: 'tracked', confidence: this.bodyTrack.confidence,
    };
  }

  private hold(t: number, head: HeadAngles | null = null): Orientation | null {
    this.bodyTrack.update(null, 0, t);
    if (!this.last) return null;
    return this.last = { ...this.last, head: this.updateHead(head, t), state: this.bodyTrack.state, confidence: this.bodyTrack.confidence };
  }

  private updateHead(head: HeadAngles | null, t: number): Orientation['head'] {
    const sample = this.headTrack.update(head, head?.confidence ?? 0, t);
    let hy = this.hYaw.value, hp = this.hPitch.value, hr = this.hRoll.value;
    if (head) {
      // Bound calibration by elapsed time as well as samples. A slow camera
      // should not learn the first intentional nod as the resting position.
      const ref = this.neutral;
      if (head.pitch !== null && head.confidence >= .65 && Math.abs(head.yaw) < 25 &&
          (ref.n === 0 || (ref.n < 15 && t-ref.start < 500 &&
            Math.abs(head.pitch-ref.pitch) < 6 && Math.abs(head.roll-ref.roll) < 6))) {
        if (!ref.n) ref.start = t;
        const n = ++this.neutral.n;
        this.neutral.pitch += (head.pitch - this.neutral.pitch) / n;
        this.neutral.roll += (head.roll - this.neutral.roll) / n;
      }
      hy = this.hYaw.update(head.yaw, t);
      if (head.pitch !== null) {
        this.lastPitch = t;
        hp = this.hPitch.update(head.pitch - this.neutral.pitch, t);
      } else if (t-this.lastPitch >= HOLD_LOST_MS) hp = this.hPitch.update(0,t);
      hr = this.hRoll.update(head.roll - this.neutral.roll, t);
    } else if (!sample || this.headTrack.state === 'lost') {
      hy = this.hYaw.update(0, t); hp = this.hPitch.update(0, t); hr = this.hRoll.update(0, t);
    }
    return { yaw: clamp(hy, -LIMITS.headYaw, LIMITS.headYaw), pitch: clamp(hp, LIMITS.headPitch[0], LIMITS.headPitch[1]),
      roll: clamp(hr, -LIMITS.headRoll, LIMITS.headRoll), state: this.headTrack.state, confidence: this.headTrack.confidence };
  }

  private headAngles(frame: PoseFrame, project: (p: Vec3) => Vec3, shouldersYaw: number): HeadAngles | null {
    const L = (id: number) => landmark(frame, id);
    const nose = L(0), le = L(7), re = L(8), ley = L(2), rey = L(5);
    if (nose.v < MIN_VISIBILITY) return null;
    const usable = (p: ReturnType<typeof L>) => p.v >= MIN_VISIBILITY &&
      Number.isFinite(p.x) && Number.isFinite(p.y) && Number.isFinite(p.z);
    const ears = usable(le) && usable(re);
    const pair = ears ? [le, re] : [ley, rey];
    if (!usable(nose) || !pair.every(usable)) return null;
    const confidence = Math.min(nose.v, pair[0].v, pair[1].v);
    if (confidence < MIN_VISIBILITY) return null;
    const [l, r] = pair.map(project), n = project(nose);
    const yaw = wrapDeg(lineYaw(l, r) - shouldersYaw);
    const mid = { x: (l.x + r.x) / 2, y: (l.y + r.y) / 2, z: (l.z + r.z) / 2 };
    const fwdLen = Math.hypot(n.x - mid.x, n.z - mid.z);
    // The eyes are much closer to the nose than the ears. They give yaw
    // and roll but using their midpoint for pitch creates a false downward nod.
    const pitch = ears && fwdLen > .025 ? Math.atan2(-(n.y - mid.y), fwdLen) * R2D : null;
    const roll = Math.atan2(-(l.y - r.y), Math.max(1e-3, Math.hypot(l.x - r.x, l.z - r.z))) * R2D;
    return { yaw, pitch, roll, confidence };
  }
}

interface BodyProjection {
  t: number;
  x: number; y: number;
  ux: number; uy: number;
  length: number;
  arms: number[];
}

/**
 * Detect a coherent image translation, scale or roll with quiet arms in torso coordinates. This can be
 * camera movement or whole-body repositioning. It is evidence against a swing label, not against bat contact.
 */
export class BodyProjectionTracker {
  private history: BodyProjection[] = [];
  reset() { this.history.length = 0; }

  update(frame: PoseFrame): boolean {
    const [ls, rs, lh, rh, le, re, lw, rw] = [11, 12, 23, 24, 13, 14, 15, 16].map(id => landmark(frame, id));
    if (Math.min(ls.v, rs.v, lh.v, rh.v, le.v, re.v, lw.v, rw.v) < 0.65) { this.reset(); return false; }
    const x = (ls.x + rs.x) * 0.5, y = (ls.y + rs.y) * 0.5;
    const dx = x - (lh.x + rh.x) * 0.5, dy = y - (lh.y + rh.y) * 0.5;
    const length = Math.hypot(dx, dy), t = frame.timestamp;
    if (length < 0.025) { this.reset(); return false; }
    const ux = dx / length, uy = dy / length;
    const last = this.history.at(-1);
    if (last && t <= last.t) this.reset();
    while (this.history.length && t - this.history[0].t > 300) this.history.shift();
    const previous = this.history[0];
    const arms = [le, re, lw, rw].flatMap(p => {
      const ax = (p.x - x) / length, ay = (p.y - y) / length;
      return [ax * uy - ay * ux, ax * ux + ay * uy];
    });
    this.history.push({ t, x, y, ux, uy, length, arms });
    if (!previous || t - previous.t < 65 || this.history.length < 3) return false;
    const moved = Math.hypot(x - previous.x, y - previous.y) > previous.length * 0.13
      || Math.abs(Math.log(length / previous.length)) > 0.06
      || Math.abs(ux * previous.uy - uy * previous.ux) > 0.12;
    return moved && arms.every((v, i) => Math.abs(v - previous.arms[i]) < 0.095);
  }
}

/** Vector helper re-export for callers. */
export type { Vec3 };
