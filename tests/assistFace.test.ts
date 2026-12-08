import { describe, expect, it } from 'vitest';
import { BAT_GEOMETRY, sweepContact, type BallSample, type BatSample } from '../packages/cricket/livebat';

// Playability V4 regression: Easy mode widens the bat by 0.12 m. A ball passing just beside the blade then touched
// only that widened margin, nearest to the blade's EDGE, and glanced off toward the keeper / slips: near-misses became
// thin edges. An assisted contact beside the blade is now met on the face; a ball that truly meets the edge stays one.
type P = { x: number; y: number; z: number };
const at = { x: -0.1, y: 0.6, z: 8.9 }, tc = 1;
function ballPath(p: P, t0: number, v = 30): BallSample[] {
  return Array.from({ length: 60 }, (_, i) => {
    const t = t0 - 0.25 + i / 120;
    return { t, position: { x: p.x, y: p.y, z: p.z + v * (t - t0) }, velocity: { x: 0, y: 0, z: v } };
  });
}
function bat(t: number, grip: P, trusted = true): BatSample {
  return { t, grip, tip: { x: grip.x, y: grip.y - 0.86, z: grip.z }, trusted };
}
// Vertical bat, blade point 0.66 m from the grip (the sweet spot) at the ball's height, offset sideways by `dx`, swung
// toward the bowler (-z) through the ball's path.
const swing = (dx: number, assist: number) => sweepContact(
  bat(tc - 0.05, { x: at.x + dx, y: at.y + BAT_GEOMETRY.sweetCentre, z: at.z + 0.3 }),
  bat(tc + 0.05, { x: at.x + dx, y: at.y + BAT_GEOMETRY.sweetCentre, z: at.z - 0.3 }),
  ballPath(at, tc), { assist, hand: 1 });

describe('Easy-mode contact assist', () => {
  const clear = BAT_GEOMETRY.halfWidth + 0.036 + 0.05; // ball 5 cm clear of the blade's edge
  it('an assisted near-miss beside the blade is met on the face, not glanced off an edge', () => {
    for (const side of [1, -1]) {
      const hit = swing(side * clear, 0.12)!;
      expect(hit).not.toBeNull();
      expect(['inside-edge', 'outside-edge']).not.toContain(hit.region);
      expect(Math.abs(hit.normal.x)).toBeLessThan(0.5); // face normal (along the swing), not the sideways edge normal
    }
  });
  it('without assist the same ball is a clean miss', () => {
    expect(swing(clear, 0)).toBeNull();
  });
  it('a ball that truly clips the edge (within a ball radius) is still an edge, assisted or not', () => {
    const edge = BAT_GEOMETRY.halfWidth + 0.02;
    for (const assist of [0, 0.12]) expect(['inside-edge', 'outside-edge']).toContain(swing(edge, assist)!.region);
  });
  it('a ball passing behind the blade is never turned into a clean face hit by assist', () => {
    // A sideways swing at 6 m/s (+x; the face turns to +x) while the ball comes down the pitch (+z, along the blade's
    // width) 8 cm BEHIND the blade (-x): it enters the widened bat but never touches the real one.
    const s = (t: number, x: number) => bat(t, { x, y: at.y + BAT_GEOMETRY.sweetCentre, z: at.z });
    const hit = sweepContact(s(tc - 0.05, at.x - 0.15), s(tc + 0.05, at.x + 0.45), ballPath({ x: at.x + 0.07, y: at.y, z: at.z }, tc), { assist: 0.12, hand: 1 });
    expect(hit).not.toBeNull(); // the widened bat does reach it
    expect(['sweet-spot', 'upper-blade', 'lower-blade', 'toe']).not.toContain(hit!.region);
  });
  it('when the ball is still closing on the real edge at the end of a camera interval, assist waits for the next one', () => {
    const edge = BAT_GEOMETRY.halfWidth + 0.02;
    const sample = (t: number) => bat(t, { x: at.x + edge, y: at.y + BAT_GEOMETRY.sweetCentre, z: at.z }); // bat still
    const path = ballPath(at, tc);
    const real = sweepContact(sample(tc - 0.2), sample(tc + 0.2), path, { assist: 0, hand: 1 })!;
    expect(['inside-edge', 'outside-edge']).toContain(real.region);
    const s1 = real.t - 0.002; // the camera sample lands 2 ms before the real edge contact
    expect(sweepContact(sample(s1 - 0.1), sample(s1), path, { assist: 0.12, hand: 1 })).toBeNull(); // deferred
    const next = sweepContact(sample(s1), sample(s1 + 0.1), path, { assist: 0.12, hand: 1 })!;
    expect(['inside-edge', 'outside-edge']).toContain(next.region); // the real edge, not an assisted face hit
  });
});
