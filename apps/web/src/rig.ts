import * as THREE from 'three';
import { BATTING_GRIP } from './battingGrip';

/**
 * Procedural pose layer for the shared Quaternius rig (T-pose rest, character faces local +Z).
 * Bones are posed top-down each frame: torso/spine deltas, planted-foot leg IK, and arm IK onto
 * targets (bat grip, ball release). Nothing here is free-running: callers pass a pure pose value.
 */

const _q = new THREE.Quaternion();
const _q2 = new THREE.Quaternion();
const _v = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _v3 = new THREE.Vector3();
const _m = new THREE.Matrix4();

export type Side = 'l' | 'r';
/** The thumb bends about its bone's z axis (one way on the left hand, the other way on the right), the fingers about x (the same way on
 * both). All of them turned about z before: a closing hand fanned its fingers out sideways. */
export const CURL_AXIS = new THREE.Vector3(0, 0, 1);
export const FINGER_AXIS = new THREE.Vector3(1, 0, 0);

type BoneInfo = { bone: THREE.Bone; restLocalQ: THREE.Quaternion; restLocalP: THREE.Vector3; restRootQ: THREE.Quaternion };

export function setWorldQuaternion(bone: THREE.Object3D, world: THREE.Quaternion) {
  bone.parent!.getWorldQuaternion(_q2).invert();
  bone.quaternion.copy(_q2.multiply(world));
  bone.updateWorldMatrix(false, false);
}

/** Rotate `bone` so the direction toward `child` points at `desired` (both world positions). */
function aim(bone: THREE.Object3D, child: THREE.Object3D, desired: THREE.Vector3) {

  const from = bone.getWorldPosition(_v);
  const cur = child.getWorldPosition(_v2).sub(from).normalize();
  const want = _v3.copy(desired).sub(from).normalize();
  _q.setFromUnitVectors(cur, want);
  const world = bone.getWorldQuaternion(new THREE.Quaternion());
  setWorldQuaternion(bone, world.premultiply(_q));
}

export class HumanRig {
  readonly root: THREE.Object3D;
  private bones = new Map<string, BoneInfo>();
  private lens = new Map<string, number>();
  private rootQ = new THREE.Quaternion();
  private restPelvisLocal = new THREE.Vector3();
  private handFrames = new Map<Side, { fingers: THREE.Vector3; palm: THREE.Vector3 }>();
  private restScale: number;

  constructor(root: THREE.Object3D) {
    this.root = root;
    root.traverse(o => { if (o instanceof THREE.SkinnedMesh) o.skeleton.pose(); });
    root.updateMatrixWorld(true);
    this.restScale = root.getWorldScale(new THREE.Vector3()).x;
    const rootInv = root.getWorldQuaternion(new THREE.Quaternion()).invert();
    root.traverse(o => {
      if (!(o instanceof THREE.Bone)) return;
      const wq = o.getWorldQuaternion(new THREE.Quaternion());
      this.bones.set(o.name, { bone: o, restLocalQ: o.quaternion.clone(), restLocalP: o.position.clone(), restRootQ: rootInv.clone().multiply(wq) });
    });
    for (const [a, b] of [['upperarm_l', 'lowerarm_l'], ['lowerarm_l', 'hand_l'], ['upperarm_r', 'lowerarm_r'], ['lowerarm_r', 'hand_r'], ['thigh_l', 'calf_l'], ['calf_l', 'foot_l'], ['thigh_r', 'calf_r'], ['calf_r', 'foot_r']]) {
      this.lens.set(a, this.b(a).getWorldPosition(_v).distanceTo(this.b(b).getWorldPosition(_v2)));
    }
    this.restPelvisLocal.copy(root.worldToLocal(this.b('pelvis').getWorldPosition(new THREE.Vector3())));
    for (const side of ['l', 'r'] as const) {
      const fingers = this.b(`middle_01_${side}`).position.clone().normalize();
      const across = this.b(`index_01_${side}`).position.clone().sub(this.b(`pinky_01_${side}`).position);
      const palm = fingers.clone().cross(across).normalize().multiplyScalar(side === 'l' ? 1 : -1);
      this.handFrames.set(side, { fingers, palm });
    }
  }

