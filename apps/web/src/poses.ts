import * as THREE from 'three';
import type { Shot } from '../../../packages/cricket';
import { BATTING_CONTACT_PROGRESS } from '../../../packages/animation';
import { applyArms, applyBody, D2R, pitch, roll, yaw, type BodyPose, type HumanRig } from './rig';

/**
 * Character frame: +Z forward (toward the bowler for the batter), +X character-left, -X character-right,
 * +Y up. Right-handed batter positions are authored here; left-handers mirror X, yaw and roll.
 */
const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const FOOT_Y = 0.105;
const smooth = (t: number) => t * t * (3 - 2 * t);
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

type Key = {
  p: number;
  grip: [number, number, number]; // top-hand position
  bat: [number, number, number]; // pitch, yaw, roll in degrees
  turn: number; lean: number; drop: number; shift: number;
  stride: number; // front-foot z offset
  backFoot?: number; // back-foot z offset
};

const STANCE: Key = { p: 0, grip: [0.1, 1.0, 0.36], bat: [-16, 0, 0], turn: -62, lean: 12, drop: 0.07, shift: 0, stride: 0.0 };
const BACKLIFT: Key = { p: 0.17, grip: [0.12, 1.36, 0.12], bat: [112, 0, -8], turn: -72, lean: 8, drop: 0.05, shift: -0.02, stride: 0.02 };

const SHOT_KEYS: Record<Shot, [Key, Key]> = {
  straight: [
    { p: BATTING_CONTACT_PROGRESS, grip: [0.04, 0.98, 0.58], bat: [-10, 0, 0], turn: -34, lean: 22, drop: 0.1, shift: 0.14, stride: 0.42 },
    { p: 0.72, grip: [0.04, 1.5, 0.4], bat: [-155, 0, -10], turn: -10, lean: 14, drop: 0.07, shift: 0.14, stride: 0.42 },
  ],
  cover: [
    { p: BATTING_CONTACT_PROGRESS, grip: [-0.14, 1.0, 0.56], bat: [-12, -34, -6], turn: -26, lean: 22, drop: 0.1, shift: 0.14, stride: 0.46 },
    { p: 0.72, grip: [-0.1, 1.5, 0.36], bat: [-140, -55, -8], turn: 6, lean: 12, drop: 0.07, shift: 0.14, stride: 0.46 },
  ],
  pull: [
    { p: BATTING_CONTACT_PROGRESS, grip: [0.22, 1.18, 0.4], bat: [-78, 28, 18], turn: 8, lean: 4, drop: 0.12, shift: -0.1, stride: -0.05, backFoot: -0.3 },
    { p: 0.72, grip: [0.3, 1.38, 0.1], bat: [-66, 105, 24], turn: 48, lean: 0, drop: 0.1, shift: -0.1, stride: -0.05, backFoot: -0.3 },
  ],
  sweep: [
    { p: BATTING_CONTACT_PROGRESS, grip: [0.12, 0.62, 0.55], bat: [-82, 18, 6], turn: 4, lean: 28, drop: 0.5, shift: 0.22, stride: 0.62, backFoot: -0.42 },
    { p: 0.72, grip: [0.34, 0.7, 0.28], bat: [-72, 96, 10], turn: 38, lean: 26, drop: 0.5, shift: 0.22, stride: 0.62, backFoot: -0.42 },
  ],
  defend: [
    { p: BATTING_CONTACT_PROGRESS, grip: [0.04, 0.96, 0.52], bat: [-6, 0, 0], turn: -48, lean: 18, drop: 0.1, shift: 0.1, stride: 0.36 },
    { p: 0.72, grip: [0.04, 0.98, 0.5], bat: [-8, 0, 0], turn: -50, lean: 18, drop: 0.09, shift: 0.1, stride: 0.36 },
  ],
  loft: [
    { p: BATTING_CONTACT_PROGRESS, grip: [0.0, 1.1, 0.6], bat: [-32, 0, 0], turn: -30, lean: 10, drop: 0.08, shift: 0.14, stride: 0.4 },
    { p: 0.72, grip: [0.0, 1.72, 0.26], bat: [-176, 0, -10], turn: 4, lean: -4, drop: 0.04, shift: 0.14, stride: 0.4 },
  ],
};

