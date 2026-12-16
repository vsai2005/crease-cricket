import { readFileSync } from 'node:fs';
import { AnimationMixer, LoopOnce, Texture } from 'three';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { describe, expect, it } from 'vitest';
import { HumanRig } from '../apps/web/src/rig';
import { samplePose } from '../apps/web/src/render/samplePose';

async function loadActor(role:string) {
  const bytes = readFileSync(new URL(`../public/assets/${role}.glb`, import.meta.url));
  const buffer = new Uint8Array(bytes).buffer;
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  // Animation sampling needs the skeleton and tracks only. Skip all image decoding in Node.
  loader.register(() => ({
    name: 'KHR_texture_basisu',
    loadTexture: () => Promise.resolve(new Texture()),
  }));
  return loader.parseAsync(buffer, '');
}

for (const role of ['fielder','umpire']) describe(role+' direct track sampling',async()=>{
  const {scene,animations}=await loadActor(role);
  const rig=new HumanRig(scene), mixer=new AnimationMixer(scene);
  for (const clip of animations) it(clip.name+' matches the mixer after arbitrary pose edits',()=>{
    const action=mixer.clipAction(clip).setLoop(LoopOnce,1);
    action.clampWhenFinished=true;
    let error=0;
    for(const fraction of [0,.1,.5,.91,1,.45,.45]){
      rig.reset();
      action.reset().play();
      mixer.setTime(fraction*clip.duration);
      const pose=rig.capturePose();
      mixer.stopAllAction();
      for(const {bone} of pose) { bone.position.setScalar(1); bone.quaternion.identity(); }
      samplePose(rig,clip,fraction*clip.duration,false);
      for(const {bone,position,quaternion} of pose){
        error=Math.max(error,bone.position.distanceTo(position),1-Math.abs(bone.quaternion.dot(quaternion)));
      }
    }
    expect(error).toBeLessThan(.00001);
  });
});
