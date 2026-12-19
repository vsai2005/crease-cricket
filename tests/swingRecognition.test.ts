import { expect,it } from 'vitest';
import { FreeTracker } from '../packages/bat-tracking/pipeline';
import { idleFrames,shotFrames,SHOT_PATHS } from '../packages/bat-tracking/synthetic';

for(const hand of ['left','right'] as const) for(const fps of [15,30,60]){
  const spec={cx:.5,cy:.35,torso:.28,yawDeg:30,hand,seed:12};
  const fresh=()=>new FreeTracker({hand,control:'easy',movement:'full',body:'balanced'});
  it(`recognizes a single shot and keeps depth-only blocks physical at ${fps} Hz, ${hand}`,()=>{
    for(const shot of Object.keys(SHOT_PATHS) as (keyof typeof SHOT_PATHS)[]){
      const tr=fresh();
      const events=shotFrames(shot,spec,{fps,seed:12}).map(f=>tr.push(f).event).filter(Boolean);
      expect(events.map(e=>e?.shot)).toEqual([shot]);
      expect(!!events[0]?.physicalOnly).toBe(shot==='defend');
    }
  });
  it(`ignores noisy walking and drift at ${fps} Hz, ${hand}`,()=>{
    const tr=fresh();
    for(const frame of idleFrames({...spec,noise:.04},10000,93,fps)) expect(tr.push(frame).event).toBeNull();
  });
}

it('allows a new attack after lowering the bat from a high finish',()=>{
  const spec={cx:.5,cy:.35,torso:.28,yawDeg:30,hand:'right' as const,seed:12};
  const tr=new FreeTracker({hand:'right',control:'easy',movement:'full',body:'balanced'});
  const loft=shotFrames('loft',spec);
  const cover=shotFrames('cover',spec);
  const recovery=loft.slice(27,44).reverse();
  const events=[...loft.slice(0,55),...recovery,...cover]
    .map((f,index)=>tr.push({...f,timestamp:1000+index*1000/30}).event?.shot).filter(Boolean);
  expect(events).toEqual(['loft','cover']);
});
