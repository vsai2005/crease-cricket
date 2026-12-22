import {expect,it} from 'vitest';
import {CameraBody} from '../apps/web/src/render/cameraBody';
import type {WorldBody} from '../packages/body-tracking';

const point={x:0,y:0,z:0};
const pose:WorldBody={root:point,bat:point,drop:0,hipsTurn:0,shouldersTurn:0,
  leanFwd:0,leanSide:0,headYaw:0,headPitch:0,headRoll:0,feet:[point,point],
  planted:[true,true],wrists:[point,point],confidence:1,state:'tracked',nearEdge:false,edge:null};

it('eases torso motion without delaying contacts, gaze or the first step',()=>{
  const display=new CameraBody();
  display.sample(pose,.033);
  const target={...pose,drop:.2,hipsTurn:.8,leanFwd:.2,headYaw:.5,root:{...point,x:.3}};
  const first=display.sample(target,.033);
  expect(first.drop).toBeLessThan(.2);
  expect(first.drop).toBeGreaterThan(.18);
  expect(first.hipsTurn).toBeLessThan(.8);
  expect(first.hipsTurn).toBeGreaterThan(.7);
  expect(first.headYaw).toBe(.5);
  expect(first.feet).toBe(target.feet);
  expect(first.root).toBe(target.root);
  expect(first.wrists).toBe(target.wrists);
  expect(target.hipsTurn).toBe(.8);
  for(let i=0;i<10;i++)display.sample(target,.033);
  expect(display.sample(target,.033).hipsTurn).toBeCloseTo(.8,4);
  display.reset();
  expect(display.sample(pose,.033)).toBe(pose);
});

it('follows the shortest shoulder arc and resets after a display stall',()=>{
  const display=new CameraBody();
  display.sample({...pose,shouldersTurn:Math.PI-.03},.016);
  const out=display.sample({...pose,shouldersTurn:-Math.PI+.03},.016);
  expect(Math.cos(out.shouldersTurn)).toBeLessThan(-.999);
  expect(display.sample(pose,.25)).toBe(pose);
});
