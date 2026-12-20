import { expect,it } from 'vitest';
import { Euler, Quaternion, Vector3 } from 'three';
import { BodyTracker, toWorld } from '../packages/body-tracking';
import { renderPerson } from '../packages/body-tracking/synthetic3d';
import { poseBatterBody } from '../apps/web/src/poses';
import { characterRig } from './characterRigFixture';

const stance={x:0,z:2.6,yawDeg:0};
const rad = Math.PI/180;
it.each([8,10,15,30,60])('separates a hidden ear from a nod, step, twist and crouch at %i Hz',hz=>{
  const b=new BodyTracker();
  for(let i=0;i<=hz*4;i++){
    const t=i*1000/hz, k=Math.max(0,Math.min(1,(t-3000)/300));
    const hidden=t>=2250&&t<2750?[7,8]:[];
    const w=toWorld(b.update(renderPerson(t,{...stance,x:.36*k,crouch:.28*k,headPitchDeg:20*k,twistDeg:40*k},{},{hidden})));
    if(t>=2250&&t<=3000)expect(Math.abs(w!.headPitch/rad)).toBeLessThan(2);
    if(t===4000){
      expect(Math.abs(w!.headPitch/rad-20)).toBeLessThan(4);
      expect(Math.abs(w!.shouldersTurn/rad-40)).toBeLessThan(5);
      expect(Math.abs(w!.root.x+.36)).toBeLessThan(.03);
      expect(Math.abs(w!.drop-.28)).toBeLessThan(.03);
    }
  }
});

it('continues measuring shoulder twist while hips are hidden and keeps head yaw relative to shoulders',()=>{
  const b=new BodyTracker();
  for(let i=0;i<30;i++) b.update(renderPerson(i*40,stance));
  for(let i=30;i<40;i++){
    b.update(renderPerson(i*40,{...stance,twistDeg:30},{},{hidden:[23,24]}));
  }
  const o=b.last!.orientation!;
  expect(o.state).not.toBe('tracked');
  expect(Math.abs(o.hipsYaw)).toBeLessThan(3);
  expect(o.shouldersYaw).toBeGreaterThan(24);
  expect(Math.abs(o.head.yaw)).toBeLessThan(5);
});

it('holds pitch during a brief ear dropout, still tracks turns and relaxes after a long gap',()=>{
  const b=new BodyTracker();
  for(let i=0;i<50;i++) b.update(renderPerson(50*i,{...stance,headPitchDeg:i<30?0:25}));
  const before=b.last!.orientation!.head.pitch;
  expect(before).toBeGreaterThan(18);
  for(let i=50;i<60;i++) b.update(renderPerson(50*i,{...stance,headYawDeg:30},{},{hidden:[7]}));
  expect(b.last!.orientation!.head.pitch).toBeCloseTo(before);
  expect(b.last!.orientation!.head.yaw).toBeGreaterThan(20);
  for(let i=60;i<90;i++) b.update(renderPerson(50*i,stance,{},{hidden:[7,8]}));
  expect(Math.abs(b.last!.orientation!.head.pitch)).toBeLessThan(4);
});

it.each(['left','right'] as const)('drives the full head orientation on the delivered %s batter rig',hand=>{
  const rig=characterRig('batter');
  rig.root.rotation.y=Math.PI;
  rig.root.updateMatrixWorld(true);
  const side=hand==='left'?1:-1;
  const grip=new Vector3(.3*side,1,.32), bat=new Vector3(.1,-1,.1).normalize();
  const body={hipsTurn:side*.9,shouldersTurn:side*.75,leanFwd:.18,leanSide:.1,drop:.15,
    headYaw:side*.25,headPitch:.21,headRoll:.08,footL:null,footR:null,freeHand:null};
  const pose=poseBatterBody(rig,grip,bat,hand,body);
  const delta=new Quaternion().setFromEuler(new Euler(body.headPitch,body.headYaw,-body.headRoll,'YXZ'));
  const goal=rig.toWorldQuat(delta.multiply(rig.restRootQuat('Head')));
  expect(rig.b('Head').getWorldQuaternion(new Quaternion()).angleTo(goal)).toBeLessThan(.001);
  const second=poseBatterBody(rig,grip,bat,hand,{...body,headYaw:0,headPitch:0,headRoll:0});
  expect(pose.batOrigin.distanceTo(second.batOrigin)).toBeLessThan(1e-6);
  expect(pose.batQuat.angleTo(second.batQuat)).toBeLessThan(1e-6);
});
