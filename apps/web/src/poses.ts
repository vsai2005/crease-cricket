import * as THREE from 'three';
import { BOWL_CLIP_RELEASE, bowlingPlantTime, type BowlerStyle } from '../../../packages/cricket/bowling';
import type { Shot } from '../../../packages/cricket';
import { BATTING_CONTACT_PROGRESS } from '../../../packages/animation';
import { BATTING_GRIP, battingElbowPole, gripFrame } from './battingGrip';
import type { ArmStyle } from './render/armStyle';
import { guidedPole, applyArms, applyBody, D2R, pitch, roll, setWorldQuaternion, yaw, type ArmTarget, type BodyPose, type HumanRig } from './rig';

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

// Players fix: side-on, soft knees, hands out front, blade toe behind the back foot clear of the legs (anim_bat.py STANCE).
const STANCE: Key = { p: 0, grip: [-0.30, 0.826, 0.0], bat: [17.6, 0, 0], turn: -78, lean: 14, drop: 0.07, shift: 0, stride: 0.0 };
const BACKLIFT: Key = { p: 0.17, grip: [-0.27, 1.18, 0.14], bat: [125, 22, 0], turn: -72, lean: 8, drop: 0.05, shift: -0.02, stride: 0.02 };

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

export type BatterPose = { batQuat: THREE.Quaternion; batOrigin: THREE.Vector3; topSide: 'l' | 'r' };

function batterArms(rig: HumanRig, batQuat: THREE.Quaternion, origin: THREE.Vector3, topSide: 'l' | 'r', freeHand: THREE.Vector3 | null = null, slant: readonly number[] = [0, 0]): ArmTarget[] {
  return [true, false].map(top => {
    const side = top ? topSide : topSide === 'l' ? 'r' : 'l';
    if (!top && freeHand) return { side, pos: freeHand, fingers: V(0, 1, 0) };
    const frame = gripFrame(batQuat, topSide, top, slant[top ? 0 : 1]);
    const socket = rig.b(side === 'l' ? 'Socket_BatGrip_L' : 'Socket_BatGrip');
    const rotation = rig.handQuaternion(side, frame.fingers, frame.palm);
    const wrist = origin.clone().add(frame.offset).sub(socket.position.clone().applyQuaternion(rotation));
    return { side, pos: wrist, fingers: frame.fingers, palm: frame.palm };
  });
}

