import { MathUtils } from 'three';
import type { HumanRig } from '../rig';

// Keep catches inside the approach interval and give recovery a longer settle.
export function blendSeconds(source:string, fallback=.16, from='') {
  if(/^(Field_Catch|Keep_Take|Keep_Stump)$/.test(source))return .065;
  if(source==='At_Stumps')return .04; // its hands start where they took the ball
  if(source==='Field_Pickup')return .12;
  if(/Dive|Field_Throw|Field_Run|^Bowl/.test(source))return .105;
  // Setting off, giving up and settling back over the bat after a run are whole-body changes of hold.
  if(source==='Stance'&&from==='bat-stand')return .6;
  if(source==='bat-stand')return .4;
  if(/^bat-(dismissed|run|walk)$/.test(source)||/^bat-(dismissed|run|walk)$/.test(from))return .24;
  if(source==='Ump_Stand'||source==='Field_Ready'||source==='Keep_Crouch')return .21;
  if(source.startsWith('Ump_'))return .125;
  return fallback;
}

/** A short weight blend from the displayed pose to the current sample of a scrubbed clip or procedural pose. */
export class PoseBlend {
  private readonly previous: ReturnType<HumanRig['capturePose']>;
  private readonly from: ReturnType<HumanRig['capturePose']>;
  private source?: string;
  private elapsed = 0;
  private duration = 0;

  constructor(rig: HumanRig, private readonly fallback = 0.16) {
    this.previous = rig.capturePose();
    this.from = rig.capturePose();
  }

  /** The next pose is shown as it is: another camera, another moment. */
  cut() { this.source = undefined; }

  settled(source: string): boolean {
    return this.source === source && this.elapsed >= this.duration;
  }

  apply(source: string, dt: number, snap = false): number {
    if (source !== this.source) this.duration=blendSeconds(source,this.fallback,this.source);
    if (snap || this.source === undefined) {
      this.elapsed = this.duration;
    } else if (source !== this.source) {
      for (let i = 0; i < this.from.length; i++) {
        this.from[i].position.copy(this.previous[i].position);
        this.from[i].quaternion.copy(this.previous[i].quaternion);
      }
      this.elapsed = 0;
    } else {
      this.elapsed = Math.min(this.duration, this.elapsed + Math.max(0,dt));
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
