import { MathUtils } from 'three';
import type { HumanRig } from '../rig';

/** A short weight blend from the displayed pose to the current sample of a scrubbed clip or procedural pose. */
export class PoseBlend {
  private readonly previous: ReturnType<HumanRig['capturePose']>;
  private readonly from: ReturnType<HumanRig['capturePose']>;
  private source?: string;
  private elapsed = 0;

  constructor(rig: HumanRig, private readonly duration = 0.16) {
    this.previous = rig.capturePose();
    this.from = rig.capturePose();
  }

  settled(source: string): boolean {
    return this.source === source && this.elapsed >= this.duration;
  }

  apply(source: string, dt: number, snap = false): number {
    if (snap || this.source === undefined) {
      this.elapsed = this.duration;
    } else if (source !== this.source) {
      for (let i = 0; i < this.from.length; i++) {
        this.from[i].position.copy(this.previous[i].position);
        this.from[i].quaternion.copy(this.previous[i].quaternion);
      }
      this.elapsed = 0;
    } else {
      this.elapsed = Math.min(this.duration, this.elapsed + dt);
    }
    this.source = source;
    const weight = MathUtils.smoothstep(this.elapsed, 0, this.duration);
    for (let i = 0; i < this.previous.length; i++) {
      const { bone } = this.previous[i];
      if (weight < 1) {
        bone.position.lerp(this.from[i].position, 1 - weight);
        bone.quaternion.slerp(this.from[i].quaternion, 1 - weight);
      }
      this.previous[i].position.copy(bone.position);
      this.previous[i].quaternion.copy(bone.quaternion);
    }
    return weight;
  }
}