function sampleKeys(keys: Key[], p: number): Key {
  if (p <= keys[0].p) return keys[0];
  for (let i = 1; i < keys.length; i++) {
    if (p <= keys[i].p) {
      const a = keys[i - 1], b = keys[i], t = smooth((p - a.p) / (b.p - a.p || 1));
      const m = (x: number[], y: number[]) => x.map((v, j) => lerp(v, y[j], t)) as [number, number, number];
      return { p, grip: m(a.grip, b.grip), bat: m(a.bat, b.bat), turn: lerp(a.turn, b.turn, t), lean: lerp(a.lean, b.lean, t), drop: lerp(a.drop, b.drop, t), shift: lerp(a.shift, b.shift, t), stride: lerp(a.stride, b.stride, t), backFoot: lerp(a.backFoot ?? 0, b.backFoot ?? 0, t) };
    }
  }
  return keys[keys.length - 1];
}

export type BatterPose = { top: THREE.Vector3; batQuat: THREE.Quaternion; bottom: THREE.Vector3 };

/** Pose the batter; returns bat orientation (character frame) and the hand positions the bat must follow. */
export function poseBatter(rig: HumanRig, shot: Shot, progress: number, hand: 'left' | 'right', idle: number): { batQuat: THREE.Quaternion; topSide: 'l' | 'r' } {
  const h = hand === 'left' ? -1 : 1;
  let k: Key;
  if (progress <= 0) {
    k = { ...STANCE, grip: [...STANCE.grip] as [number, number, number], bat: [...STANCE.bat] as [number, number, number] };
    k.grip[1] += Math.sin(idle * 2.2) * 0.012; k.bat[0] += Math.sin(idle * 2.2) * 2; k.drop += Math.sin(idle * 1.1) * 0.006;
  } else {
    const [contact, follow] = SHOT_KEYS[shot];
    const recover: Key = { ...STANCE, p: 1 };
    k = sampleKeys([STANCE, BACKLIFT, contact, follow, recover], Math.min(progress, 1));
  }
  const frontL = h === 1;
  const stride = k.stride, back = k.backFoot ?? 0;
  const body: BodyPose = {
    turn: k.turn * D2R * h, lean: k.lean * D2R, drop: k.drop, shift: k.shift,
    footL: V(h * 0.0, FOOT_Y, frontL ? 0.3 + stride : -0.2 + back), footR: V(h * 0.0, FOOT_Y, frontL ? -0.2 + back : 0.3 + stride),
    footYawL: 0, footYawR: 0,
    headYaw: -k.turn * D2R * h * 0.9, headPitch: 0.12,
  };
  // Toes point to the batter's off side: -X (negative yaw) for right-handers, +X for left-handers.
  body.footYawL = h * (frontL ? -62 : -88) * D2R;
  body.footYawR = h * (frontL ? -88 : -62) * D2R;
  applyBody(rig, body);
  const batQuat = yaw(k.bat[1] * D2R * h).multiply(pitch(k.bat[0] * D2R)).multiply(roll(k.bat[2] * D2R * h));
  const topSide: 'l' | 'r' = frontL ? 'l' : 'r', bottomSide: 'l' | 'r' = frontL ? 'r' : 'l';
  const up = V(0, 1, 0).applyQuaternion(batQuat);
  const top = V(k.grip[0] * h, k.grip[1], k.grip[2]);
  const bottom = top.clone().addScaledVector(up, -0.15);
  // Fingers wrap across the handle (perpendicular to blade, along the bat face normal).
  const wrap = V(0, 0, 1).applyQuaternion(batQuat);
  applyArms(rig, [{ side: topSide, pos: top, fingers: wrap }, { side: bottomSide, pos: bottom, fingers: wrap }]);
  return { batQuat, topSide };
}

// ---- Bowler ---------------------------------------------------------------------------------

const BOWL_ARM: [number, number][] = [[0, 345], [0.28, 300], [0.5, 215], [0.7333, 168], [1.1, 78], [1.6, 12]];
const BOWL_OFF: [number, number][] = [[0, 20], [0.3, 125], [0.55, 135], [0.7333, 60], [1.1, 25], [1.6, 10]];
function track(keys: [number, number][], t: number): number {
  if (t <= keys[0][0]) return keys[0][1];
  for (let i = 1; i < keys.length; i++) if (t <= keys[i][0]) { const [t0, v0] = keys[i - 1], [t1, v1] = keys[i]; return lerp(v0, v1, smooth((t - t0) / (t1 - t0))); }
  return keys[keys.length - 1][1];
}

