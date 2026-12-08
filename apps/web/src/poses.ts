import * as THREE from 'three';
import type { Shot } from '../../../packages/cricket';
import { BATTING_CONTACT_PROGRESS } from '../../../packages/animation';
import { applyArms, applyBody, D2R, pitch, roll, yaw, type ArmTarget, type BodyPose, type HumanRig } from './rig';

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

const STANCE: Key = { p: 0, grip: [0.1, 1.0, 0.36], bat: [-16, 0, 0], turn: -62, lean: 16, drop: 0.11, shift: 0, stride: 0.0 };
const BACKLIFT: Key = { p: 0.17, grip: [0.12, 1.36, 0.12], bat: [112, 0, -8], turn: -72, lean: 8, drop: 0.05, shift: -0.02, stride: 0.02 };

const SHOT_KEYS: Record<Shot, [Key, Key]> = {
  straight: [
    // Graphics V2: a real front-foot drive: long stride (0.72 m), front knee bent, head over the ball, bat vertical by the front pad.
    { p: BATTING_CONTACT_PROGRESS, grip: [0.04, 0.9, 0.7], bat: [-8, 0, 0], turn: -40, lean: 30, drop: 0.19, shift: 0.3, stride: 0.72 },
    { p: 0.72, grip: [0.04, 1.5, 0.5], bat: [-155, 0, -10], turn: -12, lean: 18, drop: 0.12, shift: 0.3, stride: 0.72 },
  ],
  cover: [
    { p: BATTING_CONTACT_PROGRESS, grip: [-0.16, 0.92, 0.66], bat: [-12, -34, -6], turn: -30, lean: 28, drop: 0.18, shift: 0.28, stride: 0.72 },
    { p: 0.72, grip: [-0.1, 1.5, 0.44], bat: [-140, -55, -8], turn: 6, lean: 16, drop: 0.11, shift: 0.28, stride: 0.72 },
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
    // Forward defence: long soft stride, head over the front knee, bat angled down beside the front pad, hands ahead.
    { p: BATTING_CONTACT_PROGRESS, grip: [0.04, 0.88, 0.66], bat: [-14, 0, 0], turn: -50, lean: 30, drop: 0.18, shift: 0.26, stride: 0.64 },
    { p: 0.72, grip: [0.04, 0.9, 0.64], bat: [-16, 0, 0], turn: -52, lean: 30, drop: 0.17, shift: 0.26, stride: 0.64 },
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
/**
 * Graphics V2: seat the bottom hand ON the handle. Arm IK places the wrists; the bat hangs from the top hand's palm
 * socket, so a wrist target 15 cm down the bat left the bottom palm several cm off the handle (the "floating glove" in
 * the player's screenshot). Measure both palm sockets and move the bottom wrist target by the error (3 passes).
 */
function seatBottomHand(rig: HumanRig, topSide: 'l' | 'r', bottomSide: 'l' | 'r', batQuat: THREE.Quaternion, top: THREE.Vector3, bottom: THREE.Vector3, wrap: THREE.Vector3) {
  const sock = (s: 'l' | 'r') => rig.root.getObjectByName(s === 'l' ? 'Socket_BatGrip_L' : 'Socket_BatGrip');
  const inv = new THREE.Matrix4(), pTop = new THREE.Vector3(), pBot = new THREE.Vector3();
  const up = V(0, 1, 0).applyQuaternion(batQuat), target = bottom.clone();
  for (let i = 0; i < 3; i++) {
    rig.root.updateMatrixWorld(true);
    const a = sock(topSide), b = sock(bottomSide);
    if (!a || !b) return;
    inv.copy(rig.root.matrixWorld).invert();
    a.getWorldPosition(pTop).applyMatrix4(inv); b.getWorldPosition(pBot).applyMatrix4(inv);
    const err = pTop.clone().addScaledVector(up, -0.13).sub(pBot);
    if (err.length() < 0.004) return;
    target.add(err);
    applyArms(rig, [{ side: topSide, pos: top, fingers: wrap }, { side: bottomSide, pos: target, fingers: wrap }]);
  }
}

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
  let batQuat = yaw(k.bat[1] * D2R * h).multiply(pitch(k.bat[0] * D2R)).multiply(roll(k.bat[2] * D2R * h));
  const topSide: 'l' | 'r' = frontL ? 'l' : 'r', bottomSide: 'l' | 'r' = frontL ? 'r' : 'l';
  let up = V(0, 1, 0).applyQuaternion(batQuat);
  const top = V(k.grip[0] * h, k.grip[1], k.grip[2]);
  if (progress <= 0) {
    // Graphics V2: in the stance the hands rest together just below and in front of the shoulders' midpoint (as real
    // batters hold the bat at the top of the thighs). A fixed grip point was up to 78 cm from the bottom hand's
    // shoulder with a 56 cm arm, so that glove floated off the handle (the player's screenshot).
    rig.root.updateMatrixWorld(true);
    const inv = rig.root.matrixWorld.clone().invert(), sl = new THREE.Vector3(), sr = new THREE.Vector3();
    rig.b('upperarm_l').getWorldPosition(sl).applyMatrix4(inv); rig.b('upperarm_r').getWorldPosition(sr).applyMatrix4(inv);
    const mid = sl.add(sr).multiplyScalar(0.5);
    // In front of the chest: a side-on batter's chest faces the off side (-X for a right-hander, see the toes).
    top.set(mid.x - 0.16 * h, mid.y - 0.42 + (k.grip[1] - STANCE.grip[1]), mid.z + 0.02);
    // Real stance: the bat rests on the ground just in front of the back foot's toes (tapped there), angled back from
    // the hands, not held upright in front of the pads. Back foot: z -0.2; toes point to the off side (-X right-handed).
    const toe = V(-0.16 * h, 0.03, -0.1 + Math.sin(idle * 2.2) * 0.01);
    batQuat = batQuatFromBlade(toe.clone().sub(top));
    up = V(0, 1, 0).applyQuaternion(batQuat);
  }
  const bottom = top.clone().addScaledVector(up, -0.15);
  // Fingers wrap across the handle (perpendicular to blade, along the bat face normal).
  const wrap = V(0, 0, 1).applyQuaternion(batQuat);
  applyArms(rig, [{ side: topSide, pos: top, fingers: wrap }, { side: bottomSide, pos: bottom, fingers: wrap }]);
  seatBottomHand(rig, topSide, bottomSide, batQuat, top, bottom, wrap);
  rig.grip('l', 1); rig.grip('r', 1);
  return { batQuat, topSide };
}

// ---- Bowler ---------------------------------------------------------------------------------

function track(keys: [number, number][], t: number): number {
  if (t <= keys[0][0]) return keys[0][1];
  for (let i = 1; i < keys.length; i++) if (t <= keys[i][0]) { const [t0, v0] = keys[i - 1], [t1, v1] = keys[i]; return lerp(v0, v1, smooth((t - t0) / (t1 - t0))); }
  return keys[keys.length - 1][1];
}

/**
 * Graphics V2 bowling action (right-arm fast), keyed on real phases instead of one gather blend: bound / gather (in the
 * air, arms up at the chin), back-foot contact (side-on ~90 deg, leaning back, front knee high, front arm high at the
 * batter, bowling arm down behind), front-foot contact (long braced stride, front arm pulling down), release (UNCHANGED
 * from before: tall over the braced front leg, arm vertical; the engine's release point and the bowler-geometry checks
 * depend on it), follow-through (trunk flexes over the front leg, the arm sweeps across the body, the back leg swings
 * through). Times in clip seconds (release 0.7333).
 */
const BOWL_T = [0, 0.3, 0.55, 0.7333, 1.0, 1.6];
const BOWL_KEYS = {
  turn: [-60, -88, -40, 8, 42, 18],
  lean: [-3, -9, 10, 22, 40, 14],
  drop: [0.0, 0.07, 0.11, 0.03, 0.16, 0.06],
  shift: [0.0, -0.05, 0.18, 0.25, 0.42, 0.3],
  fLx: [0.04, 0.06, 0.02, 0.0, 0.0, 0.02], fLy: [0.24, 0.34, 0, 0, 0, 0], fLz: [0.28, 0.5, 0.73, 0.73, 0.81, 0.85],
  fRx: [0.0, 0.0, 0.0, 0.0, 0.12, 0.14], fRy: [0.12, 0, 0.02, 0.05, 0.18, 0], fRz: [-0.12, -0.18, -0.22, -0.22, 0.45, 1.1],
  bowl: [345, 300, 230, 182, 70, 12],
  off: [190, 160, 95, 60, 330, 10],
  yawR: [-70, -88, -84, -78, -30, -10], yawL: [-10, -35, -20, -20, -10, 0],
};
const bk = (k: keyof typeof BOWL_KEYS, t: number) => track(BOWL_T.map((tt, i) => [tt, BOWL_KEYS[k][i]] as [number, number]), t);

export function poseBowler(rig: HumanRig, clipTime: number) {
  const t = Math.max(0, clipTime);
  const fy = (y: number) => FOOT_Y + y;
  const body: BodyPose = {
    turn: bk('turn', t) * D2R, lean: bk('lean', t) * D2R, drop: bk('drop', t), shift: bk('shift', t),
    footL: V(bk('fLx', t), fy(bk('fLy', t)), bk('fLz', t)), footR: V(bk('fRx', t), fy(bk('fRy', t)), bk('fRz', t)),
    footYawL: bk('yawL', t) * D2R, footYawR: bk('yawR', t) * D2R, headYaw: -bk('turn', t) * D2R * 0.85, headPitch: 0.1,
  };
  applyBody(rig, body);
  const arc = (psi: number, r: number, shoulderX: number) => { const a = psi * D2R; return V(shoulderX, 1.38 + 0.02 - Math.cos(a) * r + 0.07, 0.04 + Math.sin(a) * r); };
  // Bowling arm at full reach (straight arm, as the Laws require at release); the front arm leads, then pulls down.
  const bowl = arc(bk('bowl', t), 0.49, -0.2);
  const off = arc(bk('off', t), 0.4, 0.2);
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

// ---- Catching, throwing, fielder run, dismissal -------------------------------------------------

const clamp = (x: number, a: number, b: number) => Math.min(b, Math.max(a, x));

/**
 * Wicketkeeper catch. `ball` is the ball in character frame; hands track it (clamped to arm reach) so they
 * meet it as it arrives. `celebrate` (0..1) blends the cupped hands into the overhead celebration.
 */
export function poseCatch(rig: HumanRig, ball: THREE.Vector3, t: number, celebrate: number) {
  const reach = V(clamp(ball.x, -0.7, 0.7), clamp(ball.y, 0.35, 1.9), clamp(ball.z, 0.25, 0.75));
  const c = smooth(celebrate);
  applyBody(rig, {
    turn: 0, lean: lerp(20, -4, c) * D2R, drop: lerp(0.4, 0.02, c), shift: 0.05,
    footL: V(0.26, FOOT_Y, 0.08), footR: V(-0.26, FOOT_Y, -0.04), footYawL: 8 * D2R, footYawR: -8 * D2R, headYaw: 0, headPitch: lerp(0.1, -0.15, c),
  });
  const w = Math.sin(t * 9) * 0.06 * c;
  const hl = V(lerp(reach.x + 0.07, 0.28, c), lerp(reach.y, 1.9 + w, c), lerp(reach.z, 0.1, c));
  const hr = V(lerp(reach.x - 0.07, -0.28, c), lerp(reach.y, 1.9 - w, c), lerp(reach.z, 0.1, c));
  const fingers = V(0, lerp(0.2, 1, c), lerp(1, 0.2, c));
  applyArms(rig, [{ side: 'l', pos: hl, fingers }, { side: 'r', pos: hr, fingers }], 0.5);
  rig.grip('l', 0.55 * (1 - c)); rig.grip('r', 0.55 * (1 - c));
}

/** Outfield fielder running (no bat): alternating strides and arm pump. */
/**
 * Graphics V2: a walk (fielders and the bowler walking back). The run cycle at walking speed looked like a slow-motion
 * sprint, and below 1.2 m/s the standing pose slid across the grass. Upright, +/-0.33 m steps (one cycle ~1.32 m:
 * phase = distance / 3.43 at this 2.6 Hz base, so the feet stay planted), low foot lift, relaxed arm swing.
 */
/** Graphics V2: an umpire standing at his position (upright, hands clasped in front, a slight weight sway). The
 * bowler's-end umpire leans a little forward into a watching crouch as the ball is delivered (`watch` 0..1). */
export function poseUmpire(rig: HumanRig, t: number, watch = 0) {
  const sway = Math.sin(t * 0.9) * 0.01;
  applyBody(rig, {
    turn: 0, lean: (4 + watch * 14) * D2R, drop: 0.02 + watch * 0.08, shift: sway,
    footL: V(0.16, FOOT_Y, 0.02), footR: V(-0.16, FOOT_Y, -0.02), footYawL: 10 * D2R, footYawR: -10 * D2R, headYaw: 0, headPitch: 0.05 + watch * 0.1,
  });
  applyArms(rig, [
    { side: 'l', pos: V(0.05, 0.98 - watch * 0.06, 0.2 + watch * 0.06), fingers: V(-0.6, -0.4, 0.4) },
    { side: 'r', pos: V(-0.05, 0.98 - watch * 0.06, 0.2 + watch * 0.06), fingers: V(0.6, -0.4, 0.4) },
  ], 0.4);
  rig.grip('l', 0.5); rig.grip('r', 0.5);
}

export function poseFielderWalk(rig: HumanRig, t: number) {
  const ph = t * Math.PI * 2 * 2.6, s = Math.sin(ph), c = Math.cos(ph);
  const lift = (x: number) => FOOT_Y + Math.max(0, x) * 0.07;
  applyBody(rig, {
    turn: s * 4 * D2R, lean: 4 * D2R, drop: 0.02 + Math.abs(c) * 0.015, shift: 0.02,
    footL: V(0.11, lift(c), s * 0.33), footR: V(-0.11, lift(-c), -s * 0.33), footYawL: 0, footYawR: 0, headYaw: 0, headPitch: 0.05,
  });
  applyArms(rig, [
    { side: 'l', pos: V(0.24, 0.86, 0.06 - s * 0.16), fingers: V(0, -1, 0.2) },
    { side: 'r', pos: V(-0.24, 0.86, 0.06 + s * 0.16), fingers: V(0, -1, 0.2) },
  ], 0.3);
  rig.grip('l', 0.3); rig.grip('r', 0.3);
}

/**
 * Graphics V2: the bowler's run-up (the fielders' run cycle held both arms out in front like a tray). Forward lean,
 * arms pumping alternately with bent elbows (front hand to the chest, back hand past the hip), the ball carried in the
 * bowling (right) hand close to the chest, knees driving. Same stride / phase as the run cycle, so the feet stay planted.
 */
export function poseBowlerRunup(rig: HumanRig, t: number) {
  const ph = t * Math.PI * 2 * 2.6, s = Math.sin(ph), c = Math.cos(ph);
  const lift = (x: number) => FOOT_Y + Math.max(0, x) * 0.26;
  applyBody(rig, {
    turn: s * 6 * D2R, lean: 13 * D2R, drop: 0.06 + Math.abs(c) * 0.03, shift: 0.08,
    footL: V(0.11, lift(c), s * 0.48), footR: V(-0.11, lift(-c), -s * 0.48), footYawL: 0, footYawR: 0, headYaw: 0, headPitch: -0.05,
  });
  // Arms opposite to the legs (left arm forward with the right leg). Forward = up to the chest, back = past the hip.
  const arm = (k: number, x: number, ball: boolean) => V(x, 1.0 + Math.max(0, k) * 0.2 + (ball ? 0.04 : 0), 0.06 + k * (ball ? 0.2 : 0.28));
  applyArms(rig, [
    { side: 'l', pos: arm(-s, 0.2, false), fingers: V(0, 0.5, 1) },
    { side: 'r', pos: arm(s, -0.18, true), fingers: V(0, 0.8, 0.6) },
  ], 0.55);
  rig.grip('l', 0.6); rig.grip('r', 0.9);
}

export function poseFielderRun(rig: HumanRig, t: number) {
  const ph = t * Math.PI * 2 * 2.6, s = Math.sin(ph), c = Math.cos(ph);
  const lift = (x: number) => FOOT_Y + Math.max(0, x) * 0.22;
  applyBody(rig, {
    turn: s * 5 * D2R, lean: 16 * D2R, drop: 0.07 + Math.abs(c) * 0.03, shift: 0.1,
    footL: V(0.12, lift(c), s * 0.46), footR: V(-0.12, lift(-c), -s * 0.46), footYawL: 0, footYawR: 0, headYaw: 0, headPitch: -0.1,
  });
  applyArms(rig, [
    { side: 'l', pos: V(0.22, 1.0 + c * 0.08, 0.25 + s * 0.3), fingers: V(0, 0.2, 1) },
    { side: 'r', pos: V(-0.22, 1.0 - c * 0.08, 0.25 - s * 0.3), fingers: V(0, 0.2, 1) },
  ], 0.5);
  rig.grip('l', 0.5); rig.grip('r', 0.5);
}

/** Pickup then overarm throw. k in 0..1 over the whole action; release happens at THROW_RELEASE. */
export const THROW_RELEASE = 0.6;
export function poseThrow(rig: HumanRig, k: number) {
  const pick = smooth(clamp(k / 0.3, 0, 1)) * (1 - smooth(clamp((k - 0.3) / 0.15, 0, 1)));
  const wind = smooth(clamp((k - 0.3) / 0.25, 0, 1)), thr = smooth(clamp((k - 0.5) / 0.15, 0, 1)), rec = smooth(clamp((k - 0.75) / 0.25, 0, 1));
  applyBody(rig, {
    turn: lerp(0, -40, wind) * D2R + lerp(0, 75, thr) * D2R - 35 * D2R * rec, lean: (lerp(14, 40, pick) + thr * 6 - rec * 6) * D2R, drop: 0.14 + pick * 0.45 - thr * 0.1, shift: 0.1 + thr * 0.2,
    footL: V(0.22, FOOT_Y, 0.2 + thr * 0.35 - rec * 0.3), footR: V(-0.24, FOOT_Y, -0.15 - thr * 0.1 + rec * 0.1), footYawL: 20 * D2R, footYawR: -50 * D2R, headYaw: 0, headPitch: 0.1,
  });
  // Throwing (right) hand: ground -> behind ear -> forward release -> low follow-through.
  const lead = rec > 0 ? lerp(1, 0, rec) : 1;
  const ry = lerp(lerp(0.1, 1.55, wind), 1.75, thr) * lead + 0.7 * (1 - lead);
  const rz = lerp(lerp(0.35, -0.3, wind), 0.65, thr) * lead + 0.3 * (1 - lead);
  applyArms(rig, [
    { side: 'r', pos: V(-0.3, pick > 0.01 && wind < 0.01 ? lerp(0.25, 0.1, pick) : ry, rz), fingers: V(0, 1, 0.3) },
    { side: 'l', pos: V(0.3 - 0.1 * wind, lerp(0.8, 1.45, wind) - rec * 0.3, lerp(0.4, 0.55, wind)), fingers: V(0, 0.2, 1) },
  ], 0.6);
  rig.grip('r', 0.6); rig.grip('l', 0.3);
}

/** Batter bowled/caught: head drops, free hand goes to the helmet, bat is lowered. blend 0 = stance, 1 = dismissed. */
export function poseDismissed(rig: HumanRig, blend: number, t: number, hand: 'left' | 'right'): { batQuat: THREE.Quaternion; topSide: 'l' | 'r' } {
  const b = smooth(blend), h = hand === 'left' ? -1 : 1;
  const frontL = h === 1;
  const sag = Math.sin(t * 2.5) * 0.01 * b;
  const body: BodyPose = {
    turn: lerp(STANCE.turn, 20, b) * D2R * h, lean: lerp(STANCE.lean, 34, b) * D2R, drop: lerp(STANCE.drop, 0.12, b) + sag, shift: 0,
    footL: V(0, FOOT_Y, frontL ? 0.0 : -0.2), footR: V(0, FOOT_Y, frontL ? -0.2 : 0.0), footYawL: h * (frontL ? -62 : -88) * D2R, footYawR: h * (frontL ? -88 : -62) * D2R,
    headYaw: (-1.0 + Math.sin(t * 2.2) * 0.15) * b * h, headPitch: lerp(0.12, 0.45, b),
  };
  applyBody(rig, body);
  const batQuat = yaw(0).multiply(pitch(lerp(STANCE.bat[0], -4, b) * D2R));
  const topSide: 'l' | 'r' = frontL ? 'l' : 'r', free: 'l' | 'r' = frontL ? 'r' : 'l';
  const top = V(h * lerp(STANCE.grip[0], 0.2, b), lerp(STANCE.grip[1], 0.62, b), lerp(STANCE.grip[2], 0.3, b));
  const up = V(0, 1, 0).applyQuaternion(batQuat);
  const bottom = top.clone().addScaledVector(up, -0.15);
  const head = V(-h * 0.2, 1.7, 0.02);
  const freeTarget = bottom.clone().lerp(head, b);
  const wrap = V(0, 0, 1).applyQuaternion(batQuat);
  applyArms(rig, [{ side: topSide, pos: top, fingers: wrap }, { side: free, pos: freeTarget, fingers: V(0, 1, 0).lerp(wrap, 1 - b) }], 0.6 + b * 1.4);
  rig.grip(topSide, 1); rig.grip(free, 1 - b * 0.7);
  return { batQuat, topSide };
}

// ---- Live (tracked) batting ------------------------------------------------------------------------------------

/** Bat orientation (character frame) from the blade direction: handle "up" = -blade, face toward the bowler (+z). */
export function batQuatFromBlade(blade: THREE.Vector3): THREE.Quaternion {
  const y = blade.clone().normalize().negate();
  let z = V(0, 0, 1).addScaledVector(y, -y.z);
  if (z.lengthSq() < 1e-6) z = V(1, 0, 0).addScaledVector(y, -y.x);
  z.normalize();
  const x = new THREE.Vector3().crossVectors(y, z).normalize();
  return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, z));
}

