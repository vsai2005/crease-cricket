import { Euler, MathUtils, Quaternion, Vector3, type Object3D } from 'three';

const MAX_YAW = MathUtils.degToRad(70);
const MAX_PITCH = MathUtils.degToRad(35);
const FREQUENCY = 4 / 0.15;

class Spring {
  value = 0;
  private speed = 0;

  step(target: number, dt: number): number {
    // Exact critically damped response to a constant target over this frame.
    const error = this.value - target;
    const impulse = this.speed + FREQUENCY * error;
    const decay = Math.exp(-FREQUENCY * dt);
    this.speed = (this.speed - FREQUENCY * impulse * dt) * decay;
    this.value = target + (error + impulse * dt) * decay;
    return this.value;
  }
}

/** Aim the neck and head from the animated torso, using their actual bind axes. */
export class HeadLookAt {
  private readonly yaw = new Spring();
  private readonly pitch = new Spring();
  private readonly weight = new Spring();
  private readonly torso = new Quaternion();
  private readonly desired = new Quaternion();
  private readonly inverse = new Quaternion();
  private readonly direction = new Vector3();
  private readonly euler = new Euler(0, 0, 0, 'YXZ');
  private readonly neckPose = new Quaternion();
  private readonly headPose = new Quaternion();
  private applied = false;

  constructor(
    private readonly neck: Object3D,
    private readonly head: Object3D,
    private readonly torsoRestInverse: Quaternion,
    private readonly neckRest: Quaternion,
    private readonly headRest: Quaternion,
  ) {}

  restore() {
    if (!this.applied) return;
    this.neck.quaternion.copy(this.neckPose);
    this.head.quaternion.copy(this.headPose);
    this.applied = false;
  }

  /** Pass null to ease back to the authored gaze. */
  update(target: Vector3 | null, dt: number) {
    this.neck.parent!.getWorldQuaternion(this.torso).multiply(this.torsoRestInverse);
    let yaw = this.yaw.value, pitch = this.pitch.value;
    if (target) {
      this.head.getWorldPosition(this.direction);
      this.direction.subVectors(target, this.direction).applyQuaternion(this.inverse.copy(this.torso).invert());
      const { x, y, z } = this.direction;
      if (this.direction.lengthSq() > 1e-8) {
        yaw = MathUtils.clamp(Math.atan2(x, z), -MAX_YAW, MAX_YAW);
        pitch = MathUtils.clamp(-Math.atan2(y, Math.hypot(x, z)), -MAX_PITCH, MAX_PITCH);
      }
    }
    yaw = MathUtils.clamp(this.yaw.step(yaw, dt), -MAX_YAW, MAX_YAW);
    pitch = MathUtils.clamp(this.pitch.step(pitch, dt), -MAX_PITCH, MAX_PITCH);
    const weight = this.weight.step(target ? 1 : 0, dt);
    if (weight < 1e-4) return;
    this.neckPose.copy(this.neck.quaternion);
    this.headPose.copy(this.head.quaternion);
    this.applied = true;
    this.turn(this.neck, this.neckRest, yaw * 0.4, pitch * 0.4, weight);
    this.turn(this.head, this.headRest, yaw, pitch, weight);
  }

  private turn(bone: Object3D, rest: Quaternion, yaw: number, pitch: number, weight: number) {
    this.desired.setFromEuler(this.euler.set(pitch, yaw, 0)).premultiply(this.torso).multiply(rest);
    bone.parent!.getWorldQuaternion(this.inverse).invert();
    bone.quaternion.slerp(this.desired.premultiply(this.inverse), weight);
  }
}