export function poseBowler(rig: HumanRig, clipTime: number) {
  const t = clipTime, release = 0.7333;
  const gather = smooth(Math.min(1, t / release));
  const follow = smooth(Math.max(0, Math.min(1, (t - release) / 0.5)));
  const body: BodyPose = {
    turn: lerp(-38, 8, gather) * D2R * (1 - follow * 0.4), lean: (lerp(6, 26, gather) - follow * 8) * D2R, drop: 0.04 + gather * 0.1 - follow * 0.04, shift: gather * 0.25,
    footL: V(0.0, FOOT_Y, 0.18 + gather * 0.55 + follow * 0.08), footR: V(0.0, FOOT_Y, -0.32 + gather * 0.1 - follow * 0.1 + follow * 0.55),
    footYawL: -20 * D2R, footYawR: -78 * D2R, headYaw: -gather * 0.1, headPitch: 0.1,
  };
  applyBody(rig, body);
  const arc = (psi: number, r: number, shoulderX: number) => { const a = psi * D2R; return V(shoulderX, 1.38 + 0.02 - Math.cos(a) * r + 0.07, 0.04 + Math.sin(a) * r); };
  const bowl = arc(track(BOWL_ARM, t), 0.46, -0.2);
  const off = arc(track(BOWL_OFF, t), 0.36, 0.2);
  // Lean forward carries the shoulders; add it to targets so the arm stays attached.
  const leanZ = Math.sin(body.lean) * 0.5 + body.shift;
  bowl.z += leanZ; off.z += leanZ; bowl.y -= body.drop; off.y -= body.drop;
  applyArms(rig, [{ side: 'r', pos: bowl, fingers: V(0, 1, 0) }, { side: 'l', pos: off, fingers: V(0, 0, 1) }], 0.3);
}

// ---- Fielders and keeper --------------------------------------------------------------------

export function poseFielder(rig: HumanRig, t: number, crouch: number) {
  const sway = Math.sin(t * 3.4) * 0.01;
  applyBody(rig, {
    turn: 0, lean: (14 + crouch * 14) * D2R, drop: 0.14 + crouch * 0.38 + sway, shift: 0.08,
    footL: V(0.26, FOOT_Y, 0.1), footR: V(-0.26, FOOT_Y, 0.0), footYawL: 8 * D2R, footYawR: -8 * D2R, headYaw: 0, headPitch: 0.05,
  });
  const y = 0.78 - crouch * 0.28;
  applyArms(rig, [{ side: 'l', pos: V(0.2, y, 0.42), fingers: V(0, -0.3, 1) }, { side: 'r', pos: V(-0.2, y, 0.42), fingers: V(0, -0.3, 1) }], 0.5);
}

export function poseCelebrate(rig: HumanRig, t: number) {
  applyBody(rig, { turn: 0, lean: -4 * D2R, drop: 0.02, shift: 0, footL: V(0.22, FOOT_Y, 0), footR: V(-0.22, FOOT_Y, 0), footYawL: 0, footYawR: 0, headYaw: 0, headPitch: -0.15 });
  const w = Math.sin(t * 9) * 0.06;
  applyArms(rig, [{ side: 'l', pos: V(0.28, 1.9 + w, 0.1), fingers: V(0, 1, 0) }, { side: 'r', pos: V(-0.28, 1.9 - w, 0.1), fingers: V(0, 1, 0) }], 0.4);
}

/** Running between the wickets: alternating strides, arm pump, bat carried in the lead hand. */
export function poseRun(rig: HumanRig, t: number, hand: 'left' | 'right'): { batQuat: THREE.Quaternion; topSide: 'l' | 'r' } {
  const h = hand === 'left' ? -1 : 1;
  const ph = t * Math.PI * 2 * 2.4, s = Math.sin(ph), c = Math.cos(ph);
  const lift = (x: number) => FOOT_Y + Math.max(0, x) * 0.2;
  applyBody(rig, {
    turn: s * 6 * D2R, lean: 14 * D2R, drop: 0.07 + Math.abs(c) * 0.03, shift: 0.1,
    footL: V(0.12, lift(c), s * 0.42), footR: V(-0.12, lift(-c), -s * 0.42), footYawL: 0, footYawR: 0, headYaw: 0, headPitch: -0.1,
  });
  const batQuat = pitch(-30 * D2R + c * 0.12).multiply(roll(h * 8 * D2R));
  const topSide: 'l' | 'r' = h === 1 ? 'r' : 'l', freeSide: 'l' | 'r' = h === 1 ? 'l' : 'r';
  const sx = topSide === 'r' ? -1 : 1;
  applyArms(rig, [
    { side: topSide, pos: V(sx * 0.26, 0.95, 0.3 + s * 0.12), fingers: V(0, 0, 1) },
    { side: freeSide, pos: V(-sx * 0.26, 1.05 + c * 0.1, 0.25 - s * 0.3), fingers: V(0, 0.3, 1) },
  ], 0.5);
  return { batQuat, topSide };
}
