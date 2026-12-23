import { MathUtils, Quaternion, Vector3, type AnimationClip } from 'three';
import type { HumanRig } from '../rig';
import { layerPose, samplePose } from './samplePose';

/** From this speed on people run (m/s). */
export const RUN_FROM = 2.2;
/** Ground the recorded strides cover (m, two steps; printed by tools/match_moves.sh). */
const WALK = 1.523, JOG = 2.148, RUN = 2.727;
/** The library's run floats this far in a stride: what a sprint takes its longer legs from. */
const LONG = 5.98;
/** Walking slowly people take shorter steps as well as fewer: a stride grows with about the .42th power of the speed. */
export const walkCycle = (speed: number) => WALK * MathUtils.clamp((speed / 1.24) ** .42, .62, 1.16);
/**
 * Ground covered by two running steps (m): 1.9 steps a second at a slow jog, 3.8 at 7 m/s, as real runners take. The legs
 * used to go round once every 2.44 m, close to twice as fast as that.
 */
export const runCycle = (speed: number) => 1.6 + .3 * MathUtils.clamp(speed, RUN_FROM, 8.5);
export const cycleLength = (speed: number) => speed > RUN_FROM ? runCycle(speed) : walkCycle(speed);

/** The strides everybody shares; each begins with the left foot coming down. Recorded from people, but for `long`. */
export interface Strides { walk: AnimationClip; jog: AnimationClip; run: AnimationClip; long: AnimationClip }

const LEGS = ['thigh_l', 'calf_l', 'foot_l', 'ball_l', 'thigh_r', 'calf_r', 'foot_r', 'ball_r'] as const;
const kept = LEGS.map(() => new Quaternion()), hips = new Vector3(), up = new Vector3(), toe = new Vector3(), tilt = new Quaternion(), back = new Quaternion();
/** Height of the toe joint of a shoe flat on the turf (m). */
const TOE = .034;

/** Walking at `speed`, `cycles` strides in: the legs swing as wide as the ground asks for. */
export function poseWalking(rig: HumanRig, { walk }: Strides, cycles: number, speed: number) {
  samplePose(rig, walk, cycles * walk.duration, true);
  const wide = walkCycle(speed) / WALK;
  if (Math.abs(wide - 1) > .01) for (const name of LEGS) if (!name.startsWith('ball')) { const q = rig.b(name).quaternion; back.copy(rig.restRotation(name)).slerp(q, wide); q.copy(back); }
  land(rig, true);
}

/**
 * A run at `speed`, `cycles` strides in: between a jog and a run as they were recorded, and for a sprint the legs reach on towards
 * the library's. They swing as far as the ground asks for, so a planted foot stays on its spot.
 */
export function poseRunning(rig: HumanRig, { jog, run, long }: Strides, cycles: number, speed: number) {
  const cover = runCycle(speed), pelvis = rig.b('pelvis');
  if (cover < RUN) {
    samplePose(rig, jog, cycles * jog.duration, true);
    layerPose(rig, run, cycles * run.duration, MathUtils.clamp((cover - JOG) / (RUN - JOG), 0, 1));
  } else {
    const w = MathUtils.clamp((cover - RUN) / (LONG - RUN), 0, 1);
    samplePose(rig, long, cycles * long.duration, true);
    LEGS.forEach((name, i) => kept[i].copy(rig.b(name).quaternion));
    hips.copy(pelvis.position); tilt.copy(pelvis.quaternion);
    samplePose(rig, run, cycles * run.duration, true);
    LEGS.forEach((name, i) => rig.b(name).quaternion.slerp(kept[i], w));
    // The hips keep the recorded turn, so the body above them does; the thighs take up the difference.
    tilt.slerp(pelvis.quaternion, 1 - w).premultiply(back.copy(pelvis.quaternion).invert());
    rig.b('thigh_l').quaternion.premultiply(tilt); rig.b('thigh_r').quaternion.premultiply(tilt);
    pelvis.position.lerp(hips, w);
  }
  land(rig, false);
}

/** Nobody's toes go into the turf; and who walks always has a foot on it. */
function land(rig: HumanRig, always: boolean) {
  rig.root.getWorldPosition(up);
  const pelvis = rig.b('pelvis'), size = rig.root.scale.y, low = Math.min(rig.b('ball_l').getWorldPosition(toe).y, rig.b('ball_r').getWorldPosition(toe).y) - up.y;
  if (low < TOE * size || always) {
    pelvis.parent!.getWorldQuaternion(back).invert();
    pelvis.position.add(up.set(0, (TOE * size - low) / size, 0).applyQuaternion(back));
  }
}

/** The stride he is in as the bowling action begins: the running pose nearest to the action's first frame. */
export const ACTION_STRIDE = .86;
/** Strides still to run between `from` and `to` (s) at the speeds of a run-up, so that it ends on the right foot. */
export function stridesBetween(speedAt: (t: number) => number, from: number, to: number) {
  const steps = 24, dt = Math.max(0, to - from) / steps; let n = 0;
  for (let i = 0; i < steps; i++) { const v = speedAt(from + (i + .5) * dt); n += v * dt / runCycle(v); }
  return n;
}