  b(name: string): THREE.Bone { return this.bones.get(name)!.bone; }
  restPosition(name:string) { return this.bones.get(name)!.restLocalP; }
  restRotation(name:string) { return this.bones.get(name)!.restLocalQ; }
  restRootQuat(name: string) { return this.bones.get(name)!.restRootQ; }

  /** Save local bone transforms for a time-based crossfade across different pose sources. */
  capturePose() {
    return [...this.bones.values()].map(({ bone }) => ({
      bone, position: bone.position.clone(), quaternion: bone.quaternion.clone(),
    }));
  }

  /** World position of character-local point. */
  toWorld(p: THREE.Vector3, out = new THREE.Vector3()) { return out.copy(p).applyMatrix4(this.root.matrixWorld); }
  toWorldQuat(q: THREE.Quaternion, out = new THREE.Quaternion()) { return out.copy(this.root.getWorldQuaternion(new THREE.Quaternion())).multiply(q); }

  reset(updateChildren = true) {
    this.bones.forEach(i => { i.bone.quaternion.copy(i.restLocalQ); i.bone.position.copy(i.restLocalP); });
    if (updateChildren) this.root.updateMatrixWorld(true);
    this.root.getWorldQuaternion(this.rootQ);
  }

  /** Orient `bone` to (delta in character frame) * (rest orientation in character frame). */
  orient(name: string, deltaChar: THREE.Quaternion) {
    const info = this.bones.get(name)!;
    const world = this.rootQ.clone().multiply(deltaChar).multiply(info.restRootQ);
    setWorldQuaternion(info.bone, world);
  }

  /** Rotate a bone about its own local axis relative to its rest pose (used for finger curl). */
  curl(name: string, axis: THREE.Vector3, angle: number) {
    const info = this.bones.get(name);
    if (!info) return;
    info.bone.quaternion.copy(info.restLocalQ).multiply(_q.setFromAxisAngle(axis, angle));
  }

  /** Close one hand: amount 0 = rest (flat), 1 = wrapped around a handle. */
  grip(side: Side, amount: number) {
    const a = amount, sg = side === 'l' ? 1 : -1;
    for (const f of ['index', 'middle', 'ring', 'pinky']) {
      this.curl(`${f}_01_${side}`, FINGER_AXIS, a * 1.2);
      this.curl(`${f}_02_${side}`, FINGER_AXIS, a * 1.5);
      this.curl(`${f}_03_${side}`, FINGER_AXIS, a * 1.1);
    }
    this.curl(`thumb_02_${side}`, CURL_AXIS, sg * a * 0.6);
    this.curl(`thumb_03_${side}`, CURL_AXIS, sg * a * 0.5);
  }

  batGrip(side: Side, top: boolean, defend: boolean) {
    const frame = this.handFrames.get(side)!;
    const restHand = this.restRootQuat(`hand_${side}`);
    const fingerAxis = frame.fingers.clone().cross(frame.palm).applyQuaternion(restHand);
    const pressure = top ? 1 : BATTING_GRIP.bottomPressure;
    for (const [finger, angles] of Object.entries(BATTING_GRIP.fingerCurl)) {
      const amount = !top && defend && finger === 'ring' ? BATTING_GRIP.defenceRing
        : !top && defend && finger === 'pinky' ? BATTING_GRIP.defencePinky : pressure;
      angles.forEach((angle, i) => {
        const name = `${finger}_0${i + 1}_${side}`;
        this.curl(name, fingerAxis.clone().applyQuaternion(this.restRootQuat(name).clone().invert()), angle * amount);
      });
    }
    // The thumb goes from the web round the other side of the handle, a little down it, and closes the ring with the fingers.
    const up = frame.palm.clone().cross(frame.fingers).multiplyScalar(side === 'l' ? 1 : -1);
    const [forward, axial, inward] = BATTING_GRIP.hold.thumb;
    const direction = frame.fingers.clone().multiplyScalar(forward).addScaledVector(up, axial)
      .addScaledVector(frame.palm, inward).normalize();
    const thumbName = `thumb_01_${side}`;
    const thumb = this.bones.get(thumbName)!;
    const neutral = new THREE.Vector3(0, 1, 0).applyQuaternion(thumb.restLocalQ);
    const opposition = new THREE.Quaternion().setFromUnitVectors(neutral, direction);
    thumb.bone.quaternion.copy(thumb.restLocalQ).premultiply(opposition);
    const flex = frame.palm.clone().cross(direction);
    for (let i = 2; i <= 3; i++) {
      const name = `thumb_0${i}_${side}`;
      const opposed = opposition.clone().multiply(restHand.clone().invert()).multiply(this.restRootQuat(name));
      this.curl(name, flex.clone().applyQuaternion(opposed.invert()).normalize(), BATTING_GRIP.hold.thumbFlexion[i - 2]);
    }
  }