/** The wrist targets include the rotated socket offsets, so the same solve seats both palms on the bat. */
export function seatHands(rig: HumanRig, batQuat: THREE.Quaternion, origin: THREE.Vector3, topSide: 'l' | 'r', body?: BodyPose, defend = false, freeHand: THREE.Vector3 | null = null, style?: ArmStyle) {
  const arms = batterArms(rig, batQuat, origin, topSide, freeHand, style?.slant);
  // A sampled clip already has foot targets. Retain those targets when its body needs a reach correction.
  const feet = body ? [] : (['l', 'r'] as const).map(side => {
    const foot = rig.b(`foot_${side}`);
    const knee = rig.b(`calf_${side}`).getWorldPosition(V(0, 0, 0));
    const pole = knee.sub(rig.b(`thigh_${side}`).getWorldPosition(V(0, 0, 0)));
    return { side, foot, target: foot.getWorldPosition(V(0, 0, 0)), pole, rotation: foot.getWorldQuaternion(new THREE.Quaternion()) };
  });
  let moved = false;
  // Camera reach changes only translation. Evaluate candidate shoulder
  // positions analytically and rebuild the rig once at the final offset.
  const originOffset = body?.trackedHead ? V(body.side ?? 0, -body.drop, body.shift) : null;
  const offset = V(0, 0, 0);
  // The camera reach loop only changes offset. Read each shoulder chain
  // once, then recompute after applying the final pelvis correction.
  const shoulders = originOffset ? arms.map(arm=>rig.root.worldToLocal(
    rig.b(`upperarm_${arm.side}`).getWorldPosition(V(0,0,0)))) : null;
  // Translate the pelvis toward the intersection of the two reach spheres. Keep the bat and foot targets fixed.
  for (let i = 0; i < 12; i++) {
    const move = V(0, 0, 0);
    let excess = 0;
    for (let j=0;j<arms.length;j++) {
      const arm=arms[j];
      if (!arm.palm) continue;
      const shoulder = shoulders?.[j] ?? rig.root.worldToLocal(rig.b(`upperarm_${arm.side}`).getWorldPosition(V(0, 0, 0)));
      const d = arm.pos.clone().sub(shoulder).sub(offset);
      const over = d.length() - (rig.limbLength(arm.side, 'arm') - 0.005);
      if (over > excess) { excess = over; move.copy(d).setLength(over); }
    }
    if (excess < 0.001) break;
    moved = true;
    if (body) {
      body.side = clamp((body.side ?? 0) + move.x, -0.55, 0.55);
      body.shift = clamp(body.shift + move.z, -0.45, 0.55);
      body.drop = clamp(body.drop - move.y, -0.14, 0.65);
      if (originOffset) {
        const x = body.side - originOffset.x, y = -body.drop - originOffset.y, z = body.shift - originOffset.z;
        if (offset.x === x && offset.y === y && offset.z === z) break;
        offset.set(x, y, z);
      } else applyBody(rig, body);
    } else {
      rig.translatePelvis(move);
    }
  }
  if (moved && originOffset && body) applyBody(rig, body);
  if (moved) for (const f of feet) {
    rig.ik(f.side, 'leg', f.target, f.pole);
    setWorldQuaternion(f.foot, f.rotation);
  }
  for (const arm of arms) {
    if (!arm.palm) {
      const guide=body?.bends?.[arm.side==='l'?0:1];
      if(guide) arm.pole=guidedPole(V(arm.side==='l'?-.6:.6,-1,-.2),guide);
      continue;
    }
    const shoulder = rig.root.worldToLocal(rig.b(`upperarm_${arm.side}`).getWorldPosition(V(0, 0, 0)));
    arm.pole = style ? (arm.side === topSide ? style.top : style.bottom).clone() : guidedPole(battingElbowPole(shoulder, arm.pos, topSide, arm.side === topSide, arm.fingers),body?.bends?.[arm.side==='l'?0:1]);
  }
  applyArms(rig, arms);
  for (const arm of arms) {
    if (arm.palm) rig.batGrip(arm.side, arm.side === topSide, defend);
    else rig.grip(arm.side, 0.15);
  }
}

/**
 * He comes up with a ball that bounces higher than his stroke was made for, or gets down to one that keeps low (m): the hips as far as the
 * legs allow with the feet where they are, the back does the rest. (Only the arms went, and the gloves were in front of his face.)
 */
export function riseWith(rig: HumanRig, by: number) {
  if (Math.abs(by) < .002) return;
  const local = (name: string) => rig.root.worldToLocal(rig.b(name).getWorldPosition(V(0, 0, 0)));
  const feet = (['l', 'r'] as const).map(side => { const foot = rig.b(`foot_${side}`), hip = rig.b(`thigh_${side}`).getWorldPosition(V(0, 0, 0)); return { side, foot, at: foot.getWorldPosition(V(0, 0, 0)), turn: foot.getWorldQuaternion(new THREE.Quaternion()), pole: rig.b(`calf_${side}`).getWorldPosition(V(0, 0, 0)).sub(hip) }; });
  let hips = by * .55;
  for (const { side } of feet) {
    const hip = local(`thigh_${side}`), knee = local(`calf_${side}`), foot = local(`foot_${side}`), leg = hip.distanceTo(knee) + knee.distanceTo(foot) - .006;
    hips = Math.min(hips, Math.max(0, Math.sqrt(Math.max(0, leg * leg - (hip.x - foot.x) ** 2 - (hip.z - foot.z) ** 2)) - (hip.y - foot.y)));
  }
  rig.translatePelvis(V(0, hips, 0));
  for (const f of feet) { rig.ik(f.side, 'leg', f.at, f.pole); setWorldQuaternion(f.foot, f.turn); }
  // The back: turned up about the hips, the way it leans.
  const pelvis = local('pelvis'), chest = local('upperarm_l').add(local('upperarm_r')).multiplyScalar(.5).sub(pelvis), out = Math.hypot(chest.x, chest.z);
  if (out < .05) return;
  const turned = new THREE.Quaternion().setFromAxisAngle(V(chest.z / out, 0, -chest.x / out), -clamp((by - hips) / Math.max(.2, out), -.35, .4) / 2), head = rig.b('Head'), looks = head.getWorldQuaternion(new THREE.Quaternion());
  const frame = rig.root.getWorldQuaternion(new THREE.Quaternion()), world = frame.clone().multiply(turned).multiply(frame.invert());
  for (const name of ['spine_01', 'spine_02']) { const bone = rig.b(name); setWorldQuaternion(bone, world.clone().multiply(bone.getWorldQuaternion(new THREE.Quaternion()))); }
  setWorldQuaternion(head, looks);
}

