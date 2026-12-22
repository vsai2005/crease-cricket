import { expect, it } from 'vitest';
import { FootTracker } from '../packages/body-tracking/feet';

const ground={x:0,y:0,z:0};
const raised={x:0,y:.18,z:0};
function standing(){
  const foot=new FootTracker().left;
  for(let t=0;t<=500;t+=50) foot.update(ground,1,t,0);
  return foot;
}

it.each([8,10,15,30,60])('starts lifting on the confirming frame at %i Hz',hz=>{
  const foot=standing(), dt=1000/hz;
  let firstLift=0;
  for(let n=1;n<=12;n++){
    const state=foot.update(raised,1,500+dt*n,0)!;
    if(n===1)expect(state.planted).toBe(true);
    if(!state.planted){
      firstLift=state.lift;
      expect(firstLift).toBeLessThanOrEqual(state.tracked.y*.5+1e-5);
      break;
    }
  }
  expect(firstLift).toBeGreaterThan(0);
});

it('does not slide a planted foot on a single bad ankle measurement',()=>{
  const foot=standing();
  const jump=foot.update({x:.5,y:0,z:0},1,600,0)!;
  expect(jump.planted).toBe(true);
  expect(jump.position).toEqual(ground);
});

it('does not combine step evidence across lost frames or a stalled stream',()=>{
  const foot=standing();
  foot.update(raised,1,600,0);
  expect(foot.update(raised,1,1000,0)?.planted).toBe(true);
  foot.update(null,0,1050);
  expect(foot.update(raised,1,1150,0)?.planted).toBe(true);
});

it('turns a raised foot by the same angle over 200 ms at different sampling rates',()=>{
  const turn=(hz:number)=>{
    const foot=standing();
    for(let t=550;t<=1000;t+=50)foot.update(raised,1,t,0);
    let heading=0;
    for(let i=1;i<=hz/5;i++)heading=foot.update(raised,1,1000+i*1000/hz,1)!.heading!;
    return heading;
  };
  expect(turn(10)).toBeGreaterThan(.7);
  expect(turn(10)).toBeCloseTo(turn(30),5);
});
