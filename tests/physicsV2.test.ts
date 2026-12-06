import { describe, expect, it } from 'vitest';
import { CricketGame, type SwingShape } from '../packages/cricket';
import { cameraShape, guideShape, phoneShape } from '../apps/web/src/swingShape';
import { tipVelocity } from '../apps/web/src/phoneBat';

/** Swing (camera Easy) exactly at the ball's arrival with a measured shape; the ball's flight 0.25 s later. */
function hit(shape: SwingShape, seed = 11) {
  const g = new CricketGame({ seed, difficulty: 'practice', batControl: 'live', swingAssist: true, timingScale: 1.5 }); g.start();
  let s = g.getSnapshot();
  while (s.time < s.contactTime - 1e-9 && s.phase === 'bowling') { g.update(Math.min(1 / 240, s.contactTime - s.time)); s = g.getSnapshot(); }
  const ok = g.swing('straight', 0.8, 0, shape);
  const t0 = g.getSnapshot().time;
  let a = g.getSnapshot().ball;
  for (let i = 0; i < 12; i++) g.update(1 / 120);
  a = { ...g.getSnapshot().ball };
  for (let i = 0; i < 30; i++) g.update(1 / 120);
  const b = g.getSnapshot().ball, dt = g.getSnapshot().time - t0 - 0.1;
  const v = { x: (b.x - a.x) / dt, y: (b.y - a.y) / dt, z: (b.z - a.z) / dt };
  return { ok, quality: g.getSnapshot().contactQuality, v, speed: Math.hypot(v.x, v.y, v.z), angle: Math.atan2(v.x, -v.z) * 180 / Math.PI };
}

describe('Physics V2: the swing shapes the shot (right-hander: off side = +x)', () => {
  it('direction follows the swing: off side, straight, leg side', () => {
    const off = hit({ angleDeg: 45, elevDeg: 4, speed: 22 }), straight = hit({ angleDeg: 0, elevDeg: 4, speed: 22 }), leg = hit({ angleDeg: -80, elevDeg: 8, speed: 22 });
    for (const r of [off, straight, leg]) expect(r.ok).toBe(true);
    expect(off.angle).toBeGreaterThan(15);
    expect(Math.abs(straight.angle)).toBeLessThan(25);
    expect(leg.angle).toBeLessThan(-35);
  });
  it('a rising swing lifts the ball; a level one keeps it lower', () => {
    const loft = hit({ angleDeg: 0, elevDeg: 24, speed: 24 }), level = hit({ angleDeg: 0, elevDeg: 2, speed: 24 });
    const launch = (r: ReturnType<typeof hit>) => Math.atan2(r.v.y, Math.hypot(r.v.x, r.v.z)) * 180 / Math.PI;
    expect(launch(loft)).toBeGreaterThan(launch(level) + 8);
  });
  it('a harder swing hits the ball faster', () => {
    expect(hit({ angleDeg: 0, elevDeg: 6, speed: 30 }).speed).toBeGreaterThan(hit({ angleDeg: 0, elevDeg: 6, speed: 14 }).speed * 1.3);
  });
});

describe('measured swing shapes', () => {
  it('camera: sideways hand travel and the shot label set direction and lift; hand speed sets bat speed', () => {
    const cover = cameraShape({ shot: 'cover', peakSpeed: 7, delta: { x: 0.9, y: 0, z: 0 } });
    const pull = cameraShape({ shot: 'pull', peakSpeed: 7, delta: { x: -1, y: 0.2, z: 0 } });
    expect(cover.angleDeg).toBeGreaterThan(30); expect(pull.angleDeg).toBeLessThan(-60);
    expect(cameraShape({ shot: 'loft', peakSpeed: 6, delta: { x: 0, y: 0.5, z: 0 } }).elevDeg).toBeGreaterThan(15);
    expect(cameraShape({ shot: 'straight', peakSpeed: 9, delta: { x: 0, y: 0, z: 0 } }).speed).toBeGreaterThan(cameraShape({ shot: 'straight', peakSpeed: 4, delta: { x: 0, y: 0, z: 0 } }).speed);
  });
  it('phone: tip velocity -> direction (toward the bowler = 0, right-hander off side +), lift, speed', () => {
    const drive = phoneShape({ x: 0, y: 4, z: -20 }, 1);
    expect(drive.angleDeg).toBeCloseTo(0, 5); expect(drive.elevDeg).toBeCloseTo(11.3, 0); expect(drive.speed).toBeCloseTo(20.4, 0);
    expect(phoneShape({ x: 10, y: 0, z: -10 }, 1).angleDeg).toBeCloseTo(45, 5);
    expect(phoneShape({ x: 10, y: 0, z: -10 }, -1).angleDeg).toBeCloseTo(-45, 5); // left-hander: +x is the leg side
  });
  it('phone tip velocity from bat directions around the peak', () => {
    const recent = [{ ts: 0, dir: { x: 0, y: -1, z: 0 } }, { ts: 50, dir: { x: 0, y: 0, z: -1 } }];
    const v = tipVelocity(recent, 25)!;
    expect(v.z).toBeLessThan(-15); expect(v.y).toBeGreaterThan(15); // swinging forward and up
    expect(tipVelocity(recent, 500)).toBeNull();
  });
  it('Beginner guidance keeps shots in the field and gives them pace; blocks stay blocks; Natural untouched', () => {
    const wild = { angleDeg: 150, elevDeg: 40, speed: 6 };
    const b = guideShape(wild, 'beginner');
    expect(b.angleDeg).toBeLessThan(110); expect(b.elevDeg).toBeLessThan(33); expect(b.speed).toBe(15);
    expect(guideShape({ angleDeg: 0, elevDeg: -4, speed: 2 }, 'beginner').speed).toBe(2);
    expect(guideShape(wild, 'natural')).toEqual(wild);
  });
});

import { classicImpact } from '../packages/cricket/stroke';
describe('Physics V2 tuning: where the bat meets the ball matters (Bower 2012: impact location strongly changes rebound)', () => {
  const out = (f: number, bat = 24, vin = 20) => {
    const r = classicImpact('straight', 'good', 0.8, f, 'right', { position: { x: 0, y: 0.35, z: 9.2 }, velocity: { x: 0, y: -1, z: vin }, spin: { x: 0, y: 0, z: 0 } }, 1, { angleDeg: 0, elevDeg: 4, speed: bat });
    return { speed: Math.hypot(r.velocity.x, r.velocity.y, r.velocity.z), region: r.region };
  };
  it('a middled measured swing is fastest; a badly mistimed one loses at least a quarter of its pace', () => {
    const mid = out(0), late = out(0.9), early = out(-0.9);
    expect(mid.region).toBe('sweet-spot');
    expect(late.speed).toBeLessThan(mid.speed * 0.75);
    expect(early.speed).toBeLessThan(mid.speed * 0.8);
  });
  it('exit speeds stay in a believable range (club bat speeds 15-30 m/s at 47-120 km/h bowling)', () => {
    for (const vin of [13, 22, 33]) for (const bat of [15, 22, 30]) {
      const s = out(0, bat, vin).speed;
      expect(s).toBeGreaterThan(18); expect(s).toBeLessThanOrEqual(46);
    }
  });
});
