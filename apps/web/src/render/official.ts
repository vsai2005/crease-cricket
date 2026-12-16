import { Vector3 } from 'three';
import { CURL_AXIS, type HumanRig, type Side } from '../rig';
import { ease, pulse, turn } from './cricketPoses';

export const signals=['Four','Six','Out','Wide','NoBall','Bye','LegBye','DeadBall','ShortRun','NewBall','Cancel','TV'] as const;
export type Signal = typeof signals[number];
type XYZ=[number,number,number];

export function arm(rig:HumanRig,side:Side,target:XYZ,fingers:XYZ,palm:XYZ,weight:number,curl=0,index=false) {
  const sign=side==='l'?1:-1;
  const chain=['upperarm_','lowerarm_','hand_'].map(n=>rig.b(n+side));
  const from=chain.map(b=>b.quaternion.clone());
  const direction=(v:XYZ)=>new Vector3(...v).transformDirection(rig.root.matrixWorld);
  rig.ik(side,'arm',rig.toWorld(new Vector3(...target)),direction([sign*.8,-1,-.37]));
  rig.orientHand(side,direction(fingers),direction(palm));
  chain.forEach((b,i)=>b.quaternion.slerp(from[i],1-weight));
  rig.grip(side,curl*weight);
  if(index)for(let j=1;j<=3;j++)rig.curl('index_0'+j+'_'+side,CURL_AXIS,0);
}

// The umpire wears a pocketed shirt. Briefly straighten the front, then
// touch the brim between overs. Keep the left thumb on the counter.
export function accessories(rig:HumanRig,t:number) {
  const phase=t%14;
  rig.curl('thumb_02_l',CURL_AXIS,.34+.45*pulse(phase,.15,.23,.32,.47));
  const pocket=pulse(phase,4.1,4.45,4.74,5.15);
  if(pocket)arm(rig,'r',[-.14,1.26,.236],[.1,1,0],[0,0,-1],pocket,.15);
  const hat=pulse(phase,9,9.48,9.78,10.22);
  if(hat)arm(rig,'r',[-.19,1.64,.19],[.62,.75,-.23],[0,0,-1],hat,.28);
}

export function signal(rig:HumanRig,name:Signal,t:number) {
  const k=ease(t,.035,.34);
  const both=['Six','Wide','Cancel','TV','DeadBall'].includes(name);
  if(name==='LegBye'){
    turn(rig,'spine_01',.34*k,0,-.09*k,true);
    turn(rig,'thigh_r',-1.12*k);
    turn(rig,'calf_r',1.33*k);
  }
  for(const side of ['r','l'] as const){
    const s=side==='l'?1:-1;
    if(!both&&side==='l'){
      arm(rig,side,[.278,.94,.075],[.12,-1,0],[-1,0,.12],k,.52);
      continue;
    }
    switch(name){
      case 'Wide':case 'NoBall':
        arm(rig,side,[s*.83,1.43,.025],[s,0,0],[0,-1,.3],k);break;
      case 'Six':case 'Bye':case 'NewBall':case 'Out':
        arm(rig,side,[s*(name==='Six'?.247:.31),2.04,.089],[s*.065,1,0],[0,0,1],k,
          name==='NewBall'?.62:name==='Out'?.87:.03,name==='Out');break;
      case 'Four':{
        const sweep=ease(t,.32,.68)-ease(t,.79,1.15);
        arm(rig,side,[-.62+.85*sweep,1.24,.31+.17*Math.sin(sweep*Math.PI)],
          [-1+2*sweep,.04,.46],[0,-1,0],k);break;
      }
      case 'LegBye':{
        const knee=rig.root.worldToLocal(rig.b('calf_r').getWorldPosition(new Vector3()));
        arm(rig,side,[knee.x-.04,knee.y+.125,knee.z-.035],[0,-1,.26],[0,-.25,-1],k,.09);break;
      }
      case 'ShortRun':
        arm(rig,side,[-.22,1.32,.174],[.16,.83,-.56],[0,-.5,-1],k);break;
      case 'Cancel':
        arm(rig,side,[-s*.097,1.36,.19+(s+1)*.034],[-s,.52,-.48],[0,0,-1],k);break;
      case 'DeadBall':{
        const cross=ease(t,.29,.47)-ease(t,.49,.68)+ease(t,.72,.91)-ease(t,.94,1.16);
        arm(rig,side,[s*(.24-.35*cross),.946+s*.043,.279],[-s*.55,-.8,.17],[0,0,1],k);break;
      }
      case 'TV':{
        const x=.062+.23*(ease(t,.33,.55)-ease(t,.88,1.12));
        const y=1.53-.33*ease(t,.58,.85);
        arm(rig,side,[s*x,y,.405],[-s*.38,.21,1],[0,-1,0],k,.79,true);break;
      }
    }
  }
}