/** How far the bottom hand is off its place on the handle (m). */
export const offHandle = (rig: HumanRig, batQuat: THREE.Quaternion, origin: THREE.Vector3, topSide: 'l' | 'r', slant = 0) =>
  rig.root.worldToLocal(rig.b(topSide === 'l' ? 'Socket_BatGrip' : 'Socket_BatGrip_L').getWorldPosition(V(0, 0, 0))).distanceTo(origin.clone().add(gripFrame(batQuat, topSide, false, slant).offset));

function originFromGrip(grip: THREE.Vector3, batQuat: THREE.Quaternion) {
  return grip.clone().sub(V(0, BATTING_GRIP.physicsGripY, 0).applyQuaternion(batQuat));
}

export function poseBatter(rig: HumanRig, shot: Shot, progress: number, hand: 'left' | 'right', idle: number): BatterPose {
  const h = hand === 'left' ? -1 : 1;
  let k: Key;
  if (progress <= 0) {
    k = { ...STANCE, grip: [...STANCE.grip] as [number, number, number], bat: [...STANCE.bat] as [number, number, number] };
    k.lean += Math.sin(idle * 2.2) * 0.6;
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
    headYaw: 0, headPitch: 0,
  };
  body.footYawL = h * (frontL ? -62 : -88) * D2R;
  body.footYawR = h * (frontL ? -88 : -62) * D2R;
  applyBody(rig, body);
  let batQuat = yaw(k.bat[1] * D2R * h).multiply(pitch(k.bat[0] * D2R)).multiply(roll(k.bat[2] * D2R * h));
  if (progress > 0 && progress < BATTING_CONTACT_PROGRESS) {
    const pickup = progress <= BACKLIFT.p ? smooth(progress / BACKLIFT.p)
      : smooth((BATTING_CONTACT_PROGRESS - progress) / (BATTING_CONTACT_PROGRESS - BACKLIFT.p));
    batQuat.multiply(yaw(-h * 28 * D2R * pickup));
  }
  const topSide = frontL ? 'l' : 'r';
  const top = V(k.grip[0] * h, k.grip[1], k.grip[2]);
  let batOrigin = originFromGrip(top, batQuat);
  if (progress <= 0) {
    const toe = V(-0.24 * h, 0.025, -0.26);
    batQuat = batQuatFromBlade(toe.clone().sub(top));
    batOrigin = toe.add(V(0, 0.78, 0).applyQuaternion(batQuat));
  }
  seatHands(rig, batQuat, batOrigin, topSide, body, shot === 'defend' && progress > 0);
  return { batQuat, batOrigin, topSide };
}

// ---- Bowler ---------------------------------------------------------------------------------

function track(keys: [number, number][], t: number): number {
  if (t <= keys[0][0]) return keys[0][1];
  for (let i = 1; i < keys.length; i++) if (t <= keys[i][0]) { const [t0, v0] = keys[i - 1], [t1, v1] = keys[i]; return lerp(v0, v1, smooth((t - t0) / (t1 - t0))); }
  return keys[keys.length - 1][1];
}

const BOWL_KEYS = {
  hips: [-25, -82, -26, 4, 44, 6],
  shoulders: [-28, -88, -62, 2, 52, 6],
  lean: [10, -4, 12, 28, 40, 6],
  side: [0, -10, 14, 30, 10, 0],
  drop: [0.06, 0.07, 0.155, 0.114, 0.16, 0.06],
  shift: [0.0, 0.14, 0.34, 0.38, 0.58, 0.78],
  fLy: [0.24, 0.34, 0, 0, 0, 0], fLz: [0.28, 0.5, 0.73, 0.73, 0.81, 0.85],
  fRy: [0.12, 0, 0.02, 0.05, 0.18, 0], fRz: [-0.12, -0.18, -0.22, -0.22, 0.45, 1.1],
  bowl: [430, 325, 245, 184, 52, 12], cross: [-0.03, -0.08, -0.08, -0.025, 0.45, 0.04],
  off: [70, 152, 72, 18, -40, 10],
  yawR: [-25, -82, -76, -60, -30, 0], yawL: [-10, -25, -12, -12, -10, 0],
};
const SPIN_KEYS: typeof BOWL_KEYS = {
  ...BOWL_KEYS,
  hips: [-18, -84, -35, 18, 52, 0], shoulders: [-20, -88, -68, 10, 62, 0],
  lean: [6, 0, 6, 14, 14, 6], side: [0, -6, 8, 18, 8, 0],
  shift: [0, 0.12, 0.25, 0.32, 0.46, 0.62],
  drop: [0.08, 0.08, 0.18, 0.15, 0.12, 0.06],
  fLy: [0.08, 0.14, 0, 0, 0, 0], fLz: [0.22, 0.32, 0.65, 0.65, 0.70, 0.74],
  bowl: [410, 315, 245, 174, 68, 10], off: [55, 138, 75, 20, -28, 12],
  yawL: [-18, -42, -28, 6, 48, 0], yawR: [-32, -84, -76, -53, -24, 0],
};

