import { AnimationClip, InterpolateDiscrete, MathUtils, Quaternion, type KeyframeTrack } from 'three';
import type { HumanRig } from '../rig';

// A single scrubbed action has no mixer weights. Bind its tracks once per actor.
// Always write even unchanged keys, because the previous frame added IK and pose offsets.
const samplers = new WeakMap<HumanRig, Map<AnimationClip, (time:number)=>void>>();

/** The one value of a track whose keys are all the same (most bones never change their place), else undefined. */
function constant(track:KeyframeTrack) {
  const { values } = track, size = track.getValueSize();
  for (let i = size; i < values.length; i++) if (values[i] !== values[i-size]) return undefined;
  return Array.from(values.slice(0,size));
}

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
      const still = constant(track);
      if (still) return () => { target.fromArray(still); };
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

/** Turns the bones of a clip towards it by `weight`, over the pose the body is in. The clip runs in a loop. */
export function layerPose(rig:HumanRig, clip:AnimationClip, seconds:number, weight:number, only?:RegExp) {
  let curves = layers.get(clip);
  if (!curves) layers.set(clip, curves = clip.tracks.filter(t => t.name.endsWith('.quaternion')).map(t => [t.name.slice(0, -11), t.InterpolantFactoryMethodLinear()] as const));
  const time = MathUtils.euclideanModulo(seconds, clip.duration);
  for (const [name, curve] of curves) if (!only || only.test(name)) { const bone = rig.b(name); bone.quaternion.slerp(turned.fromArray(curve.evaluate(time)), weight); }
}
const turned = new Quaternion();
const layers = new WeakMap<AnimationClip, (readonly [bone:string, curve:{ evaluate(t:number):ArrayLike<number> }])[]>();
