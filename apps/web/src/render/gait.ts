import { MathUtils, Quaternion, Vector3, type AnimationClip } from 'three';
import type { HumanRig } from '../rig';
import { turn } from './cricketPoses';
import { samplePose } from './samplePose';

/** From this speed on people run (m/s). */
export const RUN_FROM = 2.2;
/** Ground covered by two walking steps (m). */
export const WALK_CYCLE = 1.31;
/**
 * Ground covered by two running steps (m): 1.9 steps a second at a slow jog, 3.8 at 7 m/s, as real runners take. The legs
 * used to go round once every 2.44 m, close to twice as fast as that.
 */
export const runCycle = (speed: number) => 1.6 + .3 * MathUtils.clamp(speed, RUN_FROM, 8.5);
export const cycleLength = (speed: number) => speed > RUN_FROM ? runCycle(speed) : WALK_CYCLE;

/** What the two run clips cover in a cycle (m): fitted so that a planted toe does not slide between 2.6 and 8.2 m/s. */
const SHORT = 1.98, LONG = 5.98;
const LEGS = ['thigh_l', 'calf_l', 'foot_l', 'ball_l', 'thigh_r', 'calf_r', 'foot_r', 'ball_r'] as const;
const kept = LEGS.map(() => new Quaternion()), hips = new Vector3(), up = new Vector3(), toe = new Vector3(), tilt = new Quaternion();
/** Height of the toe joint of a shoe flat on the turf (m). */
const TOE = .034;

const back = new Quaternion(), UPRIGHT = .13;

/**
 * A run at `speed`, `cycles` strides in. The library's run (captured) floats 6 m a cycle and the hand-keyed one covers
 * 2 m: the legs swing between the two as far as the ground asks for, so a planted foot stays on its spot. Both start
 * with the left foot coming down. The upper body is the captured one.
 */
export function poseRunning(rig: HumanRig, short: AnimationClip, long: AnimationClip, cycles: number, speed: number) {
  const w = MathUtils.clamp((runCycle(speed) - SHORT) / (LONG - SHORT), 0, 1);
  samplePose(rig, short, cycles * short.duration, true);
  LEGS.forEach((name, i) => kept[i].copy(rig.b(name).quaternion));
  const pelvis = rig.b('pelvis');
  hips.copy(pelvis.position); tilt.copy(pelvis.quaternion);
  samplePose(rig, long, cycles * long.duration, true);
  LEGS.forEach((name, i) => { const q = rig.b(name).quaternion; q.copy(kept[i].slerp(q, w)); });
  // The hips keep the captured turn, so the body above them does; the thighs take up the difference.
  tilt.slerp(pelvis.quaternion, w).premultiply(back.copy(pelvis.quaternion).invert());
  rig.b('thigh_l').quaternion.premultiply(tilt); rig.b('thigh_r').quaternion.premultiply(tilt);
  pelvis.position.lerp(hips, 1 - w);
  // A sprinter's trunk, not a man falling forwards.
  turn(rig, 'spine_01', -UPRIGHT, 0, 0, true);
  // The clips press the toes 3 to 6 cm into the turf: he comes up by what the lower foot needs.
  rig.root.getWorldPosition(up);
  const size = rig.root.scale.y, low = Math.min(rig.b('ball_l').getWorldPosition(toe).y, rig.b('ball_r').getWorldPosition(toe).y) - up.y;
  if (low < TOE * size) {
    pelvis.parent!.getWorldQuaternion(back).invert();
    pelvis.position.add(up.set(0, (TOE * size - low) / size, 0).applyQuaternion(back));
  }
}

/** The stride he is in as the bowling action begins: the running pose nearest to the action's first frame. */
export const ACTION_STRIDE = .72;
/** Strides still to run between `from` and `to` (s) at the speeds of a run-up, so that it ends on the right foot. */
export function stridesBetween(speedAt: (t: number) => number, from: number, to: number) {
  const steps = 24, dt = Math.max(0, to - from) / steps; let n = 0;
  for (let i = 0; i < steps; i++) { const v = speedAt(from + (i + .5) * dt); n += v * dt / runCycle(v); }
  return n;
}