/** Right-arm fallback. Derive arm targets from the posed shoulder and measured limb length. */
export function poseBowler(rig: HumanRig, t: number, style: BowlerStyle = 'pace') {
  const pace = style === 'pace';
  const times = [0, pace ? 10 / 30 : 11 / 30, bowlingPlantTime(style), BOWL_CLIP_RELEASE, pace ? 1.02 : 0.95, 1.6];
  const keys = pace ? BOWL_KEYS : SPIN_KEYS;
  const at = (key: keyof typeof keys) => track(times.map((time, i) => [time, keys[key][i]]), t);
  applyBody(rig, {
    hipTurn: at('hips') * D2R, turn: at('shoulders') * D2R, lean: at('lean') * D2R, sideLean: at('side') * D2R,
    drop: at('drop'), shift: at('shift'),
    footL: V(0.04, FOOT_Y + at('fLy'), at('fLz')), footR: V(-0.06, FOOT_Y + at('fRy'), at('fRz')),
    footYawL: at('yawL') * D2R, footYawR: at('yawR') * D2R, headYaw: 0, headPitch: 2 * D2R,
  });
  const shoulder = (side: 'l' | 'r') => rig.root.worldToLocal(rig.b(`upperarm_${side}`).getWorldPosition(V(0, 0, 0)));
  const arc = (psi: number, x: number) => V(x, -Math.cos(psi * D2R), Math.sin(psi * D2R)).normalize();
  const length = rig.limbLength('r', 'arm') / rig.root.getWorldScale(V(0, 0, 0)).x;
  const extended = smooth(clamp((t - 0.22) / 0.17, 0, 1)) * (1 - 0.18 * smooth(clamp((t - 0.84) / 0.3, 0, 1)));
  const bowl = arc(at('bowl'), at('cross'));
  const wrist = shoulder('r').addScaledVector(bowl, length * lerp(0.65, 1, extended));
  applyArms(rig, [
    { side: 'r', pos: wrist, fingers: bowl, palm: V(-1, 0, 0.12), pole: V(-1, 0, 0) },
    { side: 'l', pos: shoulder('l').addScaledVector(arc(at('off'), 0.12), 0.35), fingers: V(0, 0, 1) },
  ]);
}

/** Keep the front ankle on the landing point and retain the clip's shoe rotation for the pivot. */
export function pinBowlerAnkle(rig: HumanRig, target: THREE.Vector3, weight: number) {
  const foot = rig.b('foot_l');
  const q = foot.getWorldQuaternion(new THREE.Quaternion());
  const current = foot.getWorldPosition(V(0, 0, 0));
  const knee = rig.b('calf_l').getWorldPosition(V(0, 0, 0));
  const hip = rig.b('thigh_l').getWorldPosition(V(0, 0, 0));
  rig.ik('l', 'leg', current.lerp(target, weight), knee.sub(hip));
  setWorldQuaternion(foot, q);
}

// ---- Fielders and keeper --------------------------------------------------------------------

export function poseFielder(rig: HumanRig, t: number, crouch: number, spread = 0) {
  const sway = Math.sin(t * 3.4) * 0.01;
  const stance = 0.26 + 0.13 * spread;
  applyBody(rig, {
    turn: 0, lean: (14 + crouch * 14) * D2R, drop: 0.14 + crouch * 0.38 + sway, shift: 0.08,
    footL: V(stance, FOOT_Y, 0.1), footR: V(-stance, FOOT_Y, 0.0), footYawL: 8 * D2R, footYawR: -8 * D2R, headYaw: 0, headPitch: 0.05,
  });
  const y = 0.78 - crouch * 0.28;
  applyArms(rig, [{ side: 'l', pos: V(0.2, y, 0.42), fingers: V(0, -0.3, 1) }, { side: 'r', pos: V(-0.2, y, 0.42), fingers: V(0, -0.3, 1) }], 0.5);
}

