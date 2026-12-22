import { expect, it } from 'vitest';
import { batToWorld, type BatPose } from '../packages/bat-tracking';

import { sequence } from '../packages/body-tracking/synthetic3d';
import { FreeTracker } from '../packages/bat-tracking/pipeline';

const neutral = { x: 0, y: -1, z: 0.5 };
const pose: BatPose = {
  timestamp: 0, grip: neutral, dir: {x:0,y:0,z:1}, trusted:true, confidence:1,
  imageGrip:neutral, imageTip:neutral, yawDeg:0, tipSpeed:0, handsSeen:2,
};

for (const hand of ['left','right'] as const) {
  for (const mode of ['beginner','easy','natural'] as const) {
    it(`preserves full reach and adds a step once for ${hand} / ${mode}`,()=>{
      const opts = {hand,mode,movement:'full',neutral} as const;
      const start = batToWorld(pose,opts);
      const moved = batToWorld({...pose,grip:{x:.4,y:-.8,z:.8},root:{x:.3,y:-.2,z:-.5}},opts);
      for (const point of ['grip','tip'] as const) {
        expect(moved[point].x-start[point].x).toBeCloseTo(.3+(hand==='left'?-.2:.2));
        expect(moved[point].y-start[point].y).toBeCloseTo(-.1);
        expect(moved[point].z-start[point].z).toBeCloseTo(-.65);
      }
    });
  }
}

it('amplifies compact hand travel while keeping the same step distance',()=>{
  const opts = {hand:'right',mode:'easy',movement:'compact',neutral} as const;
  const start = batToWorld(pose,opts);
  const moved = batToWorld({...pose,grip:{...neutral,x:.4},root:{x:.3,y:0,z:0}},opts);
  expect(moved.grip.x-start.grip.x).toBeCloseTo(.3+.2*1.7);
});

for (const world of [true,false]) {
  it(`follows a diagonal step at 60 Hz with world landmarks ${world}`,()=>{
    const start={x:0,z:2.6,yawDeg:-90}, end={...start,x:.3,z:2.1};
    const tracker=new FreeTracker({hand:'right',control:'easy',movement:'full',body:'balanced'});
    const frames=sequence([{t:0,spec:start},{t:1400,spec:start},{t:2200,spec:end},{t:3500,spec:end}],
      60,{aspect:16/9,tiltDeg:0,height:1.1},{noise:.0015,seed:11,world,worldNoise:.01});
    const outputs=frames.map(frame=>tracker.push(frame));
    expect(outputs.some(o=>o.event)).toBe(false);
    const final=outputs.at(-1)!;
    expect(final.pose?.trusted).toBe(true);
    expect(final.pose?.root?.x).toBeCloseTo(-.3,1);
    expect(final.pose?.root?.z).toBeCloseTo(-.5,1);
  });
}

it('warns before both hands leave the portrait frame and withholds an invisible bat',()=>{
  const start={x:0,z:2.6,yawDeg:90}, end={...start,x:.3,z:2.1};
  const tracker=new FreeTracker({hand:'left',control:'easy',movement:'full',body:'balanced'});
  const frames=sequence([{t:0,spec:start},{t:1400,spec:start},{t:2200,spec:end},{t:3500,spec:end}],
    30,{aspect:9/16,tiltDeg:12,height:1.1},{noise:.0015,seed:11});
  const outputs=frames.map(frame=>tracker.push(frame));
  expect(outputs.some(o=>o.pose?.trusted && o.full?.root?.edge==='right')).toBe(true);
  expect(outputs.at(-1)?.pose?.trusted).toBeFalsy();
  expect(outputs.some(o=>o.event)).toBe(false);
});
