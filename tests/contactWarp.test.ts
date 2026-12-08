import { describe, expect, it } from 'vitest';
import { warpBat, WARP } from '../apps/web/src/contactWarp';

const bat = { grip: { x: 0, y: 1, z: 9 }, tip: { x: 0, y: 0.14, z: 9 } }; // hanging, 0.86 m
const sweetOf = (b: typeof bat) => ({ x: b.grip.x + (b.tip.x - b.grip.x) * WARP.sweet, y: b.grip.y + (b.tip.y - b.grip.y) * WARP.sweet, z: b.grip.z + (b.tip.z - b.grip.z) * WARP.sweet });
const ball = { x: 0.3, y: 0.5, z: 8.8 };

describe('contact warp (drawn bat meets the ball)', () => {
  it('untouched with nothing committed', () => {
    expect(warpBat(bat, { time: 3, ball, pendingImpact: null, lastHit: null })).toEqual({ ...bat, weight: 0 });
  });
  it('blends in over the last 0.18 s and puts the sweet spot exactly on the ball at the impact', () => {
    expect(warpBat(bat, { time: 2.7, ball, pendingImpact: 3, lastHit: null }).weight).toBe(0);
    const mid = warpBat(bat, { time: 2.91, ball, pendingImpact: 3, lastHit: null });
    expect(mid.weight).toBeGreaterThan(0.2); expect(mid.weight).toBeLessThan(0.8);
    const at = warpBat(bat, { time: 3, ball, pendingImpact: 3, lastHit: null });
    const s = sweetOf(at);
    expect(s.x).toBeCloseTo(ball.x, 9); expect(s.y).toBeCloseTo(ball.y, 9); expect(s.z).toBeCloseTo(ball.z, 9);
    expect(Math.hypot(at.tip.x - at.grip.x, at.tip.y - at.grip.y, at.tip.z - at.grip.z)).toBeCloseTo(0.86, 9); // bat keeps its shape
  });
  it('holds on the contact point, then glides back to the real bat', () => {
    const hit = { t: 3, point: ball };
    expect(sweetOf(warpBat(bat, { time: 3.04, ball: { x: 5, y: 5, z: 5 }, pendingImpact: null, lastHit: hit })).x).toBeCloseTo(ball.x, 9);
    const back = warpBat(bat, { time: 3.2, ball, pendingImpact: null, lastHit: hit });
    expect(back.weight).toBeGreaterThan(0); expect(back.weight).toBeLessThan(1);
    expect(warpBat(bat, { time: 3.5, ball, pendingImpact: null, lastHit: hit }).weight).toBe(0);
    expect(warpBat(bat, { time: 1, ball, pendingImpact: null, lastHit: hit }).weight).toBe(0); // next delivery: earlier time
  });
});