  private readonly restThumbs = new Map<Side, THREE.Quaternion>();
  /** A hand at rest: half closed, the thumb by the fingers. */
  relax(side: Side) {
    const sign = side === 'l' ? 1 : -1;
    this.grip(side, .38);
    this.curl(`index_01_${side}`, FINGER_AXIS, .30); // each finger a little more than the one before
    this.curl(`pinky_01_${side}`, FINGER_AXIS, .62);
    // The skeleton was built with the thumb spread: here it lies along the forefinger, a little into the palm.
    let thumb = this.restThumbs.get(side);
    if (!thumb) {
      const { fingers, palm } = this.handFrames.get(side)!, rest = this.restRotation(`thumb_01_${side}`), beside = palm.clone().cross(fingers).multiplyScalar(sign);
      const way = fingers.clone().addScaledVector(beside, .26).addScaledVector(palm, .16).normalize();
      this.restThumbs.set(side, thumb = new THREE.Quaternion().setFromUnitVectors(_v.set(0, 1, 0).applyQuaternion(rest), way).multiply(rest));
    }
    this.b(`thumb_01_${side}`).quaternion.copy(thumb);
  }

  palmNormal(side: Side) {
    return this.handFrames.get(side)!.palm.clone().applyQuaternion(this.b(`hand_${side}`).getWorldQuaternion(new THREE.Quaternion()));
  }

