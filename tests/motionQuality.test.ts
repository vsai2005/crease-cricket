import { expect, it } from 'vitest';
import { CameraQuality, SampleTiming } from '../packages/motion/quality';
import { idleFrames } from '../packages/bat-tracking/synthetic';
import { PhoneBatLink } from '../apps/web/src/phoneBat';

it('distinguishes missing and uncertain grips from trusted poses without logging positions', () => {
  const c = new CameraQuality();
  const [frame] = idleFrames({cx:.5,cy:.4,torso:.2,yawDeg:0,hand:'right'},1000);
  c.record(frame, frame.timestamp+72, {trusted:true,confidence:.9});
  c.record(frame, frame.timestamp+92, {trusted:false,confidence:.52});
  c.record({...frame,landmarks:new Float32Array()},frame.timestamp+120,null);
  const s=c.summary(frame.timestamp+130);
  expect(s).toMatchObject({fresh:3,missing:1,uncertain:1,trusted:{count:1,medianMs:72,silenceMs:58}});
  expect(s.visibleFramesByLandmark[15]).toBe(2);
  expect(JSON.stringify(s)).not.toContain('landmarks');
});

it('reports silence even when all packets stop and bounds the latency history', () => {
  const t = new SampleTiming();
  for(let i=0;i<700;i++) t.add(10*i,i);
  expect(t.summary(6990)).toMatchObject({count:700,perSecond:100,p95Ms:669});
  expect(t.summary(9000).perSecond).toBe(0);
});

it('reports phone latency only once synchronized and preserves stale packet age', () => {
  const link=new PhoneBatLink('1234');
  const packet=(seq:number)=>JSON.stringify({t:'s',q:[0,0,0,1],r:[0,0,0],seq,ts:seq+1000});
  link.receive(packet(1),10);
  expect(link.timing.summary(10).medianMs).toBeNull();
  link.receive('{"t":"pong","a":10,"b":1015}',20);
  link.receive(packet(2),680);
  link.receive(packet(2),690);
  expect(link.timing.summary(700)).toMatchObject({count:2,medianMs:678,silenceMs:20});
});
