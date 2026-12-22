import { expect,it } from 'vitest';
import { CameraGrip } from '../apps/web/src/phoneBat';

it('matches bat and crease to the phone capture clock across network batches',()=>{
  const c=new CameraGrip();
  for(const t of [100,150,200]) c.update({x:t,y:1,z:0},t,t+40,true,{x:t,z:2,ground:t});
  expect(c.sample(250,175)).toEqual({grip:{x:125,y:1,z:0},body:{x:125,z:2,ground:125}});
  expect(c.sample(250,225)?.grip.x).toBe(175);
  expect(c.sample(250,90)).toBeNull();
  expect(c.sample(250,270)).toBeNull();
  expect(c.sample(501,250)).toBeNull();
  c.update({x:1,y:1,z:1},260,270,false);
  expect(c.sample(280,200)).toBeNull();
});

it('cannot sweep across an expired, invalid or out-of-order camera frame',()=>{
  const c=new CameraGrip();
  const push=(x:number,t:number)=>c.update({x,y:0,z:0},t,t+10,true);
  push(1,10);push(9,500);push(12,490);
  expect(c.sample(530)?.grip.x).toBe(9);
  push(NaN,550);
  expect(c.sample(570)).toBeNull();
});

it('keeps the interpolated grip continuous across a frame rate change',()=>{
  const c=new CameraGrip();
  for(const t of [100,200]) c.update({x:t,y:0,z:0},t,t,true);
  const before=c.sample(225);
  c.update({x:300,y:0,z:0},225,225,true);
  expect(c.sample(225)).toEqual(before);
});

it('keeps camera control until a rotation and the tracked hand are both current',()=>{
  const grip=new CameraGrip();
  grip.update({x:0,y:1,z:0},100,160,true);
  expect(grip.paired(160,-Infinity)).toBe(false);
  expect(grip.paired(180,170)).toBe(true);
  expect(grip.paired(410,405)).toBe(false);
  grip.update({x:0,y:1,z:0},430,460,true);
  expect(grip.paired(480,170)).toBe(false);
  expect(grip.paired(480,470)).toBe(true);
  grip.reset();
  expect(grip.paired(480,470)).toBe(false);
});

it('nudges a confirmed rotation toward measured hand travel without using future samples',()=>{
  const hand=new CameraGrip();
  const v={x:0,y:0,z:-12};
  const push=(t:number,x:number)=>hand.update({x,y:1,z:9},t,t+30,true);
  push(100,0);push(180,.32);
  const left=hand.refineVelocity(v,230,180);
  expect(left.x).toBeCloseTo(1.4);
  expect(left.z).toBe(-12);
  push(240,-.08);
  expect(hand.refineVelocity(v,270,180)).toEqual(left);
  expect(hand.refineVelocity(v,270,240).x).toBeCloseTo(-1.8);
  expect(hand.refineVelocity(v,500,240)).toEqual(v);
  expect(hand.refineVelocity({x:0,y:0,z:0},270,240)).toEqual({x:0,y:0,z:0});
  push(260,1);
  expect(hand.refineVelocity(v,300,260)).toEqual(v);
});