  handQuaternion(side: Side, fingerDir: THREE.Vector3, palmNormal: THREE.Vector3) {
    const basis = (fingers: THREE.Vector3, palm: THREE.Vector3) => {
      const x = fingers.clone().normalize();
      const z = palm.clone().addScaledVector(x, -palm.dot(x)).normalize();
      return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, z.clone().cross(x), z));
    };
    const rest = this.handFrames.get(side)!;
    return basis(fingerDir, palmNormal).multiply(basis(rest.fingers, rest.palm).invert());
  }

  /**
   * Upper arm and forearm turned about their own length so that the elbow bends the way an elbow does. The solver only points them, by the
   * shortest turn from wherever they were, and an arm moved far was wrung: a crease across the elbow, a torn hem on the sleeve.
   */
  rollArm(side: Side) {
    const at = (n: string) => this.b(n).getWorldPosition(new THREE.Vector3()), names = [`upperarm_${side}`, `lowerarm_${side}`, `hand_${side}`] as const, [S, E, W] = names.map(at);
    const u = E.clone().sub(S).normalize(), f = W.sub(E).normalize(), hinge = u.clone().cross(f), bent = hinge.length();
    const sure = THREE.MathUtils.smoothstep(bent, .06, .3); // a straight arm does not say which way its elbow points
    if (sure <= 0) return;
    hinge.normalize();
    // At rest the arms lie out to the sides and bend forward.
    const rest = new THREE.Vector3(0, side === 'l' ? -1 : 1, 0), frame = (x: THREE.Vector3, n: THREE.Vector3) => { const z = n.clone().addScaledVector(x, -n.dot(x)).normalize(); return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, z.clone().cross(x), z)); };
    [u, f].forEach((way, i) => {
      const bone = this.b(names[i]), was = this.restPosition(names[i + 1]).clone().normalize().applyQuaternion(this.restRootQuat(names[i]));
      const want = frame(way, hinge).multiply(frame(was, rest).invert()).multiply(this.restRootQuat(names[i]));
      setWorldQuaternion(bone, bone.getWorldQuaternion(new THREE.Quaternion()).slerp(want, sure));
    });
  }

  /** Roll the forearm about its own long axis, then set the hand's full target frame. */
  orientHand(side: Side, fingerDir: THREE.Vector3, palmNormal: THREE.Vector3) {
    const hand = this.b(`hand_${side}`), forearm = this.b(`lowerarm_${side}`);
    this.aimAt(hand.name, `middle_01_${side}`, fingerDir);
    const want = this.handQuaternion(side, fingerDir, palmNormal);
    const delta = want.clone().multiply(hand.getWorldQuaternion(new THREE.Quaternion()).invert());
    const axis = hand.getWorldPosition(new THREE.Vector3()).sub(forearm.getWorldPosition(new THREE.Vector3())).normalize();
    let twist = 2 * Math.atan2(axis.dot(new THREE.Vector3(delta.x, delta.y, delta.z)), delta.w);
    twist = Math.atan2(Math.sin(twist), Math.cos(twist));
    const share = THREE.MathUtils.clamp(twist * BATTING_GRIP.forearmShare, -80 * D2R, 80 * D2R);
    setWorldQuaternion(forearm, forearm.getWorldQuaternion(new THREE.Quaternion())
      .premultiply(new THREE.Quaternion().setFromAxisAngle(axis, share)));
    setWorldQuaternion(hand, want);
  }

  /** Upper + lower limb length (m), from the rest skeleton. */
  limbLength(side: Side, limb: 'arm' | 'leg'): number {
    const [a, m] = limb === 'arm' ? [`upperarm_${side}`, `lowerarm_${side}`] : [`thigh_${side}`, `calf_${side}`];
    return (this.lens.get(a)! + this.lens.get(m)!) * this.root.getWorldScale(new THREE.Vector3()).x / this.restScale;
  }

  /** Move the pelvis to its rest position plus a character-frame offset. */
  offsetPelvis(offsetChar: THREE.Vector3, updateChildren = true) {
    const pelvis = this.b('pelvis');
    const target = this.toWorld(this.restPelvisLocal.clone().add(offsetChar));
    pelvis.parent!.updateWorldMatrix(true, false);
    pelvis.position.copy(pelvis.parent!.worldToLocal(target));
    if (updateChildren) pelvis.updateMatrixWorld(true);
    else pelvis.updateWorldMatrix(false, false);
  }

  translatePelvis(offsetChar: THREE.Vector3) {
    const pelvis = this.b('pelvis');
    const local = this.root.worldToLocal(pelvis.getWorldPosition(new THREE.Vector3()));
    this.offsetPelvis(local.sub(this.restPelvisLocal).add(offsetChar));
  }

  /** Two-bone IK. `target` and `poleDir` are world space. Returns the end bone for orientation. */
  ik(side: Side, limb: 'arm' | 'leg', target: THREE.Vector3, poleDir: THREE.Vector3) {
    const [a, m, e] = limb === 'arm' ? [`upperarm_${side}`, `lowerarm_${side}`, `hand_${side}`] : [`thigh_${side}`, `calf_${side}`, `foot_${side}`];
    const A = this.b(a), M = this.b(m), E = this.b(e);
    const scale = this.root.getWorldScale(new THREE.Vector3()).x / this.restScale;
    const l1 = this.lens.get(a)! * scale, l2 = this.lens.get(m)! * scale;

    const pa = A.getWorldPosition(new THREE.Vector3());
    const toT = target.clone().sub(pa);
    const d = THREE.MathUtils.clamp(toT.length(), Math.abs(l1 - l2) + 1e-3, l1 + l2 - 1e-3);
    const dir = toT.normalize();
    const x = (l1 * l1 - l2 * l2 + d * d) / (2 * d);
    const h = Math.sqrt(Math.max(l1 * l1 - x * x, 0));
    const perp = poleDir.clone().sub(dir.clone().multiplyScalar(poleDir.dot(dir)));
    if (perp.lengthSq() < 1e-8) perp.set(0, -1, 0).sub(dir.clone().multiplyScalar(-dir.y));
    perp.normalize();
    const mid = pa.clone().add(dir.clone().multiplyScalar(x)).add(perp.multiplyScalar(h));
    const end = pa.clone().add(dir.clone().multiplyScalar(d));
    aim(A, M, mid);
    aim(M, E, end);
    return E;
  }

  /** Point `bone` at `child` along `dir` (world). */
  aimAt(bone: string, child: string, dirWorld: THREE.Vector3) {
    const B = this.b(bone);
    aim(B, this.b(child), B.getWorldPosition(new THREE.Vector3()).add(dirWorld));
  }
}

