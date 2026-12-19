// Synthetic geometry only. Measure settled body and bat displacement independently.
import { sequence } from '../packages/body-tracking/synthetic3d.ts';
import { toWorld } from '../packages/body-tracking/index.ts';
import { FreeTracker } from '../packages/bat-tracking/pipeline.ts';
import { batToWorld } from '../packages/bat-tracking/index.ts';

for (const world of [false,true]) for (const hand of ['right','left'] as const) {
  for (const [aspect,tiltDeg] of [[16/9,0],[9/16,12]]) {
    for (const fps of [15,30,60]) {
      const tracker = new FreeTracker({hand,control:'easy',movement:'full',body:'balanced'});
      const start = {x:0,z:2.6,yawDeg:hand==='right'?-90:90};
      const end = {...start,x:.3,z:2.1};
      const frames = sequence([{t:0,spec:start},{t:1400,spec:start},{t:2200,spec:end},{t:3500,spec:end}],
        fps,{aspect,tiltDeg,height:1.1},{noise:.0015,seed:11,world,worldNoise:.01});
      let initial, final, swings=0;
      for (const frame of frames) {
        const {pose,full,event}=tracker.push(frame);
        if(event) swings++;
        const body=toWorld(full);
        if(!body || !pose?.trusted) continue;
        const {grip}=batToWorld(pose,{hand,mode:'easy',movement:'full',neutral:tracker.calibration.neutral});
        final={root:body.root,grip,t:frame.timestamp};
        if(frame.timestamp<=1400) initial=final;
      }
      if(!initial || !final || final.t<3400 || initial.t<1300) { console.log(JSON.stringify({world,hand,tiltDeg,fps,missing:true,swings})); continue; }
      const delta=(key:'root'|'grip')=>(['x','z'] as const).map(axis=>Math.round(100*(final[key][axis]-initial[key][axis])));
      console.log(JSON.stringify({world,hand,tiltDeg,fps,targetCm:[-30,-50],bodyCm:delta('root'),gripCm:delta('grip'),swings}));
    }
  }
}
