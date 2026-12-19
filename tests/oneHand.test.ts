import { expect,it } from 'vitest';
import { BatTracker,bodyFrame } from '../packages/bat-tracking';
import { renderFrame,rng } from '../packages/bat-tracking/synthetic';

for(const hand of ['left','right'] as const) it(`tracks only the top hand through release and regrip for ${hand}`,()=>{
  const tracker=new BatTracker();
  let t=0;
  function sample(gap:number,hideTop=false){
    const f=renderFrame(t+=40,{hand,torso:.25,cx:.5,cy:.3,yawDeg:0,noise:0},
      {x:0,y:-1,z:0},{x:0,y:-1,z:0},rng(1));
    const bottom=hand==='left'?15:16;
    for(const id of [bottom,bottom+2,bottom+4]) f.landmarks[id*4]+=gap*.5/f.aspectRatio;
    if(hideTop) f.landmarks[(31-bottom)*4+3]=0;
    return tracker.update(f,bodyFrame(f,hand,.25)!);
  }
  sample(0);
  expect(Math.abs(sample(.46)!.grip.x)).toBeLessThan(.01);
  expect(tracker.released).toBe(true);
  expect(sample(.46,true)).toBeNull();
  sample(.26);
  expect(tracker.released).toBe(true);
  sample(.12);
  expect(tracker.released).toBe(false);
});
