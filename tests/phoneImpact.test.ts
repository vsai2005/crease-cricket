import {expect,it} from 'vitest';
import {ImpactReceiver} from '../packages/phone-link/impact';

it('gives one bounded pulse for a hit and a double pulse for an edge',()=>{
  const receiver=new ImpactReceiver();
  const hit={at:100,ms:35,edge:false};
  expect(receiver.accept(hit,125)).toEqual([35]);
  expect(receiver.accept(hit,130)).toBeNull();
  expect(receiver.accept({...hit,at:300,edge:true},330)).toEqual([14,22,18]);
  expect(receiver.accept({...hit,at:600,ms:400},630)).toEqual([80]);
});
it('discards delayed, future or invalid haptics',()=>{
  const receiver=new ImpactReceiver();
  for(const at of [0,1200,NaN]) expect(receiver.accept({at,ms:30,edge:false},1000)).toBeNull();
});