/** Drop the right knee across the ball's line, with both hands low in front of the shin. */
export function poseLongBarrier(rig: HumanRig, k: number) {
  applyBody(rig, {
    turn: -35 * D2R * k, hipTurn: -75 * D2R * k, lean: lerp(14, 85, k) * D2R,
    drop: lerp(0.14, 0.62, k), shift: lerp(0.08, 0.18, k), side: 0.05 * k,
    footL: V(lerp(0.26, 0.28, k), FOOT_Y, lerp(0.1, 0.44, k)),
    footR: V(lerp(-0.26, 0.24, k), FOOT_Y, -0.18 * k),
    footYawL: lerp(8, 5, k) * D2R, footYawR: lerp(-8, -90, k) * D2R,
    headYaw: 35 * D2R * k, headPitch: 0.35 * k,
  });
  applyArms(rig, [
    { side: 'l', pos: V(0.17, lerp(0.78, 0.16, k), lerp(0.42, 0.32, k)), fingers: V(0, -1, 0.5) },
    { side: 'r', pos: V(-0.12, lerp(0.78, 0.15, k), lerp(0.42, 0.31, k)), fingers: V(0, -1, 0.5) },
  ], 0.5);
}

/** Feet lead the slide, with the trailing leg folded and the outside hand braced. */
export function poseFielderSlide(rig: HumanRig, k: number) {
  applyBody(rig, {
    turn: 18 * D2R * k, lean: lerp(14, -10, k) * D2R, sideLean: 22 * D2R * k,
    drop: 0.14 + 0.59 * k, shift: 0.08 - 0.26 * k, side: 0.10 * k,
    footL: V(0.26, FOOT_Y, lerp(0.1, 0.69, k)), footR: V(-0.26, FOOT_Y, 0.22 * k),
    footYawL: 8 * D2R, footYawR: lerp(-8, -65, k) * D2R, headYaw: 0, headPitch: 0.27 * k,
  });
  applyArms(rig, [
    { side: 'l', pos: V(lerp(0.2, 0.46, k), lerp(0.78, 0.16, k), lerp(0.42, -0.21, k)), fingers: V(0, -0.7, 1) },
    { side: 'r', pos: V(lerp(-0.2, -0.12, k), lerp(0.78, 0.17, k), 0.42), fingers: V(0, -0.7, 1) },
  ], 0.4);
}

export function poseCelebrate(rig: HumanRig, t: number) {
  applyBody(rig, { turn: 0, lean: -4 * D2R, drop: 0.02, shift: 0, footL: V(0.22, FOOT_Y, 0), footR: V(-0.22, FOOT_Y, 0), footYawL: 0, footYawR: 0, headYaw: 0, headPitch: -0.15 });
  const w = Math.sin(t * 9) * 0.06;
  applyArms(rig, [{ side: 'l', pos: V(0.28, 1.9 + w, 0.1), fingers: V(0, 1, 0) }, { side: 'r', pos: V(-0.28, 1.9 - w, 0.1), fingers: V(0, 1, 0) }], 0.4);
}

