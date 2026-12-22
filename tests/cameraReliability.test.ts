import { expect, it } from 'vitest';
import { CameraGrip, PhoneBatLink } from '../apps/web/src/phoneBat';
import { cameraSetupReady } from '../apps/web/src/gating';
import { BAT_GEOMETRY } from '../packages/cricket/livebat';
import { BAT_LENGTH_M } from '../packages/bat-tracking';
import { WARP } from '../apps/web/src/contactWarp';

const packet=(seq:number, ts:number, speed:number,session='0123456789abcdef')=>
  JSON.stringify({t:'s',seq,ts,session,q:[0,0,0,1],r:[speed,0,0]});
const cal='{"t":"cal","session":"0123456789abcdef"}';

it('blocks the countdown and play button while calibrating or connecting',()=>{
  expect(cameraSetupReady(true,true,false)).toBe(false);
  expect(cameraSetupReady(true,false,true)).toBe(false);
  expect(cameraSetupReady(false,false,false)).toBe(false);
  expect(cameraSetupReady(true,false,false)).toBe(true);
});

it('reserves a shot once on crossing the minimum peak, never for a waggle',()=>{
  const starts:number[]=[];
  const link=new PhoneBatLink('1234',{onSwingStart:e=>starts.push(e.startTime)});
  link.receive(packet(0,0,0),0);
  link.receive(cal,1);
  [230,300,0].forEach((r,i)=>link.receive(packet(i+1,20+i*16,r),20+i*16));
  expect(starts).toEqual([]);
  [230,385,600,0].forEach((r,i)=>link.receive(packet(i+4,600+i*16,r),600+i*16));
  expect(starts).toEqual([600]);
});

it('accepts a phone reload with a new clock while ignoring the retired session',()=>{
  const link=new PhoneBatLink('1234');
  link.receive(packet(42,5000,0),10);
  link.receive(cal,15);
  expect(link.state).toBe('calibrated');
  link.receive(packet(0,1,0,'aaaaaaaaaaaaaaaa'),20);
  expect(link.state).toBe('linked');
  link.receive(cal,22);
  expect(link.state).toBe('linked');
  link.receive('{"t":"cal","session":"aaaaaaaaaaaaaaaa"}',23);
  link.receive(packet(43,5500,0),25);
  expect(link.state).toBe('calibrated');
  expect(link.lastSampleAt).toBe(20);
});

it('rejects delayed packets and refuses calibration on an expired orientation',()=>{
  const link=new PhoneBatLink('1234');
  link.receive('{"t":"pong","a":0,"b":5}',10);
  link.receive(packet(0,20,0),20);
  link.receive(packet(1,35,550),500);
  expect(link.lastSampleAt).toBe(20);
  expect(link.calibrate(501)).toBe(false);
});

it('requires a fresh camera grip and preserves tracked crease data',()=>{
  const camera=new CameraGrip(),grip={x:0,y:1,z:9},body={x:-.4,z:9,ground:9.4};
  camera.update(grip,20,110,true,body);
  expect(camera.sample(112)).toEqual({grip,body});
  expect(camera.sample(330)).toBeNull();
  camera.update(grip,340,410,false,body);
  expect(camera.sample(411)).toBeNull();
});

it('uses the same physical toe and sweet spot for camera and phone play',()=>{
  expect(BAT_LENGTH_M).toBe(BAT_GEOMETRY.toe);
  expect(WARP.sweet*BAT_LENGTH_M).toBeCloseTo(BAT_GEOMETRY.sweetCentre);
});

it('expires a delayed controller from capture time even if just delivered',()=>{
  const link=new PhoneBatLink('1234');
  link.receive('{"t":"pong","a":0,"b":5}',10);
  link.receive(packet(0,100,0),370);
  expect(link.calibrate(380)).toBe(true);
  expect(link.freshAt(399)).toBe(true);
  expect(link.freshAt(400)).toBe(false);
  expect(link.calibrate(401)).toBe(false);
  link.receive(packet(1,410,0),425);
  expect(link.freshAt(426)).toBe(true);
});

it('signals every successful recalibration, including while already calibrated',()=>{
  let resets=0;
  const link=new PhoneBatLink('1234',{onCalibrated:()=>resets++});
  link.receive(packet(0,0,0),0);
  link.receive(cal,10);
  link.receive(cal,100);
  link.receive(cal,500);
  expect(resets).toBe(2);
});
