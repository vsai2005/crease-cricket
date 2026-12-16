import { expect, it } from 'vitest';
import { Vector3 } from 'three';
import { characterRig } from './characterRigFixture';
import { signal, signals } from '../apps/web/src/render/official';
import { receive } from '../apps/web/src/render/fieldPose';
import { blendSeconds, PoseBlend } from '../apps/web/src/render/poseBlend';
import { leaveWeight } from '../apps/web/src/render/strokePose';

it('holds a leave across arrival, then returns to guard',()=>{
  expect([0,.36,.65,1.08].map(leaveWeight)).toEqual([0,1,1,0]);
});

it('settles into a catch before the ball arrives, and returns more slowly',()=>{
  const rig=characterRig('fielder'),blend=new PoseBlend(rig);
  blend.apply('Field_Ready',0);
  blend.apply('Field_Catch',0);
  expect(blend.apply('Field_Catch',.08)).toBe(1);
  expect(blendSeconds('Field_Ready')).toBeGreaterThan(blendSeconds('Field_Catch'));
});

it('gives once from overhead to a stable chest hold',()=>{
  const rig=characterRig('fielder');
  const heights=[.16,.25,.36,.46,.6].map(t=>{
    rig.reset();
    receive(rig,t,new Vector3(0,1.92,.35),false);
    return rig.b('hand_r').getWorldPosition(new Vector3()).y;
  });
  expect(heights[0]).toBeGreaterThan(1.66);
  expect(heights[3]).toBeCloseTo(heights[4],4);
  for(let i=1;i<heights.length;i++)expect(heights[i]).toBeLessThanOrEqual(heights[i-1]+.001);
});

it('keeps all signals finite and separates one-arm and two-arm calls',()=>{
  const rig=characterRig('umpire');
  const at=(name:string)=>rig.b(name).getWorldPosition(new Vector3());
  for(const name of signals){
    for(let i=0;i<=15;i++){
      rig.reset();signal(rig,name,i*.08);
      for(const side of ['l','r'])expect(at('hand_'+side).toArray().every(Number.isFinite)).toBe(true);
    }
    if(name==='Wide'||name==='NoBall'){
      expect(at('hand_r').x).toBeLessThan(-.64);
      expect(at('hand_l').x>.64).toBe(name==='Wide');
    }
    if(name==='Six'||name==='Bye'){
      expect(at('hand_r').y).toBeGreaterThan(at('Head').y);
      expect(at('hand_l').y>at('Head').y).toBe(name==='Six');
    }
  }
});
