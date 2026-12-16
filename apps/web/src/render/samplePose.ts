import { AnimationClip, InterpolateDiscrete, MathUtils } from 'three';
import type { HumanRig } from '../rig';

// A single scrubbed action has no mixer weights. Bind its tracks once per actor.
// Always write even unchanged keys, because the previous frame added IK and pose offsets.
const samplers = new WeakMap<HumanRig, Map<AnimationClip, (time:number)=>void>>();

function bind(rig:HumanRig, clip:AnimationClip) {
  const tracks = new Map(clip.tracks.map(track => [track.name,track]));
  const channels = rig.capturePose().flatMap(({bone}) => {
    return (['position','quaternion'] as const).map(property => {
      const target = bone[property];
      const track = tracks.get(bone.name+'.'+property);
      if (!track) {
        if (property === 'position') {
          const rest = rig.restPosition(bone.name);
          return () => { bone.position.copy(rest); };
        }
        const rest = rig.restRotation(bone.name);
        return () => { bone.quaternion.copy(rest); };
      }
      const curve = track.getInterpolation() === InterpolateDiscrete
        ? track.InterpolantFactoryMethodDiscrete() : track.InterpolantFactoryMethodLinear();
      return (time:number) => { target.fromArray(curve.evaluate(time)); };
    });
  });
  return (time:number) => {
    rig.root.updateWorldMatrix(true,false);
    for (const write of channels) write(time);
  };
}

/** Field and official assets have only local position and rotation tracks. */
export function samplePose(rig:HumanRig, clip:AnimationClip, seconds:number, loop:boolean) {
  let clips = samplers.get(rig);
  if (!clips) samplers.set(rig, clips = new Map());
  let sample = clips.get(clip);
  if (!sample) clips.set(clip, sample = bind(rig,clip));
  sample(loop ? MathUtils.euclideanModulo(seconds,clip.duration) : MathUtils.clamp(seconds,0,clip.duration));
}
