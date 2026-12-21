// Synthetic geometry only. Measure settled body and bat displacement independently.
import { sequence } from '../packages/body-tracking/synthetic3d.ts';
import { toWorld } from '../packages/body-tracking/index.ts';
import { FreeTracker } from '../packages/bat-tracking/pipeline.ts';
import { batToWorld } from '../packages/bat-tracking/index.ts';

const expanded=process.argv.includes('--directions');
const startDepth=process.argv.includes('--step-back')?3.1:2.6;
const steps=expanded?[[.3,0],[-.3,0],[0,-.5],[0,.4],[.3,-.5],[-.3,-.5]]:[[.3,-.5]];
for (const [dx,dz] of steps)
for (const world of [false,true]) for (const hand of ['right','left'] as const) {
  for (const [aspect,tiltDeg] of [[16/9,0],[9/16,12]]) {
    for (const fps of (expanded?[8,12,24,30]:[15,30,60])) {
      const tracker = new FreeTracker({hand,control:'easy',movement:'full',body:'balanced'});
      const start = {x:0,z:startDepth,yawDeg:hand==='right'?-90:90};
      const end = {...start,x:dx,z:start.z+dz};
      const targetCm=[Math.round(-100*dx),Math.round(100*dz)];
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
      if(!initial || !final || final.t<3400 || initial.t<1300) { console.log(JSON.stringify({world,hand,tiltDeg,fps,...(expanded?{targetCm}:{}),missing:true,swings})); continue; }
      const delta=(key:'root'|'grip')=>(['x','z'] as const).map(axis=>Math.round(100*(final[key][axis]-initial[key][axis])));
      console.log(JSON.stringify({world,hand,tiltDeg,fps,targetCm,bodyCm:delta('root'),gripCm:delta('grip'),swings}));
    }
  }
}
