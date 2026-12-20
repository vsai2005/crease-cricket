import { expect, it } from 'vitest';
import { BatPlayout } from '../packages/cricket/playout';
import { BAT_GEOMETRY } from '../packages/cricket/livebat';
import { warpBat } from '../apps/web/src/contactWarp';

const grip={x:0,y:1,z:9}, tip={...grip,y:1-BAT_GEOMETRY.toe};
const bat={grip,tip};
const distance=(a:typeof grip,b:typeof grip)=>Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z);

it.each([24,30,60,120])('holds blade length during a fast reversal and settles after follow-through at %i Hz',hz=>{
  const p=new BatPlayout();
  p.push(0,grip,tip,0);
  p.sample(0);
  p.push(80,grip,{...grip,y:1+BAT_GEOMETRY.toe},80);
  let last=tip;
  for(let i=1;i<=hz;i++){
    const s=p.sample(80+i*1000/hz)!;
    expect(distance(s.grip,s.tip)).toBeCloseTo(BAT_GEOMETRY.toe,6);
    if(i>1)expect(distance(last,s.tip)).toBeLessThan(.85);
    last=s.tip;
  }
  expect(last.y).toBeCloseTo(1+BAT_GEOMETRY.toe,4);
});

it('keeps contact assistance within reach when the ball is still metres away',()=>{
  const ball={...grip,z:5};
  const drawn=warpBat(bat,{time:2.91,pendingImpact:3,ball,lastHit:null});
  expect(distance(grip,drawn.grip)).toBeLessThan(.22);
  expect(distance(drawn.grip,drawn.tip)).toBeCloseTo(BAT_GEOMETRY.toe);
  expect(bat.grip.z).toBe(9);
});

it('does not slide a toe edge back to the sweet spot',()=>{
  const ball={...tip,x:.045};
  const hit={t:3,point:ball,edge:true};
  const drawn=warpBat(bat,{time:3,ball,lastHit:hit,pendingImpact:null});
  expect(drawn.grip.y).toBeCloseTo(grip.y);
  expect(drawn.grip.x).toBeLessThan(.005);
});