/**
 * Retarget the tracked bat onto the batter (character frame). The body follows the hands: shoulders turn toward the
 * grip, the batter crouches for low hands and strides for forward hands. Both hands hold one handle reference.
 * Live input always wins over canned shot clips.
 */
const liveState = new WeakMap<HumanRig, { turn: number; at: number; rate: number }>();

export function poseBatterLive(rig: HumanRig, grip: THREE.Vector3, blade: THREE.Vector3, hand: 'left' | 'right'): { batQuat: THREE.Quaternion; topSide: 'l' | 'r' } {
  const h = hand === 'left' ? -1 : 1;
  const leg = THREE.MathUtils.clamp(grip.x * h, -0.8, 0.8); // + toward the leg side
  const low = THREE.MathUtils.clamp(1.0 - grip.y, -0.8, 0.9); // + hands below waist
  const fwd = THREE.MathUtils.clamp(grip.z - 0.36, -0.4, 0.7);
  const frontL = h === 1;
  const stride = THREE.MathUtils.clamp(fwd * 0.7 + Math.max(0, low) * 0.3, -0.05, 0.6);
  const body: BodyPose = {
    turn: THREE.MathUtils.clamp(-55 + leg * 95, -78, 55) * D2R * h,
    lean: THREE.MathUtils.clamp(12 + low * 22, -6, 34) * D2R,
    drop: THREE.MathUtils.clamp(0.07 + Math.max(0, low) * 0.45, 0.02, 0.5),
    shift: THREE.MathUtils.clamp(fwd * 0.3, -0.1, 0.22),
    footL: V(0, FOOT_Y, frontL ? 0.3 + stride : -0.2), footR: V(0, FOOT_Y, frontL ? -0.2 : 0.3 + stride),
    footYawL: h * (frontL ? -62 : -88) * D2R, footYawR: h * (frontL ? -88 : -62) * D2R,
    headYaw: THREE.MathUtils.clamp(-(-55 + leg * 95) * D2R * h * 0.8, -1.2, 1.2), headPitch: 0.12 + Math.max(0, low) * 0.2,
  };
  const topSide: 'l' | 'r' = frontL ? 'l' : 'r', bottomSide: 'l' | 'r' = frontL ? 'r' : 'l';
  const bottom = grip.clone().addScaledVector(blade.clone().normalize(), 0.15);
  // Coordinated swing: the shoulders open as the blade comes through toward the leg side, and the hips lead them
  // (kinematic sequence: pelvis rotation runs ahead of the thorax in the downswing), from the turn's rate.
  const bl = blade.clone().normalize(), through = THREE.MathUtils.clamp(-bl.x * h * Math.hypot(bl.x, bl.z), -1, 1);
  body.turn = THREE.MathUtils.clamp(body.turn / D2R / h + through * 40, -85, 70) * D2R * h;
  const now = performance.now(), st = liveState.get(rig) ?? { turn: body.turn, at: now, rate: 0 };
  const dt = Math.min(0.1, Math.max(1e-3, (now - st.at) / 1000));
  st.rate += ((body.turn - st.turn) / dt - st.rate) * Math.min(1, dt * 12); st.turn = body.turn; st.at = now; liveState.set(rig, st);
  body.hipTurn = THREE.MathUtils.clamp(body.turn * 0.55 + THREE.MathUtils.clamp(st.rate * 0.07, -0.35, 0.35), -1.2, 1.2);
  body.headYaw = THREE.MathUtils.clamp(-body.turn * 0.8, -1.2, 1.2);
  // Reach solve: the bat is measured and never moves to fit the body, so the BODY moves to the bat. While a hand
  // target is beyond 92 % of its arm's length, shift the pelvis toward it (lateral / forward), lean and crouch.
  // Bounded pelvis offset; the feet take a short step after a large hip shift so the legs are not stretched.
  const sh = new THREE.Vector3(), d = new THREE.Vector3();
  // Graphics V2 / G5: 6 passes and wider bounds: a pull at full reach left a hand up to 9.5 cm off the handle with 3.
  for (let it = 0; it < 7; it++) {
    applyBody(rig, body);
    if (it === 6) break;
    let worst = 0; const move = new THREE.Vector3();
    for (const [side, target] of [[topSide, grip], [bottomSide, bottom]] as const) {
      rig.b(`upperarm_${side}`).getWorldPosition(sh); rig.root.worldToLocal(sh);
      d.copy(target).sub(sh);
      const ex = d.length() - rig.limbLength(side, 'arm') * 0.92;
      if (ex > worst) { worst = ex; move.copy(d).normalize().multiplyScalar(ex); }
    }
    if (worst < 0.005) break;
    body.side = THREE.MathUtils.clamp((body.side ?? 0) + move.x, -0.5, 0.5);
    body.shift = THREE.MathUtils.clamp(body.shift + move.z * 0.9, -0.35, 0.5);
    if (move.y < 0) { body.drop = THREE.MathUtils.clamp(body.drop - move.y * 0.6, 0.02, 0.6); body.lean = THREE.MathUtils.clamp(body.lean - move.y * 0.9, -0.1, 0.75); }
    const stepX = (body.side ?? 0) * 0.5, stepZ = Math.max(0, body.shift - 0.15) * 0.6;
    body.footL = V(stepX, FOOT_Y, (frontL ? 0.3 + stride + stepZ : -0.2));
    body.footR = V(stepX, FOOT_Y, (frontL ? -0.2 : 0.3 + stride + stepZ));
  }
  const batQuat = batQuatFromBlade(blade);
  const wrap = V(0, 0, 1).applyQuaternion(batQuat);
  applyArms(rig, [{ side: topSide, pos: grip, fingers: wrap }, { side: bottomSide, pos: bottom, fingers: wrap }]);
  seatBottomHand(rig, topSide, bottomSide, batQuat, grip, bottom, wrap);
  rig.grip('l', 1); rig.grip('r', 1);
  return { batQuat, topSide };
}

