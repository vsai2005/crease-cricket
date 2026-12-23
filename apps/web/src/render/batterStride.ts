import { cycleLength } from './gait';

/** Ground covered in one full cycle of two steps (m), walking and running. */
const WALK = 1.32, RUN = 2.7;
/** poseRun's cycles a second at its own pace. */
const BASE_HZ = 2.4;

const ease = (x: number) => { const k = Math.min(1, Math.max(0, x)); return k * k * (3 - 2 * k); };

/**
 * One batter's place and gait. `step` is given where the match has him. A place he could not have reached in that time (a
 * new ball, an advance down the pitch) is walked to in about half a second instead of being jumped to. The phase of the
 * legs grows with the distance covered on screen.
 */
export class BatterStride {
  /** Still to walk (m): where he is drawn minus where the match has him. */
  private dx = 0;
  private dz = 0;
  speed = 0;
  /** Strides taken, of the length people take at that speed. */
  cycles = 0;
  /** Time in poseRun's own cycle; 0 (walking) to 1 (running); how much of a step he takes, 0 standing. */
  t = 0;
  pace = 0;
  stride = 0;
  constructor(public x: number, public z: number, private toX = x, private toZ = z) {}

  /** He has a step or more to go. */
  get walking() { return Math.hypot(this.dx, this.dz) > .22; }
  get still() { return this.speed < .02 && this.dx === 0 && this.dz === 0; }

  step(x: number, z: number, v: number, dt: number) {
    const mx = x - this.toX, mz = z - this.toZ, moved = Math.hypot(mx, mz);
    this.toX = x; this.toZ = z;
    if (dt <= 0 || moved > 6) { this.dx = this.dz = 0; this.x = x; this.z = z; this.speed = this.pace = this.stride = 0; return; }
    if (moved > Math.max(Math.abs(v), 3.4) * dt + .02) { this.dx -= mx; this.dz -= mz; }
    const left = Math.hypot(this.dx, this.dz);
    if (left > 0) {
      const far = left > 1, go = Math.max(.6, Math.min(far ? 5 : 3.2, left * (far ? 9 : 6.5))) * dt, k = left > go ? 1 - go / left : 0;
      this.dx *= k; this.dz *= k;
    }
    const nx = x + this.dx, nz = z + this.dz, drawn = Math.hypot(nx - this.x, nz - this.z) / dt;
    this.x = nx; this.z = nz;
    this.speed += (Math.min(8, drawn) - this.speed) * Math.min(1, dt * 12);
    if (this.speed < .01) this.speed = 0;
    this.pace = ease((this.speed - 1.5) / 3);
    this.stride = ease(this.speed / .9);
    this.cycles += dt * this.speed / cycleLength(this.speed);
    if (this.stride > 0) this.t += dt * this.speed / (WALK + (RUN - WALK) * this.pace) / BASE_HZ;
    else this.t = 0;
  }
}
