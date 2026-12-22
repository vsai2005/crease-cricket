import { expect, it } from 'vitest';
import { Vector3 } from 'three';
import { BodyTracker, toWorld } from '../packages/body-tracking';
import { renderPerson } from '../packages/body-tracking/synthetic3d';
import { FootTracker } from '../packages/body-tracking/feet';
import { poseBatterBody } from '../apps/web/src/poses';
import { characterRig } from './characterRigFixture';

function standing(){
  const foot=new FootTracker().left;
  for(let t=0;t<=500;t+=50) foot.update({x:0,y:0,z:0},1,t);
  return foot;
}

it('holds the displayed ankle through a missed sample mid-step',()=>{
  const foot=standing();
  const raised={x:.28,y:.18,z:0};
  foot.update(raised,1,550);
  const last=foot.update(raised,1,600)!;
  expect(last.planted).toBe(false);
  expect(foot.update(null,0,650)?.position).toEqual(last.position);
});

it.each([8,10,15,30,60])('shows most of a confirmed step within 100 ms at %i Hz',hz=>{
  const foot=standing();
  let released=0;
  for(let i=1;i<=hz;i++){
    const t=500+i*1000/hz;
    const s=foot.update({x:.24,y:.16,z:0},1,t)!;
    if(!s.planted && !released)released=t;
    if(released && t-released>=99.99){
      expect(s.lift).toBeGreaterThan(.12);
      expect(s.position.x).toBeGreaterThan(.18);
      return;
    }
  }
  throw Error('no confirmed step');
});

it.each(['left','right'] as const)('grounds both feet in a wide %s stance',hand=>{
  const rig=characterRig('batter');
  const sign=hand==='right'?1:-1;
  const body={hipsTurn:-sign*1.25,shouldersTurn:-sign*1.25,leanFwd:.1,leanSide:0,drop:0,
    headYaw:0,headPitch:0,headRoll:0,footL:new Vector3(.05,.105,sign*.62),
    footR:new Vector3(-.05,.105,-sign*.22),freeHand:null,planted:[true,true] as [boolean,boolean]};
  poseBatterBody(rig,new Vector3(.3,1,.32),new Vector3(0,-1,0),hand,body);
  for(const side of ['l','r']){
    const ankle=rig.b('foot_'+side).getWorldPosition(new Vector3());
    expect(ankle.distanceTo(rig.toWorld(side==='l'?body.footL:body.footR))).toBeLessThan(.01);
  }
});

it('fades to stance by elapsed time and resumes an interrupted return without snapping',()=>{
  const foot=standing();
  for(let t=550;t<=1500;t+=50){
    const s=foot.update(null,0,t)!;
    expect(s.recoveryInfluence).toBeCloseTo(Math.min(1,(1500-t)/750));
  }
  const ground={x:0,y:0,z:0};
  expect(foot.update(ground,1,1550)?.recoveryInfluence).toBe(0);
  expect(foot.update(ground,1,1640)?.recoveryInfluence).toBeCloseTo(.5);
  expect(foot.update(null,0,1690)?.recoveryInfluence).toBeCloseTo(.5);
  expect(foot.update(ground,1,1740)?.recoveryInfluence).toBeCloseTo(.5);
  expect(foot.update(ground,1,1920)?.recoveryInfluence).toBe(1);
});

it('shifts the pelvis toward support without moving the tracked bat or sliding the feet',()=>{
  const rig=characterRig('batter');
  const sample=(weight:number|null)=>{
    const body={hipsTurn:0,shouldersTurn:0,leanFwd:.08,leanSide:0,drop:.12,
      headYaw:0,headPitch:0,headRoll:0,footL:new Vector3(.22,.105,0),
      footR:new Vector3(-.22,.105,0),freeHand:null,planted:[true,true] as [boolean,boolean],weight};
    const pose=poseBatterBody(rig,new Vector3(0,1.24,.3),new Vector3(0,-1,0),'right',body);
    const pos=(bone:string)=>rig.b(bone).getWorldPosition(new Vector3());
    return {pose,hip:pos('pelvis'),l:pos('foot_l'),r:pos('foot_r')};
  };
  const neutral=sample(null),left=sample(0),right=sample(1);
  expect(left.hip.x-neutral.hip.x).toBeCloseTo(.03,3);
  expect(right.hip.x-neutral.hip.x).toBeCloseTo(-.03,3);
  for(const s of [left,right]){
    expect(s.pose.batOrigin.distanceTo(neutral.pose.batOrigin)).toBeLessThan(1e-6);
    expect(s.pose.batQuat.angleTo(neutral.pose.batQuat)).toBeLessThan(1e-6);
    expect(s.l.distanceTo(neutral.l)).toBeLessThan(.001);
    expect(s.r.distanceTo(neutral.r)).toBeLessThan(.001);
  }
});

it('recovers at a new landing point after full loss and keeps the old lock out of the blend',()=>{
  const foot=standing();
  foot.update(null,0,1600);
  const landed={x:.32,y:0,z:0};
  for(let t=1650;t<=2050;t+=50){
    const s=foot.update(landed,1,t)!;
    expect(s.position.x).toBeCloseTo(landed.x);
    if(t===2050)expect(s.planted).toBe(true);
  }
});

it('continues a confirmed step even if alternate frames disappear',()=>{
  const foot=standing(), raised={x:.28,y:.18,z:0};
  foot.update(raised,1,550);
  foot.update(raised,1,600);
  for(let t=650;t<=950;t+=100){
    foot.update(null,0,t);
    foot.update(raised,1,t+50);
  }
  expect(foot.update(null,0,1050)?.lift).toBeGreaterThan(.14);
});

it.each([8,10,15,30,60])('passes alternating foot support from generated landmarks to the stadium at %i Hz',hz=>{
  const tracker=new BodyTracker();
  for(let i=0;i<=6*hz;i++){
    const t=i*1000/hz;
    const lift={x:0,y:.16,z:0};
    const footL=t>2000 && t<=3000 ? lift : undefined;
    const footR=t>4000 && t<=5000 ? lift : undefined;
    const world=toWorld(tracker.update(renderPerson(t,{x:0,z:2.6,yawDeg:0,footL,footR})));
    if(i%hz===0 && t>=2000){
      expect(world?.planted).toEqual([!footL,!footR]);
      expect(world?.weight).toBeCloseTo(footL ? 1 : footR ? 0 : .5,2);
    }
  }
});