/** Running between the wickets: alternating strides, arm pump, bat carried in the lead hand. */
export function poseRun(rig: HumanRig, t: number, hand: 'left' | 'right', gait = { pace: 1, stride: 1 }): { batQuat: THREE.Quaternion; topSide: 'l' | 'r' } {
  const h = hand === 'left' ? -1 : 1, { pace, stride } = gait;
  const ph = t * Math.PI * 2 * 2.4, s = Math.sin(ph) * stride, c = Math.cos(ph) * stride;
  const reach = lerp(0.3, 0.42, pace), up = lerp(0.09, 0.2, pace);
  const lift = (x: number) => FOOT_Y + Math.max(0, x) * up;
  applyBody(rig, {
    turn: s * 6 * D2R, lean: lerp(3, 14, pace) * D2R, drop: lerp(0.02, 0.07, pace) + Math.abs(c) * 0.03, shift: 0.1 * pace,
    footL: V(0.12, lift(c), s * reach), footR: V(-0.12, lift(-c), -s * reach), footYawL: 0, footYawR: 0, headYaw: 0, headPitch: -0.1 * pace,
  });
  const batQuat = pitch(lerp(-16, -30, pace) * D2R + c * 0.12 * pace).multiply(roll(h * 8 * D2R));
  const topSide: 'l' | 'r' = h === 1 ? 'r' : 'l', freeSide: 'l' | 'r' = h === 1 ? 'l' : 'r';
  const sx = topSide === 'r' ? -1 : 1;
  applyArms(rig, [
    { side: topSide, pos: V(sx * lerp(0.29, 0.26, pace), lerp(0.86, 0.95, pace), lerp(0.16, 0.3, pace) + s * 0.12), fingers: V(0, 0, 1) },
    { side: freeSide, pos: V(-sx * lerp(0.3, 0.26, pace), lerp(0.82, 1.05, pace) + c * 0.1 * pace, lerp(0.06, 0.25, pace) - s * lerp(0.18, 0.3, pace)), fingers: V(0, lerp(-1, 0.3, pace), lerp(0.25, 1, pace)) },
  ], 0.5);
  return { batQuat, topSide };
}

/** At rest (m; across from the middle on the side of the hand, up, ahead): his hand on the handle, the toe of the bat, the wrist from the hand. */
export const REST = { hand: [.285, .885, .10], toe: [.375, .012, .245], wrist: [.03, -.075] } as const;
/** From the middle of the handle down to the toe (render/batClearance.ts, BLADE_END). */
const BAT_BELOW = .78;
/** The arm that carries the bat, over a captured walk, run or stand. `beat` swings it with the opposite leg (-1 to 1). */
/** `reach`: 0 running, 1 stretched out for the crease with the toe of the bat sliding over the ground a good metre ahead. */
/** `rest`: 1 when he just stands there: the toe of the bat is on the ground beside his foot and his hand lies high on the handle, as batters
 * wait between balls. (He held it out in front of him, the toe in the air.) `gripY`: where on the handle that hand is. */
