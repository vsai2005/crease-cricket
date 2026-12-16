import type { HumanRig } from '../rig';
import { pulse, turn } from './cricketPoses';

// Torso pitch transfers the shoulders relative to the planted base. The
// baked arms and bat sockets travel together, before clearance and grip IK.
const strokes = {
  straight: [.095,0,.052], cover: [.085,-.065,.125], loft:[.067,0,.17],
  cut:[-.062,-.068,.23], pull:[-.077,.055,.28], sweep:[.098,.085,.24],
  defend:[.072,0,.018], backdefend:[-.045,0,.014],
} as const;

export function strokePose(rig:HumanRig,key:keyof typeof strokes,t:number) {
  const [pitch,side,finish]=strokes[key];
  const load=pulse(t,0,.145,.19,.36);
  const transfer=pulse(t,.15,.365,.465,.74);
  const through=pulse(t,.45,.68,.76,1);
  turn(rig,'spine_01',pitch*transfer-.035*load-(key==='loft'?.11:0)*through,
    -.115*load+finish*through,side*transfer,true);
  if(key==='defend'||key==='backdefend')turn(rig,'lowerarm_l',.055*through);
}

export function leaveWeight(seconds:number) {
  return pulse(seconds,0,.28,.68,1.08);
}
