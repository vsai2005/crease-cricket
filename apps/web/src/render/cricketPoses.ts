import { Euler, MathUtils, Quaternion, Vector3 } from 'three';
import type { HumanRig } from '../rig';

export const ease = MathUtils.smoothstep;
export const pulse = (t:number, a:number, b:number, c:number, d:number) =>
  ease(t,a,b)*(1-ease(t,c,d));

// Apply a character-space rotation to a fresh clip sample, regardless of the
// exported bone axes. Keep the gaze fixed while the shoulders load underneath.
export function turn(rig:HumanRig, name:string, pitch:number, yaw=0, roll=0, steady=false) {
  const bone=rig.b(name);
  const head=steady ? rig.b('Head').getWorldQuaternion(new Quaternion()) : null;
  const frame=rig.root.getWorldQuaternion(new Quaternion());
  const delta=new Quaternion().setFromEuler(new Euler(pitch,yaw,roll,'YXZ'));
  const world=frame.clone().multiply(delta).multiply(frame.invert());
  // Only refresh ancestor chains here. Rendering (or the next IK query)
  // updates descendants once, instead of traversing both hands on every turn.
  const parent=bone.parent!.getWorldQuaternion(new Quaternion());
  bone.quaternion.premultiply(parent.clone().invert().multiply(world).multiply(parent));
  if(head){
    const skull=rig.b('Head');
    skull.quaternion.copy(skull.parent!.getWorldQuaternion(parent).invert().multiply(head));
  }
}

export function trigger(rig:HumanRig, phase:number) {
  const load=pulse(phase,.22,.48,.55,.83);
  const lift=pulse(phase,0,.18,.22,.37)+pulse(phase,.49,.69,.78,1);
  turn(rig,'spine_01',.032*load,-.085-.053*load,-.022*load,true);
  turn(rig,'upperarm_l',-.087*lift);
}

export function keeperSet(rig:HumanRig, up:boolean) {
  turn(rig,'spine_02',up?.115:.057,0,0,true);
  for(const side of ['l','r'] as const) {
    const sign=side==='l'?1:-1;
    const wrist=rig.b('hand_'+side).getWorldPosition(new Vector3());
    const p=rig.root.worldToLocal(wrist);
    p.x=sign*(up?.102:.115);
    p.z+=up?.064:.028;
    const pole=new Vector3(sign,-.45,-.75).transformDirection(rig.root.matrixWorld);
    rig.ik(side,'arm',rig.toWorld(p),pole);
    rig.orientHand(side,new Vector3(-sign*.29,-.82,.5).transformDirection(rig.root.matrixWorld),
      new Vector3(-sign*.35,.45,1).transformDirection(rig.root.matrixWorld));
  }
}

export function approach(rig:HumanRig,stride:number) {
  const beat=Math.sin(stride/1.9*2*Math.PI);
  turn(rig,'spine_02',.076+.026*beat*beat,.105*beat,.035*beat,true);
  turn(rig,'lowerarm_r',-.16-.1*beat);
}

export function officialSet(rig:HumanRig,square:boolean,watch:boolean,t:number) {
  const scan=Math.sin(t*Math.PI);
  turn(rig,'spine_02',watch?.068:.018,square?-.13:.024*scan);
  turn(rig,'neck_01',watch?-.055:0,square?.21+.12*scan:-.025*scan);
}
