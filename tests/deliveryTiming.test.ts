import { expect,it } from 'vitest';
import { DeliveryTiming } from '../apps/web/src/deliveryTiming';

it('isolates the delivery from a slow runup and counts each completed inference once',()=>{
  const t=new DeliveryTiming();
  t.transition('runup',0);
  t.draw(150,140);
  expect(t.transition('delivery',800)?.drawMs).toBe(140);
  t.draw(820,7);
  t.pose({dispatchAge:20,inference:40,age:75,trusted:true,stale:false});
  t.draw(900,8);
  t.pose({dispatchAge:80,inference:90,age:320,trusted:false,stale:true});
  expect(t.transition('delivery',950)).toBeUndefined();
  expect(t.transition('in-play',1000)).toMatchObject({
    stage:'delivery',ms:200,draws:2,drawsHz:10,maxGapMs:100,
    completed:2,trusted:1,stale:1,trustedHz:5,trustedAgeMs:75,
  });
  expect(t.transition('result',1100)).toBeUndefined();
});

it('discards interrupted deliveries and preserves an empty tracking window',()=>{
  const t=new DeliveryTiming();
  t.transition('delivery',0);
  t.draw(10,4);
  t.reset();
  t.transition('delivery',5000);
  expect(t.transition('dead',5400)).toMatchObject({maxGapMs:400,draws:0,modelMs:null,trustedHz:0});
});
