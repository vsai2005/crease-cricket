import {expect,it} from 'vitest';
import {unmirror} from '../packages/bat-tracking/pipeline';
import {renderPerson} from '../packages/body-tracking/synthetic3d';

it('reflects 3D bends and swaps their sides along with the image landmarks',()=>{
  const f=renderPerson(20,{x:.2,z:3,yawDeg:45},{},{world:true});
  const w=f.world!;
  const original=w.slice();
  const mirrored=unmirror(f);
  for(const [left,right] of [[13,14],[15,16],[25,26],[27,28]]){
    expect(mirrored.world![left*3]).toBe(-original[right*3]);
    expect(mirrored.world![left*3+1]).toBe(original[right*3+1]);
    expect(mirrored.landmarks[left*4]).toBeCloseTo(1-f.landmarks[right*4]);
  }
  expect(w).toEqual(original);
  expect(unmirror(mirrored).world).toEqual(original);
});
