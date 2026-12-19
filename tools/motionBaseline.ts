// Node 24: node --experimental-transform-types --import ./tools/ts-resolve.mjs tools/motionBaseline.ts
// No video, inference or physical devices. Synthetic inputs for checking the game-side pipeline.
import { FreeTracker } from '../packages/bat-tracking/pipeline.ts';
import { shotFrames, SHOT_PATHS } from '../packages/bat-tracking/synthetic.ts';
import { PhoneBatLink } from '../apps/web/src/phoneBat.ts';

for (const fps of [15, 30, 60]) {
  let attempts=0, matched=0, multiple=0, none=0;
  const delays:number[]=[];
  for (const hand of ['right','left'] as const) {
    for (const shot of Object.keys(SHOT_PATHS) as (keyof typeof SHOT_PATHS)[]) {
      const tracker = new FreeTracker({hand,control:'easy',movement:'full',body:'balanced'});
      const seen=[];
      for (const frame of shotFrames(shot,{cx:.5,cy:.35,torso:.28,yawDeg:30,hand,seed:12},{fps,seed:12})) {
        const {event}=tracker.push(frame);
        if (event) { seen.push(event.shot); delays.push(frame.timestamp-event.peakTime); }
      }
      attempts++;
      if (!seen.length) none++;
      if (seen.length>1) multiple++;
      if (seen.length===1 && seen[0]===shot) matched++;
    }
  }
  delays.sort((a,b)=>a-b);
  console.log(JSON.stringify({fixture:'synthetic swings',fps,attempts,matched,none,multiple,
    peakToLabelMedianMs:delays.length?Math.round(delays[Math.floor(delays.length/2)]):null}));
}
for (const peak of [260,600]) {
  let starts=0,confirmed=0;
  const link=new PhoneBatLink('1234',{onSwingStart:()=>starts++,onSwing:()=>confirmed++});
  link.receive('{"t":"pong","a":0,"b":1005}',10);
  [0,peak,0].forEach((v,i)=>{
    link.receive(JSON.stringify({t:'s',seq:i,ts:1020+i*20,q:[0,0,0,1],r:[v,0,0]}),30+i*20);
    if(i===0) link.receive('{"t":"cal"}',31);
  });
  console.log(JSON.stringify({fixture:'synthetic gyro',peak,starts,confirmed,estimatedAgeMs:link.timing.summary(70).medianMs}));
}
