import { MathUtils, Quaternion, Vector3, type Object3D } from 'three';

const PLANT_HEIGHT = 0.04;
const PLANT_SPEED = 0.25;
const BLEND_TIME = 0.08;
const EPSILON = 1e-6;

/** Track and correct one ankle. Call after sampling a fresh pose or restoring the previous correction. */
export class FootLock {
  private readonly previous = new Vector3();
  private readonly anchor = new Vector3();
  private readonly ankle = new Vector3();
  private readonly hip = new Vector3();
  private readonly knee = new Vector3();
  private readonly axis = new Vector3();
  private readonly lastPole = new Vector3();
  private readonly pole = new Vector3();
  private readonly target = new Vector3();
  private readonly from = new Vector3();
  private readonly to = new Vector3();
  private readonly footWorld = new Quaternion();
  private readonly rotation = new Quaternion();
  private readonly parentInverse = new Quaternion();
  private readonly thighPose = new Quaternion();
  private readonly calfPose = new Quaternion();
  private readonly footPose = new Quaternion();
  private sampled = false;
  private planted = false;
  private blend = 0;
  private corrected = false;
  /** Letting go: from where the foot was drawn to where the pose has it, as a small step (m, s). */
  private readonly drawn = new Vector3();
  private readonly offset = new Vector3();
  private stepTime = 0;
  private stepLength = 0;
  private stepAt = 0;

  constructor(
    private readonly thigh: Object3D,
    private readonly calf: Object3D,
    private readonly foot: Object3D,
    private readonly footForward: Vector3,
  ) {}

  reset() {
    this.lastPole.set(0,0,0);
    this.sampled = this.planted = false;
    this.blend = this.stepTime = 0;
  }

  restore() {
    if (!this.corrected) return;
    this.thigh.quaternion.copy(this.thighPose);
    this.calf.quaternion.copy(this.calfPose);
    this.foot.quaternion.copy(this.footPose);
    this.corrected = false;
  }

  /** `groundAnkle` is the altitude of the ankle joint when the shoe is on the turf. */
  update(dt: number, groundAnkle: number, enabled = true, contact?: boolean): boolean {
    this.foot.getWorldPosition(this.ankle);
    const delta = this.sampled ? this.ankle.distanceTo(this.previous) : Infinity;
    const height = this.ankle.y - groundAnkle;
    const teleported = this.sampled && delta > 0.5;
    if (teleported) this.reset();
    // Acquire on a quiet contact. Hysteresis lets the lock absorb root drift until lift-off or a deliberate step.
    const plant = enabled && (contact ?? (this.planted
      ? height <= 0.065 && this.ankle.distanceToSquared(this.anchor) <= 0.18 ** 2
      : height <= PLANT_HEIGHT && dt > 0 && delta / dt < PLANT_SPEED));
    if (plant && !this.planted) {
      // The low-speed test already observed two contact samples. Pin the first
      // one immediately instead of letting the foot skate through an 80 ms fade.
      const quiet = contact === undefined && this.previous.y <= groundAnkle + PLANT_HEIGHT;
      this.anchor.copy(quiet ? this.previous : this.ankle);
      if (quiet) this.blend = 1;
      // Still finishing the last step: it lands where it is drawn, instead of sliding on to the pose's own spot.
      if (this.stepTime) { this.anchor.set(this.drawn.x, this.ankle.y, this.drawn.z); this.blend = 1; this.stepTime = 0; }
      this.lastPole.set(0,0,0);
    }
    if (this.planted && !plant && dt > 0) {
      // Up to 18 cm used to vanish in one frame. The foot now goes with the pose and closes the gap as a short step. One
      // that is already flying into a stride is let go at once: held back, it would trail behind the run.
      this.offset.subVectors(this.drawn, this.ankle).multiplyScalar(1 - MathUtils.smoothstep(Math.hypot(this.ankle.x - this.previous.x, this.ankle.z - this.previous.z) / dt, 3.5, 8));
      this.stepLength = this.offset.length();
      this.stepTime = this.stepLength > .002 ? MathUtils.clamp(this.stepLength / 1.2, BLEND_TIME, .16) : 0;
      this.stepAt = 0;
    }
    this.planted = plant;
    this.previous.copy(this.ankle);
    this.sampled = true;
    this.blend = plant ? Math.min(1, this.blend + dt / BLEND_TIME) : 0;
    if (plant) {
      const weight = MathUtils.smoothstep(this.blend, 0, 1);
      this.drawn.copy(this.ankle).lerp(this.anchor, weight);
      return this.pin(this.anchor, weight);
    }
    if (!this.stepTime) return false;
    this.stepAt += dt;
    if (this.stepAt >= this.stepTime) { this.stepTime = 0; return false; }
    const k = this.stepAt / this.stepTime;
    this.drawn.copy(this.ankle).addScaledVector(this.offset, 1 - MathUtils.smoothstep(k, 0, 1));
    this.drawn.y += Math.sin(Math.PI * k) * Math.max(0, this.stepLength - .05) * .3;
    return this.pin(this.drawn, 1);
  }

