import {expect,it} from 'vitest';
import {Vector3} from 'three';
import {characterRig} from './characterRigFixture';
import {poseBatterBody} from '../apps/web/src/poses';
it('bounds full rig solves for wide camera swings on both sides',()=>{
 const rig=characterRig('batter');
 let calls=0;
 const reset=rig.reset.bind(rig);
 rig.reset=()=>{calls++;reset()};
 for(let n=0;n<72;n++){
   const a=Math.floor(n/2)*Math.PI/18, h=n%2?1:-1;
   const before=calls;
   poseBatterBody(rig,new Vector3(h*.7*Math.sin(a),1.1+.65*Math.cos(a),.45+.55*Math.sin(a)),new Vector3(.1,-Math.cos(a),Math.sin(a)).normalize(),h===1?'right':'left',{hipsTurn:-h,shouldersTurn:-h*.9,leanFwd:.15,leanSide:0,drop:.1,headYaw:.1,headPitch:0,headRoll:0,footL:null,footR:null,freeHand:null});
   expect(calls-before).toBeLessThanOrEqual(2);
   for(const k of ['pelvis','Head','foot_l','foot_r','hand_l','hand_r']){
     expect(rig.b(k).getWorldPosition(new Vector3()).toArray().every(Number.isFinite)).toBe(true);
   }
 }
},30000);