const yaw = (r: number) => new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), r);
const pitch = (r: number) => new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), r);
const roll = (r: number) => new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), r);
export const D2R = Math.PI / 180;

export function guidedPole(base: THREE.Vector3, guide?: {x:number;y:number;z:number}|null) {
  if(!guide) return base;
  const measured=new THREE.Vector3(guide.x,guide.y,guide.z);
  // Avoid an elbow or knee flipping when landmarks swap under occlusion.
  if(base.clone().normalize().dot(measured)<-.35) return base;
  return base.normalize().lerp(measured,.65).normalize();
}

export type BodyPose = {
  bends?: import('../../../packages/body-tracking/bends').Bends;
  /** Total torso turn about vertical (character frame, radians; negative turns to character right). */
  turn: number;
  /** Forward lean of the spine (radians). */
  lean: number;
  /** Pelvis drop and forward shift, metres. */
  drop: number;
  shift: number;
  /** Ankle targets, character frame. */
  footL: THREE.Vector3;
  footR: THREE.Vector3;
  footYawL: number;
  footYawR: number;
  /** Head yaw relative to the character frame (looks at the bowler when 0). */
  headYaw: number;
  headPitch: number;
  /** Motion V3 (optional): pelvis turn separate from the shoulders (`turn` is then the shoulder turn), side lean
   * toward the character's left (radians) and head roll (+ = left ear down). Omitted = previous behaviour. */
  hipTurn?: number;
  sideLean?: number;
  /** Lateral pelvis offset (character frame x, m): the reach solve moves the hips toward the hands. */
  side?: number;
  headRoll?: number;
  trackedHead?: boolean;
};