export function poseBatArm(rig: HumanRig, beat: number, pace: number, hand: 'left' | 'right', reach = 0, raise = 0, rest = 0): { batQuat: THREE.Quaternion; topSide: 'l' | 'r'; gripY: number } {
  const h = hand === 'left' ? -1 : 1, topSide: 'l' | 'r' = h === 1 ? 'r' : 'l', sx = -h;
  if (raise > 0) { // the bat held up to the crowd
    applyArms(rig, [{ side: topSide, pos: V(sx * lerp(.29, .34, raise), lerp(.86, 2.02, raise), lerp(.16, .1, raise)), fingers: V(0, raise, 1 - raise) }], 0.5);
    rig.grip(topSide, .9);
    return { batQuat: pitch(lerp(-16, -168, raise) * D2R).multiply(roll(h * 8 * D2R)), topSide, gripY: BATTING_GRIP.physicsGripY };
  }
  const carried = V(lerp(sx * lerp(0.29, 0.25, pace), sx * .2, reach), lerp(lerp(0.86, 1.0, pace) + beat * 0.07 * pace, .40, reach), lerp(lerp(0.16, 0.27, pace) + beat * lerp(0.1, 0.2, pace), .56, reach));
  const batQuat = pitch(lerp(lerp(-16, -38, pace) - beat * 10 * pace, -35, reach) * D2R).multiply(roll(h * 8 * D2R));
  let gripY = BATTING_GRIP.physicsGripY;
  if (rest > 0) {
    const hold = V(sx * REST.hand[0], REST.hand[1], REST.hand[2]), blade = V(sx * REST.toe[0], REST.toe[1], REST.toe[2]).sub(hold);
    batQuat.slerp(batQuatFromBlade(blade), rest); gripY = lerp(gripY, blade.length() - BAT_BELOW, rest);
    // The hand is told by its wrist, which lies above and behind the handle it holds.
    carried.lerp(hold.add(V(0, REST.wrist[0], REST.wrist[1])), rest);
  }
  applyArms(rig, [{ side: topSide, pos: carried, fingers: V(0, lerp(-.6 * reach, -.35, rest), 1) }], 0.5);
  rig.grip(topSide, 0.9);
  return { batQuat, topSide, gripY };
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

/** Under a high ball, waiting for it to come down: knees soft, eyes up, both hands together before the face with the fingers up. The arms go out
 * to the ball only at the end. (He stood there with both arms stretched out in front of him.) */
export function poseUnderBall(rig: HumanRig, t: number) {
  const sway = Math.sin(t * 2.6) * .008;
  applyBody(rig, { turn: 0, lean: -5 * D2R, drop: .07 + sway, shift: .01, footL: V(.19, FOOT_Y, .10), footR: V(-.19, FOOT_Y, -.06), footYawL: 12 * D2R, footYawR: -14 * D2R, headYaw: 0, headPitch: -.42 });
  applyArms(rig, (['l', 'r'] as const).map(side => { const s = side === 'l' ? 1 : -1; return { side, pos: V(s * .115, 1.36 + sway, .27), fingers: V(-s * .18, 1, .18), palm: V(-s * .25, .25, 1), pole: V(s * .8, -1, .1) }; }), .4);
  rig.grip('l', .28); rig.grip('r', .28);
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

// ---- Live (tracked) batting ------------------------------------------------------------------------------------

/**
 * Bat orientation (character frame) from the blade direction. With the toe down the face looks at the bowler; from there it goes round with
 * the bat by the shortest way, so lifted straight back it looks at the ground, as in the hands of a batter. (It was turned to the bowler
 * whatever the bat did, and above the level that is the wrong side of it.)
 */
export function batQuatFromBlade(blade: THREE.Vector3): THREE.Quaternion {
  const down = blade.clone().normalize();
  if (down.y > .9999) return new THREE.Quaternion().setFromAxisAngle(V(1, 0, 0), Math.PI);
  return new THREE.Quaternion().setFromUnitVectors(V(0, -1, 0), down);
}
/**
 * In the waiting stance of the clip the whole grip, both hands and the bat, is rolled a quarter turn too far round the handle: the bat's
 * back looked to the off side. A batter waits with the face open to the off side, and the wrists bring it round to the bowler on the way
 * down. `progress`: of the stroke, 0 in the stance; the ball is met at .42.
 */
export const STANCE_ROLL = -97 * D2R;
export const stanceRoll = (progress: number) => STANCE_ROLL * (1 - smooth(clamp((progress - .05) / .24, 0, 1)));

/**
 * Retarget the tracked bat onto the batter (character frame). The body follows the hands: shoulders turn toward the
 * grip, the batter crouches for low hands and strides for forward hands. Both hands hold one handle reference.
 * Live input always wins over canned shot clips.
 */
const liveState = new WeakMap<HumanRig, { turn: number; at: number; rate: number }>();

export function poseBatterLive(rig: HumanRig, grip: THREE.Vector3, blade: THREE.Vector3, hand: 'left' | 'right'): BatterPose {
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
  const topSide = frontL ? 'l' : 'r';
  // Coordinated swing: the shoulders open as the blade comes through toward the leg side, and the hips lead them
  // (kinematic sequence: pelvis rotation runs ahead of the thorax in the downswing), from the turn's rate.
  const bl = blade.clone().normalize(), through = THREE.MathUtils.clamp(-bl.x * h * Math.hypot(bl.x, bl.z), -1, 1);
  body.turn = THREE.MathUtils.clamp(body.turn / D2R / h + through * 40, -85, 70) * D2R * h;
  const now = performance.now(), st = liveState.get(rig) ?? { turn: body.turn, at: now, rate: 0 };
  const dt = Math.min(0.1, Math.max(1e-3, (now - st.at) / 1000));
  st.rate += ((body.turn - st.turn) / dt - st.rate) * Math.min(1, dt * 12); st.turn = body.turn; st.at = now; liveState.set(rig, st);
  body.hipTurn = THREE.MathUtils.clamp(body.turn * 0.55 + THREE.MathUtils.clamp(st.rate * 0.07, -0.35, 0.35), -1.2, 1.2);
  body.headYaw = THREE.MathUtils.clamp(-body.turn * 0.8, -1.2, 1.2);
  applyBody(rig, body);
  const batQuat = batQuatFromBlade(blade);
  const batOrigin = originFromGrip(grip, batQuat);
  seatHands(rig, batQuat, batOrigin, topSide, body);
  return { batQuat, batOrigin, topSide };
}

// ---- Motion V3: full-body live batting --------------------------------------------------------------------------

/** Tracked body, character frame (root faces the bowler). Angles in radians; feet are ankle targets (character frame). */
export type LiveBody = {
  bends?: BodyPose['bends'];
  hipsTurn: number; shouldersTurn: number; leanFwd: number; leanSide: number; drop: number;
  headYaw: number; headPitch: number; headRoll: number;
  /** Ankle targets in the character frame, or null to use the bat-driven stance (Compact framing: legs not visible). */
  footL: THREE.Vector3 | null; footR: THREE.Vector3 | null;
  planted?: [boolean, boolean];
  weight?: number | null;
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
export function poseBatterBody(rig: HumanRig, grip: THREE.Vector3, blade: THREE.Vector3, hand: 'left' | 'right', b: LiveBody): BatterPose {
  const h = hand === 'left' ? -1 : 1, frontL = h === 1;
  const C = THREE.MathUtils.clamp;
  const hipsTurn = C(b.hipsTurn, -2.0, 2.0);
  // A turn across the camera's ±180° boundary must preserve the short twist.
  const relative = (a:number,b:number) => Math.atan2(Math.sin(a-b),Math.cos(a-b));
  const turn = hipsTurn + C(relative(b.shouldersTurn,b.hipsTurn), -60 * D2R, 60 * D2R);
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
    turn, hipTurn: hipsTurn, bends:b.bends,
    lean: C(b.leanFwd, -25 * D2R, 65 * D2R), sideLean: C(b.leanSide, -35 * D2R, 35 * D2R),
    drop: C(b.drop, 0, 0.55), shift: 0,
    footL: foot(b.footL, frontL, b.footInfluence?.[0]), footR: foot(b.footR, !frontL, b.footInfluence?.[1]),
    footYawL: footYaw(b.footHeading?.[0], stanceYaw(frontL), b.footInfluence?.[0]),
    footYawR: footYaw(b.footHeading?.[1], stanceYaw(!frontL), b.footInfluence?.[1]),
    trackedHead: true, headYaw: turn + C(relative(b.headYaw,b.shouldersTurn), -80 * D2R, 80 * D2R), headPitch: C(b.headPitch, -40 * D2R, 50 * D2R), headRoll: C(b.headRoll, -35 * D2R, 35 * D2R),
  };
  // Most weight transfer already comes from the tracked pelvis. Add a small
  // balance correction toward the loaded ankle only for an asymmetric stance.
  const contact = (i: 0 | 1) => b.planted?.[i] && (i ? b.footR : b.footL)
    ? b.footInfluence?.[i] ?? 1 : 0;
  const left = contact(0), right = contact(1);
  if (b.weight != null) {
    const bias = C(2 * b.weight - 1, -1, 1);
    const ankle = bias > 0 ? body.footR : body.footL;
    const amount = Math.abs(bias) * (bias > 0 ? right : left);
    const k = amount * Math.min(.15, .03 / Math.max(.001, Math.hypot(ankle.x, ankle.z)));
    body.side = ankle.x * k;
    body.shift = ankle.z * k;
  }
  applyBody(rig, body, [left, right]);
  const batQuat = batQuatFromBlade(blade);
  const topSide = frontL ? 'l' : 'r';
  const batOrigin = originFromGrip(grip, batQuat);
  seatHands(rig, batQuat, batOrigin, topSide, body, false, b.freeHand);
  return { batQuat, batOrigin, topSide };
}

/** Short reverse or lateral strides under a catch, with the hands ready and the chest open. */
export function poseTrackingStep(rig: HumanRig, distance: number, forward: number, lateral: number, high: boolean) {
  const phase = distance * Math.PI * 2 / 1.2;
  const reach = .23 * Math.sin(phase), lift = Math.cos(phase);
  const step = (side: number) => V(side * (.14 + lateral * reach * .48),
    FOOT_Y + .085 * Math.max(0, side * lift), side * forward * reach);
  applyBody(rig, {
    turn: 0, lean: high ? -.06 : .13, drop: .085 + .025 * Math.abs(lift), shift: 0,
    footL: step(1), footR: step(-1), footYawL: .1, footYawR: -.1, headYaw: 0, headPitch: high ? -.29 : .04,
  });
  // Hands before the face for a ball in the air, else at the belt; never both arms straight out in front of him.
  applyArms(rig, (['l', 'r'] as const).map(side => { const s = side === 'l' ? 1 : -1; return high
    ? { side, pos: V(s * .15, 1.33, .27), fingers: V(-s * .15, 1, .25), palm: V(-s * .25, .15, 1), pole: V(s * .8, -1, .1) }
    : { side, pos: V(s * .23, .95, .27), fingers: V(-s * .1, -.25, 1) }; }), .4);
}