  /** Apply an authored contact, preserving the sampled shoe rotation for the pivot. */
  pin(position: Vector3, weight: number): boolean {
    if (weight <= 0) return false;
    this.foot.getWorldPosition(this.ankle);
    this.target.copy(this.ankle).lerp(position, weight);
    if (this.target.distanceToSquared(this.ankle) < EPSILON ** 2) return false;
    this.thigh.getWorldPosition(this.hip);
    this.calf.getWorldPosition(this.knee);
    const upper = this.hip.distanceTo(this.knee), lower = this.knee.distanceTo(this.ankle);
    if (Math.min(upper, lower) <= EPSILON) return false;
    this.axis.subVectors(this.target, this.hip);
    const reach = this.axis.length();
    if (reach <= EPSILON) return false;
    this.axis.multiplyScalar(1 / reach);
    const distance = MathUtils.clamp(reach, Math.abs(upper - lower) + EPSILON, upper + lower - EPSILON);
    this.foot.getWorldQuaternion(this.footWorld);
    this.pole.copy(this.footForward).applyQuaternion(this.footWorld);
    // Preserve the animated knee plane when it already bends forward, including the batter's side-on stance.
    this.to.subVectors(this.knee, this.hip);
    this.to.addScaledVector(this.axis, -this.to.dot(this.axis));
    if (this.to.dot(this.pole) > EPSILON) this.pole.copy(this.to);
    this.pole.addScaledVector(this.axis, -this.pole.dot(this.axis));
    if (this.pole.lengthSq() < EPSILON ** 2) {
      this.pole.set(Math.abs(this.axis.x) < 0.9 ? 1 : 0, 0, Math.abs(this.axis.x) < 0.9 ? 0 : 1);
      this.pole.addScaledVector(this.axis, -this.pole.dot(this.axis));
    }
    // At full extension the projected knee vector becomes ill-conditioned.
    // Transport the last stable bend direction onto the new leg plane.
    this.lastPole.addScaledVector(this.axis,-this.lastPole.dot(this.axis));
    if(this.lastPole.lengthSq()>.01){
      const trust=MathUtils.smoothstep(this.to.length(),.005,.05);
      this.pole.normalize().lerp(this.lastPole.normalize(),1-trust);
    }
    this.lastPole.copy(this.pole).normalize();
    const along = (upper * upper - lower * lower + distance * distance) / (2 * distance);
    const bend = Math.sqrt(Math.max(0, upper * upper - along * along));
    this.target.copy(this.hip).addScaledVector(this.axis, along).addScaledVector(this.pole.normalize(), bend);
    if (!this.corrected) {
      this.thighPose.copy(this.thigh.quaternion);
      this.calfPose.copy(this.calf.quaternion);
      this.footPose.copy(this.foot.quaternion);
      this.corrected = true;
    }
    this.aim(this.thigh, this.calf, this.hip, this.target);
    this.target.copy(this.hip).addScaledVector(this.axis, distance);
    this.calf.getWorldPosition(this.knee);
    this.aim(this.calf, this.foot, this.knee, this.target);
    this.setWorld(this.foot, this.footWorld);
    return true;
  }

  private aim(bone: Object3D, child: Object3D, origin: Vector3, target: Vector3) {
    child.getWorldPosition(this.from).sub(origin).normalize();
    this.to.subVectors(target, origin).normalize();
    this.rotation.setFromUnitVectors(this.from, this.to);
    bone.getWorldQuaternion(this.directionRotation);
    this.setWorld(bone, this.rotation.multiply(this.directionRotation));
  }

  private readonly directionRotation = new Quaternion();

  private setWorld(bone: Object3D, world: Quaternion) {
    bone.parent!.getWorldQuaternion(this.parentInverse).invert();
    bone.quaternion.copy(this.parentInverse.multiply(world));
  }
}
