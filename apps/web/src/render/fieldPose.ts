import { MathUtils, Quaternion, Vector3 } from 'three';
import { setWorldQuaternion, type HumanRig } from '../rig';
import { ease, pulse, turn } from './cricketPoses';

// The target is the ball at first contact, in the actor frame. Do not chase
// the engine's subsequent carry point or feed the rendered hands back into IK.
export function receive(rig:HumanRig,t:number,point:Vector3,keeper:boolean) {
  const close=ease(t,.135,.235),give=ease(t,.18,.46);
  const reach=ease(t,0,.14);
  const high=ease(point.y,1.05,1.43);
  const x=MathUtils.clamp(point.x,-.43,.43)*(1-.8*give);
  const y=MathUtils.clamp(point.y,keeper?.2:.38,1.99);
  const z=MathUtils.clamp(point.z,.29,.61);
  const low=1-ease(y,.43,1.13);
  // A keeper gets down to a low ball: the knees bend as the hands go out, and he comes up with it.
  const down=keeper?.3*(1-ease(point.y,.15,.85))*reach*(1-.75*give):0;
  if((high>0||down>0)&&reach>0){
    // Extend out of (or sink into) the ready squat without dragging either shoe.
    const feet=(['l','r'] as const).map(side=>{
      const foot=rig.b('foot_'+side);
      return {side,p:foot.getWorldPosition(new Vector3()),q:foot.getWorldQuaternion(new Quaternion())};
    });
    rig.translatePelvis(new Vector3(0,.118*high*reach*(1-give)-down,-.35*down));
    for(const {side,p,q} of feet){
      const foot=rig.ik(side,'leg',p,new Vector3(side==='l'?.35:-.35,0,1).transformDirection(rig.root.matrixWorld));
      setWorldQuaternion(foot,q);
    }
  }
  turn(rig,'spine_01',reach*(.42*low-.14*high)*(1-give),0,-x*.54*reach,true);
  for(const side of ['l','r'] as const){
    const sign=side==='l'?1:-1;
    const chain=['upperarm_','lowerarm_','hand_'].map(prefix=>rig.b(prefix+side));
    const original=chain.map(bone=>bone.quaternion.clone());
    const span=(keeper?.102:.083)+.052*(1-close);
    const target=new Vector3(x+sign*span,MathUtils.lerp(y+.078-.16*high,1.07,give),MathUtils.lerp(z,.24,give));
    const pole=new Vector3(sign,-.54,-.92).transformDirection(rig.root.matrixWorld);
    rig.ik(side,'arm',rig.toWorld(target),pole);
    const fingers=new Vector3(-sign*.58,high*1.65-.83,.37).transformDirection(rig.root.matrixWorld);
    const palm=new Vector3(-sign*.48,.63-high*.95,1).transformDirection(rig.root.matrixWorld);
    rig.orientHand(side,fingers,palm);
    chain.forEach((bone,i)=>bone.quaternion.slerp(original[i],1-reach));
    rig.grip(side,.09+.37*close);
  }
}

export function fieldDetail(rig:HumanRig,clip:string,t:number) {
  if(clip==='Field_Ready')turn(rig,'spine_01',.145,0,0,true);
  if(clip==='Field_Run')turn(rig,'spine_02',.079,.095*Math.sin(2*Math.PI*t*30/23),0,true);
  if(clip.includes('Dive')){
    const k=pulse(t,.03,.27,.43,.79);
    turn(rig,'spine_02',.13*k,0,(clip.endsWith('L')?-.14:.14)*k,true);
  }
  if(clip==='Field_Pickup'){
    turn(rig,'spine_02',.14*pulse(t,.04,.25,.32,.54),0,0,true);
    rig.grip('r',.08+.58*ease(t,.28,.38));
  }
  if(clip==='Field_Throw'){
    const wind=pulse(t,0,.26,.31,.45),finish=pulse(t,.45,.59,.63,.8);
    turn(rig,'spine_01',.17*finish,-.23*wind+.26*finish,0,true);
    rig.grip('r',.64*(1-ease(t,.41,.46)));
  }
  if(clip==='Keep_Stump'){
    const k=pulse(t,.04,.23,.315,.55);
    turn(rig,'spine_02',.18*k,.21*k,0,true);
    rig.grip('r',.53);
  }
}
