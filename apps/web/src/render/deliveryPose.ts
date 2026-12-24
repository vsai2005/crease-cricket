import type { HumanRig } from '../rig';
import { BOWL_CLIP_RELEASE, bowlingPlantTime, type BowlerStyle } from '../../../../packages/cricket/bowling';
import timing from '../../../../tools/cricket/bowling_timing.json';
import { pulse, turn } from './cricketPoses';

// Retain both ground contacts and release. Delay the fastest arm until late
// in the delivery stride, while medium pace turns over more evenly.
export function deliverySample(t:number,style:BowlerStyle,medium:boolean) {
  const back=(style==='pace'?timing.fastBfc:timing.spinBfc)/timing.fps;
  const front=bowlingPlantTime(style);
  if(t<=back||t>=front)return t;
  const u=(t-back)/(front-back);
  const lag=style!=='pace'?.012:medium?-.017:.024;
  return t-lag*Math.sin(Math.PI*u)**2;
}

export function deliveryPose(rig:HumanRig,t:number,style:BowlerStyle,medium:boolean) {
  const spin=style!=='pace', wrist=style==='wrist-spin';
  const load=pulse(t,0,.26,.36,bowlingPlantTime(style));
  const drive=pulse(t,BOWL_CLIP_RELEASE,.92,1.02,1.55);
  const effort=spin?.55:medium?.68:1;
  if(load>0){
    turn(rig,'spine_02',-.095*load*effort,-.16*load*effort,0,true);
    turn(rig,'upperarm_l',-.18*load*effort,0,.075*load);
    turn(rig,'lowerarm_l',-.26*load);
  }
  if(spin){
    const cock=pulse(t,.12,.38,.58,BOWL_CLIP_RELEASE);
    turn(rig,'hand_r',-.28*cock+.29*drive,(wrist?-.52:.27)*(cock-drive));
  }
  if(drive>0){
    turn(rig,'spine_01',.16*effort*drive,(spin?.32:.15*effort)*drive,0,true);
    turn(rig,'upperarm_r',.09*drive,-.21*drive);
    turn(rig,'lowerarm_r',-.24*drive);
    // His chest goes down over the front knee behind the ball, deepest as the arm comes past it, and up again in the first steps.
    const dip=pulse(t,BOWL_CLIP_RELEASE,BOWL_CLIP_RELEASE+.16,BOWL_CLIP_RELEASE+.24,BOWL_CLIP_RELEASE+.66)*(spin?.4:medium?.8:1);
    turn(rig,'spine_01',.2*dip,0,0,true);
    turn(rig,'spine_02',.2*dip,0,0,true);
    turn(rig,'spine_03',.12*dip,0,0,true);
  }
}