// ---- Motion V3: full-body live batting --------------------------------------------------------------------------

/** Tracked body, character frame (root faces the bowler). Angles in radians; feet are ankle targets (character frame). */
export type LiveBody = {
  hipsTurn: number; shouldersTurn: number; leanFwd: number; leanSide: number; drop: number;
  headYaw: number; headPitch: number; headRoll: number;
  /** Ankle targets in the character frame, or null to use the bat-driven stance (Compact framing: legs not visible). */
  footL: THREE.Vector3 | null; footR: THREE.Vector3 | null;
  footInfluence?: [number, number];
  footHeading?: [number | undefined, number | undefined];
  /** Free (non-top) hand target in the character frame when the player has let go of the bat, else null. */
  freeHand: THREE.Vector3 | null;
};

/**
 * Full-body retargeting for live batting (Motion V3). The tracked body drives turn, lean, crouch, head and feet; the
 * tracked bat drives the hands through arm IK. The bat transform is never changed here: if a limb cannot reach, the
 * limb gives (IK clamps), not the bat. Joint limits are applied on the incoming values.
 */
export function poseBatterBody(rig: HumanRig, grip: THREE.Vector3, blade: THREE.Vector3, hand: 'left' | 'right', b: LiveBody): { batQuat: THREE.Quaternion; topSide: 'l' | 'r' } {
  const h = hand === 'left' ? -1 : 1, frontL = h === 1;
  const C = THREE.MathUtils.clamp;
  const hipsTurn = C(b.hipsTurn, -2.0, 2.0);
  const turn = hipsTurn + C(b.shouldersTurn - hipsTurn, -60 * D2R, 60 * D2R);
  // Bat-driven stance feet (V2 rule) when the legs are not tracked.
  const fwd = C(grip.z - 0.36, -0.4, 0.7), low = C(1.0 - grip.y, -0.8, 0.9);
  const stride = C(fwd * 0.7 + Math.max(0, low) * 0.3, -0.05, 0.6);
  const stance = (front: boolean) => V(0, FOOT_Y, front ? 0.3 + stride : -0.2);
  const foot = (f: THREE.Vector3 | null, front: boolean, influence = 1) => {
    const neutral = stance(front);
    return f ? neutral.lerp(V(C(f.x, -0.8, 0.8), Math.max(FOOT_Y, f.y), C(f.z, -0.8, 0.9)), influence) : neutral;
  };
  const footYaw = (heading: number | undefined, neutral: number, influence = 1) => {
    if (heading === undefined) return neutral;
    const delta = Math.atan2(Math.sin(heading - neutral), Math.cos(heading - neutral));
    return neutral + delta * influence;
  };
  const stanceYaw = (front: boolean) => h * (front ? -62 : -88) * D2R + (hipsTurn + 62 * D2R * h) * 0.5;
  const body: BodyPose = {
    turn, hipTurn: hipsTurn,
    lean: C(b.leanFwd, -25 * D2R, 65 * D2R), sideLean: C(b.leanSide, -35 * D2R, 35 * D2R),
    drop: C(b.drop, 0, 0.55), shift: 0,
    footL: foot(b.footL, frontL, b.footInfluence?.[0]), footR: foot(b.footR, !frontL, b.footInfluence?.[1]),
    footYawL: footYaw(b.footHeading?.[0], stanceYaw(frontL), b.footInfluence?.[0]),
    footYawR: footYaw(b.footHeading?.[1], stanceYaw(!frontL), b.footInfluence?.[1]),
    headYaw: C(b.headYaw, turn - 80 * D2R, turn + 80 * D2R), headPitch: C(b.headPitch, -40 * D2R, 50 * D2R), headRoll: C(b.headRoll, -35 * D2R, 35 * D2R),
  };
  applyBody(rig, body);
  const batQuat = batQuatFromBlade(blade);
  const topSide: 'l' | 'r' = frontL ? 'l' : 'r', bottomSide: 'l' | 'r' = frontL ? 'r' : 'l';
  const bottom = grip.clone().addScaledVector(blade.clone().normalize(), 0.15);
  const wrap = V(0, 0, 1).applyQuaternion(batQuat);
  const arms: ArmTarget[] = [{ side: topSide, pos: grip, fingers: wrap }];
  if (b.freeHand) arms.push({ side: bottomSide, pos: b.freeHand, fingers: V(0, 1, 0) });
  else arms.push({ side: bottomSide, pos: bottom, fingers: wrap });
  applyArms(rig, arms);
  rig.grip(topSide, 1); rig.grip(bottomSide, b.freeHand ? 0.15 : 1);
  return { batQuat, topSide };
}
