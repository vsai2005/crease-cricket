import { readFileSync } from 'node:fs';
import { AnimationMixer, LoopOnce, Texture, Vector3 } from 'three';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { expect, it } from 'vitest';
import { HumanRig } from '../apps/web/src/rig';
import { deliveryPose, deliverySample } from '../apps/web/src/render/deliveryPose';
import { elbowExtensionDeg, jointAngleDeg } from '../apps/web/src/render/boneAngles';
import { bowlingPlantTime, BOWL_CLIP_RELEASE } from '../packages/cricket/bowling';

for(const [style,medium] of [['pace',false],['pace',true],['finger-spin',false],['wrist-spin',false]] as const){
  it('preserves contact and arm limits through '+(medium?'medium':style),async()=>{
    const loader=new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
    loader.register(()=>({name:'KHR_texture_basisu',loadTexture:()=>Promise.resolve(new Texture())}));
    const {scene,animations}=await loader.parseAsync(new Uint8Array(readFileSync('public/assets/bowler.glb')).buffer,'');
    const rig=new HumanRig(scene),mixer=new AnimationMixer(scene);
    const clip=animations.find(c=>c.name===(style==='pace'?'Bowl':'Bowl_Spin'))!;
    expect(clip.duration).toBeCloseTo(1.6,2);
    const action=mixer.clipAction(clip).setLoop(LoopOnce,1);
    const p=(n:string)=>rig.b(n).getWorldPosition(new Vector3());
    let below=false,prev=-1;
    const angles:number[]=[];
    for(let i=0;i<=Math.round(BOWL_CLIP_RELEASE*240);i++){
      const t=i/240,sample=deliverySample(t,style,medium);
      expect(sample).toBeGreaterThan(prev);
      prev=sample;
      mixer.stopAllAction();rig.reset();action.play();mixer.setTime(sample);
      deliveryPose(rig,t,style,medium);
      if(t===bowlingPlantTime(style)){
        expect(sample).toBe(t);
        expect(jointAngleDeg(p('thigh_l'),p('calf_l'),p('foot_l'))).toBeGreaterThanOrEqual(150);
      }
      if(t<.36)continue;
      const a=p('upperarm_r'),b=p('lowerarm_r');
      if(b.y<a.y)below=true;
      if(below&&b.y>=a.y)angles.push(jointAngleDeg(a,b,p('hand_r')));
    }
    expect(angles.length).toBeGreaterThan(2);
    expect(elbowExtensionDeg(angles)).toBeLessThanOrEqual(15);
    expect(prev).toBe(BOWL_CLIP_RELEASE);
  });
}
