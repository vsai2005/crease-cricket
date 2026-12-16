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
import { Vector3 } from 'three';
import { FootLock } from '../apps/web/src/render/footLock';

for (const role of ['batter','bowler','fielder','umpire']) describe(role+' plant drift',async()=>{
  const {scene,animations}=await loadActor(role);
  const rig=new HumanRig(scene), mixer=new AnimationMixer(scene);
  for(const clip of animations) it(clip.name+' samples both ankles through the whole clip',()=>{
    const action=mixer.clipAction(clip).setLoop(LoopOnce,1);
    action.clampWhenFinished=true;
    const stride=({Field_Run:1.8,Field_Walk:1.32,RunUp:1.9} as Record<string,number>)[clip.name]??0;
    const steps=Math.ceil(clip.duration*60),dt=clip.duration/steps;
    let raw=0,corrected=0,count=0,peak=0;
    for(const side of ['l','r']){
      scene.position.z=0;
      rig.reset();
      const foot=rig.b('foot_'+side), at=()=>foot.getWorldPosition(new Vector3());
      const ground=at().y;
      const lock=new FootLock(rig.b('thigh_'+side),rig.b('calf_'+side),foot,
        new Vector3(0,0,1).applyQuaternion(rig.restRootQuat(foot.name).clone().invert()));
      action.reset().play();
      let prev=at(),last=prev;
      for(let i=0;i<=steps;i++){
        lock.restore();
        mixer.setTime(i*dt);
        scene.position.z=stride*i/steps;
        const sample=at();
        lock.update(dt,ground);
        const actual=at();
        if(i && Math.max(sample.y,prev.y)<=ground+.04 && sample.distanceTo(prev)<.25*dt){
          const drift=Math.hypot(actual.x-last.x,actual.z-last.z);
          peak=Math.max(peak,drift);
          raw+=Math.hypot(sample.x-prev.x,sample.z-prev.z);
          corrected+=drift;
          count++;
        }
        prev=sample;last=actual;
      }
      lock.restore();mixer.stopAllAction();
    }
    scene.position.z=0;
    console.log('plant',clip.name,count,...[raw,corrected,peak].map(x=>(x*1000).toFixed(3)));
    expect(count).toBeGreaterThan(0);
    expect(corrected).toBeLessThan(raw+.00001);
    expect(peak).toBeLessThan(.003);
  });
});
import { fitUnderKit } from '../apps/web/src/render/kitFit';
import { fitGloves } from '../apps/web/src/render/gloves';
import { flexKeeperPads } from '../apps/web/src/render/keeperPads';

for(const role of ['batter','fielder']) it(role+' keeps skin and cloth below sampled leather surfaces',async()=>{
  const {scene}=await loadActor(role);
  flexKeeperPads(scene);
  fitGloves(scene);
  const before=fitUnderKit(scene),after=fitUnderKit(scene,false);
  console.log(role,before,after);
  expect(after.checked).toBeGreaterThan(10);
  expect(after.shin+after.hand).toBe(0);
});
