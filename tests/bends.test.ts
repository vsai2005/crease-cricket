import { expect,it } from 'vitest';
import { BendTracker } from '../packages/body-tracking/bends';
import { renderPerson } from '../packages/body-tracking/synthetic3d';
import { guidedPole } from '../apps/web/src/rig';
import { Vector3 } from 'three';

it('follows visible elbow and knee bends and falls back on occlusion or straightening',()=>{
  const f=renderPerson(1,{x:0,z:3},{},{world:true});
  const tracker=new BendTracker();
  for(const start of [11,12,23,24]){
    f.world!.set([0,0,0],start*3);
    f.world!.set([.1,.2,-.1],(start+2)*3);
    f.world!.set([0,.4,0],(start+4)*3);
  }
  const b=tracker.update(f,p=>p);
  for(const g of b){
    expect(g?.x).toBeCloseTo(Math.SQRT1_2);
    expect(g?.z).toBeCloseTo(Math.SQRT1_2);
    expect(guidedPole(new Vector3(0,0,1),g).x).toBeGreaterThan(.3);
  }
  f.landmarks[13*4+3]=.1;
  f.world!.set([0,.2,0],26*3);
  const next=tracker.update(f,p=>p);
  expect(next[0]).toBeNull();
  expect(next[3]).toBeNull();
  expect(b[0]).not.toBeNull();
  expect(tracker.update({...f,world:undefined},p=>p)).toEqual([null,null,null,null]);
});
