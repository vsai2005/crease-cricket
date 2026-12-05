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
});
