import { MathUtils } from 'three';
import type { HumanRig } from '../rig';
import { cycleLength } from './gait';

/**
 * A bowler does not stop when the ball has left his hand: the back leg comes through into a step, a few more carry him
 * off the pitch on his own side, and he slows down, ready to field. The recorded action ends with him standing on the
 * spot; pushed along behind the match's bowler he slid down the pitch with both feet side by side.
 */

/** How long he takes to come to a stop after the release (s). A spinner has less to slow down from and walks it out. */
export const runOffSeconds = (pace: boolean) => pace ? 1.75 : 2.1;
/** The back foot comes down this long after the release (s): half a stride after the front one. */
export const STEP_THROUGH = .42;
/** From here on he is in the run altogether; until then something of the action is left in his arms and body. */
export const ACTION_OVER = .86;
/** Shares of his top speed as he lets go, and when he has picked it up and begins to slow down (s). */
const AT_RELEASE = .3, PICKED_UP = .24, SLOWS = .6, COUNT = 1 / 60;

/** His speed `t` seconds after the release, as a share of the fastest. */
const pace = (t: number, stops: number) => t < 0 || t >= stops ? 0 : t < PICKED_UP ? MathUtils.lerp(AT_RELEASE, 1, MathUtils.smoothstep(t, 0, PICKED_UP))
  : t < SLOWS ? 1 : .5 + .5 * Math.cos(Math.PI * (t - SLOWS) / (stops - SLOWS));
/** The ground covered by then, in seconds at the fastest. */
function covered(t: number, stops: number) {
  const up = Math.min(t, PICKED_UP) / PICKED_UP, on = MathUtils.clamp(t, PICKED_UP, SLOWS) - PICKED_UP, off = MathUtils.clamp(t, SLOWS, stops) - SLOWS, long = stops - SLOWS;
  return PICKED_UP * (AT_RELEASE * up + (1 - AT_RELEASE) * (up ** 3 - up ** 4 / 2)) + on + .5 * off + long / (2 * Math.PI) * Math.sin(Math.PI * off / long);
}

export interface RunOff { x: number; z: number; vx: number; vz: number; speed: number; yaw: number; /** Strides, as render/gait.ts counts them: a whole number as the left foot comes down. */ cycles: number }
type Ground = { x: number; z: number };

/** Where his hips are `t` seconds after the release, on the way from `from` (at the release) to `to` (where the match stops him): straight on, then off to his side. */
export function runOff(from: Ground, to: Ground, t: number, stops: number): RunOff {
  const whole = covered(stops, stops), u = MathUtils.clamp(covered(Math.max(0, t), stops) / whole, 0, 1);
  const dx = to.x - from.x, dz = to.z - from.z;
  // A bend that leaves him in the direction of the pitch: its middle point lies straight ahead of him.
  const sx = 2 * u * dx, sz = dz, fast = (time: number) => pace(time, stops) / whole, v = fast(t);
  const at = { x: from.x + u * u * dx, z: from.z + u * dz };
  // Counted in even steps of time from the moment the back foot comes down, so that the strides never run backwards.
  let cycles = .5;
  const ahead = Math.sign(t - STEP_THROUGH) || 1;
  for (let left = Math.abs(t - STEP_THROUGH), time = STEP_THROUGH; left > 1e-9; left -= COUNT) {
    const step = Math.min(COUNT, left), w = MathUtils.clamp(covered(Math.max(0, time + ahead * step / 2), stops) / whole, 0, 1), speed = Math.hypot(2 * w * dx, dz) * fast(time + ahead * step / 2);
    cycles += ahead * speed * step / cycleLength(speed); time += ahead * step;
  }
  return { ...at, vx: sx * v, vz: sz * v, speed: Math.hypot(sx, sz) * v, yaw: Math.atan2(sx, sz), cycles };
}

/** How far the legs, and the arms and the body, are out of the action and in the run (0..1). */
export const legsRun = (t: number) => MathUtils.smoothstep(t, .08, .32);
export const bodyRuns = (t: number) => MathUtils.smoothstep(t, .4, ACTION_OVER);
/** The front foot stays where it landed until the hips are past it (1 = held there). */
export const footHeld = (t: number) => 1 - MathUtils.smoothstep(t, .16, .32);

const LEG = /^(pelvis|thigh|calf|foot|ball)/;

/** One pose over another, bone by bone: the action he comes from over the run he goes into. */
export class PoseMix {
  private readonly kept: (ReturnType<HumanRig['capturePose']>[number] & { leg: boolean })[];
  constructor(rig: HumanRig) { this.kept = rig.capturePose().map(k => ({ ...k, leg: LEG.test(k.bone.name) })); }
  /** Remember the pose he is in. */
  keep() { for (const k of this.kept) { k.position.copy(k.bone.position); k.quaternion.copy(k.bone.quaternion); } }
  /** Of the pose he is in now show `legs` and `body`; the rest stays as it was kept. */
  show(legs: number, body: number) {
    for (const { bone, position, quaternion, leg } of this.kept) {
      const w = 1 - (leg ? legs : body);
      if (w > 0) { bone.position.lerp(position, w); bone.quaternion.slerp(quaternion, w); }
    }
  }
}
