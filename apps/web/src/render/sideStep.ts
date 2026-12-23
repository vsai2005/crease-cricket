import { Vector3 } from 'three';
import type { FootLock } from './footLock';

const ease = (x: number) => { const k = Math.min(1, Math.max(0, x)); return k * k * (3 - 2 * k); };
/** Ground covered by one step of both feet (m), and how high a foot comes. Two of them take him as far as he may go. */
export const SIDE_STRIDE = .225;
const LIFT = .05;

/** Where a foot stands, and how high it is (0 to 1), when the body is `x` metres from its guard: the back foot goes first. */
export function sideFoot(back: boolean, x: number) {
  const u = x / SIDE_STRIDE, n = Math.floor(u), k = (u - n) * 2 - (back ? 0 : 1);
  return { at: (n + ease(k)) * SIDE_STRIDE, up: k > 0 && k < 1 ? Math.sin(Math.PI * k) : 0 };
}

/** A batter moving across his crease in his stance: the body slides evenly, the feet step and stand on the turf between steps. */
export class SideStep {
  /** How far each foot is from where the pose has it: [back, front], across the pitch and up (m). */
  private readonly across = [0, 0];
  private readonly up = [0, 0];
  private readonly ankle = new Vector3();
  private readonly other = new Vector3();
  private was = 0;

  get moving() { return this.across.some(v => v !== 0) || this.up.some(v => v !== 0); }
  reset() { this.across.fill(0); this.up.fill(0); this.was = 0; }

  /** Call on the finished pose. `x`: where he is drawn, metres from his guard. */
  apply(legs: readonly { foot: { getWorldPosition(v: Vector3): Vector3 }; lock: FootLock }[], x: number, dt: number) {
    const going = Math.abs(x - this.was) > 1e-5;
    this.was = x;
    if (!going && !this.moving) return;
    const front = legs[0].foot.getWorldPosition(this.ankle).z < legs[1].foot.getWorldPosition(this.other).z ? 0 : 1;
    // He stops in mid-step: that foot comes down and in, at a small step's pace.
    const most = (going ? 6 : 1.2) * dt;
    legs.forEach((leg, i) => {
      const k = i === front ? 1 : 0, foot = sideFoot(k === 0, x);
      this.across[k] += Math.max(-most, Math.min(most, (going ? foot.at - x : 0) - this.across[k]));
      this.up[k] += Math.max(-most, Math.min(most, (going ? foot.up * LIFT : 0) - this.up[k]));
      if (Math.abs(this.across[k]) < 1e-4) this.across[k] = 0;
      if (this.up[k] < 1e-4) this.up[k] = 0;
      if (!this.across[k] && !this.up[k]) return;
      leg.foot.getWorldPosition(this.ankle);
      this.ankle.x += this.across[k]; this.ankle.y += this.up[k];
      leg.lock.pin(this.ankle, 1);
    });
  }
}
