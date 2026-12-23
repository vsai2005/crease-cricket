import { Vector3 } from 'three';
import type { FootLock } from './footLock';

const ease = (x: number) => { const k = Math.min(1, Math.max(0, x)); return k * k * (3 - 2 * k); };
/** Each foot takes two steps: [from, to] as parts of the way. The front foot leads and the back foot closes up behind it. */
const FRONT = [[0, .34], [.5, .84]] as const, BACK = [[.2, .5], [.7, 1]] as const;
const LIFT = .09;

/** Where a foot is, and how high, when the body has come part `way` (0 to 1) of the ground. Both in parts: of the ground, of LIFT. */
export function skipFoot(front: boolean, way: number) {
  const [a, b] = front ? FRONT : BACK, k = way < b[0] ? (way - a[0]) / (a[1] - a[0]) : (way - b[0]) / (b[1] - b[0]);
  return { at: (ease((way - a[0]) / (a[1] - a[0])) + ease((way - b[0]) / (b[1] - b[0]))) / 2, up: k > 0 && k < 1 ? Math.sin(Math.PI * k) : 0 };
}

/**
 * A batter coming down the pitch to the ball: side-on in his stance, both hands on the bat, two quick steps of each foot.
 * The body moves evenly; the feet stand on the turf between their steps. Works the same on his way back.
 */
export class SkipDown {
  /** How far each foot is from where the pose has it: [front, back] along the pitch and up (m). */
  private readonly along = [0, 0];
  private readonly up = [0, 0];
  private readonly ankle = new Vector3();
  private readonly other = new Vector3();

  get moving() { return this.along.some(v => v !== 0) || this.up.some(v => v !== 0); }
  reset() { this.along.fill(0); this.up.fill(0); }

  /** Call on the finished pose. `gone` is the ground covered so far toward -z, of `ground` in all (m); 0 when he is not advancing. */
  apply(legs: readonly { foot: { getWorldPosition(v: Vector3): Vector3 }; lock: FootLock }[], gone: number, ground: number, dt: number) {
    const way = Math.min(1, Math.max(0, gone / ground)), most = 6 * dt;
    if (way === 0 && !this.moving) return;
    const first = legs[0].foot.getWorldPosition(this.ankle).z < legs[1].foot.getWorldPosition(this.other).z ? 0 : 1;
    legs.forEach((leg, i) => {
      const k = i === first ? 0 : 1, foot = skipFoot(k === 0, way);
      // Never further in a frame than a quick foot goes, so a stroke begun in mid-step finishes the step.
      this.along[k] += Math.max(-most, Math.min(most, (way * ground - foot.at * ground) - this.along[k]));
      this.up[k] += Math.max(-most, Math.min(most, foot.up * LIFT - this.up[k]));
      if (Math.abs(this.along[k]) < 1e-4) this.along[k] = 0;
      if (this.up[k] < 1e-4) this.up[k] = 0;
      if (!this.along[k] && !this.up[k]) return;
      leg.foot.getWorldPosition(this.ankle);
      this.ankle.z += this.along[k]; this.ankle.y += this.up[k];
      leg.lock.pin(this.ankle, 1);
    });
  }
}
