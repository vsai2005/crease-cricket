import { expect, it } from 'vitest';
import { DrawTiming } from '../apps/web/src/perfOverlay';

it('counts drawn intervals and stalls independently of callback frequency',()=>{
  const d=new DrawTiming();
  for(const t of [10,50,90,130,250]) d.record(t);
  expect(d.summary()).toEqual({fps:17,p95:120,stalls:1});
  d.reset();
  d.record(9000);
  expect(d.summary().fps).toBe(0);
  for(let i=1;i<=250;i++) d.record(9000+i*40);
  expect(d.summary()).toEqual({fps:25,p95:40,stalls:0});
});