export function applyBody(rig: HumanRig, p: BodyPose, contacts?: [number, number]) {
  // The live pose reads individual chains through getWorldPosition and
  // getWorldQuaternion. Leave final propagation to the renderer instead of
  // traversing every bone before the torso and limb solvers replace them.
  const updateChildren = !p.trackedHead;
  rig.reset(updateChildren);
  rig.offsetPelvis(new THREE.Vector3(p.side ?? 0, -p.drop, p.shift), updateChildren);
  // Spread torso turn across pelvis and spine; accumulate so children keep their parent's turn.
  const shares: [string, number][] = [['pelvis', 0.35], ['spine_01', 0.2], ['spine_02', 0.2], ['spine_03', 0.25]];
  // With a separate hip turn the pelvis takes it whole and the spine carries the remaining twist (0.3/0.3/0.4).
  const turnShare = (name: string, share: number) => p.hipTurn === undefined ? p.turn * share
    : name === 'pelvis' ? p.hipTurn : (p.turn - p.hipTurn) * (name === 'spine_03' ? 0.4 : 0.3);
  const side = -(p.sideLean ?? 0); // + lean to the character's left = negative roll about +Z
  let cum = new THREE.Quaternion();
  for (const [name, share] of shares) {
    cum = cum.clone().multiply(yaw(turnShare(name, share))).multiply(pitch(p.lean * share)).multiply(roll(side * (name === 'pelvis' ? 0 : share / 0.65)));
    rig.orient(name, cum);
  }
  const hr = -(p.headRoll ?? 0);
  if (p.trackedHead) {
    // orient() sets a character-space rotation. The head needs the full target,
    // with the neck partway from the actual torso toward that target.
    const desired = yaw(p.headYaw).multiply(pitch(p.headPitch)).multiply(roll(hr));
    rig.orient('neck_01', cum.slerp(desired, .4));
    rig.orient('Head', desired);
  } else {
    rig.orient('neck_01', yaw(p.headYaw * 0.4).multiply(pitch(p.headPitch * 0.4)).multiply(roll(hr * 0.4)));
    rig.orient('Head', yaw(p.headYaw * 0.6).multiply(pitch(p.headPitch * 0.6)).multiply(roll(hr * 0.6)));
  }
  // Fit the stance once before the arm reach solve. A wide step may need a
  // little more knee bend to bring both planted ankles within leg reach.
  if (contacts && (contacts[0] || contacts[1])) {
    let lower = 0;
    const scale = rig.root.getWorldScale(new THREE.Vector3()).x;
    for (const side of ['l', 'r'] as const) {
      const influence = contacts[side === 'l' ? 0 : 1];
      if (!influence) continue;
      const foot = side === 'l' ? p.footL : p.footR;
      const hip = rig.root.worldToLocal(rig.b('thigh_' + side).getWorldPosition(new THREE.Vector3()));
      const reach = (rig.limbLength(side, 'leg') - .003) / scale;
      const height = Math.sqrt(Math.max(0, reach ** 2 - (hip.x-foot.x) ** 2 - (hip.z-foot.z) ** 2));
      lower = Math.max(lower, Math.min(.16, hip.y - foot.y - height) * influence);
    }
    if (lower > 0) {
      p.drop += lower;
      rig.offsetPelvis(new THREE.Vector3(p.side ?? 0, -p.drop, p.shift), updateChildren);
    }
  }
  // Legs: planted feet, knees forward along the foot direction.
  for (const side of ['l', 'r'] as Side[]) {
    const foot = side === 'l' ? p.footL : p.footR, fy = side === 'l' ? p.footYawL : p.footYawR;
    const target = rig.toWorld(foot);
    const pole = guidedPole(new THREE.Vector3(0, 0, 1).applyQuaternion(yaw(fy)),p.bends?.[side==="l"?2:3]).applyQuaternion(rig.root.getWorldQuaternion(new THREE.Quaternion()));
    const e = rig.ik(side, 'leg', target, pole);
    setWorldQuaternion(e, rig.toWorldQuat(yaw(fy).multiply(rig.restRootQuat(`foot_${side}`))));
  }
}

export type ArmTarget = { side: Side; pos: THREE.Vector3; fingers: THREE.Vector3; palm?: THREE.Vector3; pole?: THREE.Vector3 };

export function applyArms(rig: HumanRig, targets: ArmTarget[], elbowOut = 0.6) {
  for (const t of targets) {
    const world = rig.toWorld(t.pos);
    const outward = (t.side === 'l' ? -1 : 1) * elbowOut;
    const rootQ = rig.root.getWorldQuaternion(new THREE.Quaternion());
    const pole = (t.pole?.clone() ?? new THREE.Vector3(outward, -1, -0.2)).applyQuaternion(rootQ);
    rig.ik(t.side, 'arm', world, pole);
    const fingerDir = t.fingers.clone().normalize().applyQuaternion(rootQ);
    if (t.palm) { rig.rollArm(t.side); rig.orientHand(t.side, fingerDir, t.palm.clone().applyQuaternion(rootQ)); }
    else rig.aimAt(`hand_${t.side}`, `middle_01_${t.side}`, fingerDir);
  }
}

export { yaw, pitch, roll };
