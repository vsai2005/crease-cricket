import { AnimationClip, AnimationMixer, Bone, Group, VectorKeyframeTrack } from 'three';
import { describe, expect, it } from 'vitest';
import { Stadium } from '../apps/web/src/stadium';

describe('bowler clip sampling', () => {
  it('reapplies cached channels after a rest reset or a procedural pose', () => {
    const root = new Group();
    const bone = new Bone();
    bone.name = 'upperarm_r';
    root.add(bone);
    const mixer = new AnimationMixer(root);
    const action = mixer.clipAction(new AnimationClip('Bowl', 1, [
      new VectorKeyframeTrack('upperarm_r.position', [0, 1], [0, 2, 0, 1, 2, 0]),
    ]));
    action.play().paused = true;
    const stadium = {
      bowlActions: new Map([['Bowl', action]]),
      bowlMixer: mixer,
      bowler: { rig: { reset: () => bone.position.set(0, 0, 0) } },
    };
    const sample = (t: number) => Stadium.prototype['sampleBowlerClip'].call(stadium, 'Bowl', t);

    sample(0.25);
    expect(bone.position.toArray()).toEqual([0.25, 2, 0]);
    bone.position.set(0, 1, 0);
    sample(0.25);
    expect(bone.position.toArray()).toEqual([0.25, 2, 0]);
    sample(0.75);
    expect(bone.position.toArray()).toEqual([0.75, 2, 0]);
  });
});
