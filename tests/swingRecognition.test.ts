import { expect,it } from 'vitest';
import { SwingIntent } from '../packages/bat-tracking/swing';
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

it.each(['left','right'] as const)('labels slow two-hand presses only once without timing assistance for %s batters',hand=>{
  for(const fps of [8,10,30,45]){
    const spec={hand,torso:.22,cx:.5,cy:.38,noise:.004,seed:83,yawDeg:71};
    const tracker=new FreeTracker({hand,control:'easy',movement:'full',body:'balanced'});
    const labels=shotFrames('defend',spec,{fps,seed:83,durationMs:649})
      .map(frame=>tracker.push(frame).event).filter(Boolean);
    expect(labels.map(e=>[e!.shot,e!.physicalOnly])).toEqual([['defend',true]]);
  }
});

it('distinguishes a high cut from a low late cut despite rearward hand travel',()=>{
  for(const hand of ['left','right'] as const) for(const fps of [8,12,24,45]){
    const spec={hand,torso:.22,cx:.5,cy:.38,noise:.004,seed:28,yawDeg:16};
    for(const shot of ['cut','late-cut'] as const){
      const tracker=new FreeTracker({hand,control:'easy',movement:'full',body:'balanced'});
      const events=shotFrames(shot,spec,{fps,seed:28,amplitude:.86,durationMs:484})
        .map(f=>tracker.push(f).event?.shot).filter(Boolean);
      expect(events).toEqual([shot]);
    }
  }
});

it('can replay the same capture timestamps after a full tracker reset',()=>{
  const hand='right', spec={hand,torso:.22,cx:.5,cy:.38,noise:.004,seed:17,yawDeg:20} as const;
  const tracker=new FreeTracker({hand,control:'easy',movement:'full',body:'balanced'});
  const run=()=>shotFrames('straight',spec).map(f=>tracker.push(f).event?.shot).filter(Boolean);
  expect(run()).toEqual(['straight']);
  tracker.reset();
  expect(run()).toEqual(['straight']);
});

it('shares a body mapping only while the same measurement is current',()=>{
  const hand='right', spec={hand,torso:.22,cx:.5,cy:.38,noise:.004,seed:17,yawDeg:20} as const;
  const tracker=new FreeTracker({hand,control:'easy',movement:'full',body:'balanced'});
  const frames=shotFrames('straight',spec);
  for(const frame of frames.slice(0,30)) tracker.push(frame);
  const first=tracker.bodyWorld;
  expect(first).not.toBeNull();
  expect(tracker.bodyWorld).toBe(first);
  tracker.push(frames[30]);
  expect(tracker.bodyWorld).not.toBe(first);
  tracker.reset();
  expect(tracker.bodyWorld).toBeNull();
});

it.each([
  ['cover','left',49,9,1.1,517],
  ['cover','right',77,22,1.06,601],
  ['flick','right',49,14,1.1,517],
  ['flick','left',28,8,.86,484],
  ['hook','left',71,50,1,620],
] as const)('separates noisy %s paths for %s at seed %d', (shot,hand,seed,fps,amplitude,durationMs)=>{
  const spec={hand,torso:.22,cx:.5,cy:.38,noise:.04,seed,yawDeg:seed-12};
  const tracker=new FreeTracker({hand,control:'easy',movement:'full',body:'balanced'});
  const events=shotFrames(shot,spec,{fps,seed,amplitude,durationMs})
    .map(frame=>tracker.push(frame).event?.shot).filter(Boolean);
  expect(events).toEqual([shot]);
});

it('recognizes a short noisy low flick at 20 Hz',()=>{
  const hand='right',spec={hand,torso:.22,cx:.5,cy:.38,noise:.018,seed:28,yawDeg:16} as const;
  const tracker=new FreeTracker({hand,control:'easy',movement:'full',body:'balanced'});
  const events=shotFrames('flick',spec,{fps:20,seed:28,amplitude:.86,durationMs:484})
    .map(frame=>tracker.push(frame).event?.shot).filter(Boolean);
  expect(events).toEqual(['flick']);
});

it.each(['left','right'] as const)('recognizes a clean press after noisy tracking at 11 Hz for %s batters',hand=>{
  const spec={hand,torso:.22,cx:.5,cy:.38,noise:.04,seed:53,yawDeg:41};
  const tracker=new FreeTracker({hand,control:'easy',movement:'full',body:'balanced'});
  const events=shotFrames('defend',spec,{fps:11,seed:53,amplitude:1.07,durationMs:577})
    .map(frame=>tracker.push(frame).event).filter(Boolean);
  expect(events.map(e=>[e!.shot,e!.physicalOnly])).toEqual([['defend',true]]);
});

it.each(['gap','hidden wrist'])('never joins partial presses across a tracking interruption (%s)',reason=>{
  const intent=new SwingIntent('full','easy');
  const dir={x:0,y:-1,z:0};
  for(let i=0;i<=10;i++){
    const grip={x:0,y:-1,z:Math.min(i,8)*.06};
    const event=intent.push({
      timestamp:1000+i*100+(reason==='gap' && i>=4?120:0),
      grip,dir,imageGrip:grip,imageTip:dir,trusted:true,confidence:1,tipSpeed:0,yawDeg:0,
      handsSeen:reason==='hidden wrist' && i===4?1:2,
    });
    expect(event).toBeNull();
  }
});
