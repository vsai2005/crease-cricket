import { describe, expect, it } from 'vitest';
import { ballAid, ballCreaseDistance } from '../apps/web/src/ballVisibility';

// Playability V4 regression: in camera play the stadium renders below display resolution, so the 3D ball near the bat
// was a ~1 px smudge while the aid was switched off there. The aid must stay drawn near the bat, at the TRUE size.
describe('ball visibility aid', () => {
  const W = 1280;
  // Graphics V2 (stadium-pitch-ball plan, part 2): near the bat the aid keeps a readable minimum (10 px across on a
  // phone) instead of shrinking to the true size; a ball already larger than that is drawn at its size.
  it('within reach of the bat the ball stays at least 10 px across (never switched off)', () => {
    for (const mode of ['enhanced', 'high'] as const) for (const crease of [0, 0.5, 1.5, 2.1]) for (const r of [1, 2.1, 3, 4.5]) {
      const a = ballAid(r, crease, mode, W);
      expect(a.fade).toBeGreaterThan(0.9);
      expect(a.radius).toBeGreaterThanOrEqual(5);
      expect(a.leatherRadius).toBeGreaterThanOrEqual(Math.min(r, a.radius - a.rimDark - a.rimLight));
    }
  });
  it('far from the bat a small ball is enlarged to a readable minimum', () => {
    const e = ballAid(1.05, 15, 'enhanced', W), h = ballAid(1.05, 15, 'high', W);
    expect(e.fade).toBe(1); expect(e.radius).toBeGreaterThanOrEqual(4);
    expect(h.radius).toBeGreaterThanOrEqual(6); expect(h.radius).toBeGreaterThan(e.radius);
  });
  it('gives way to the 3D ball only when that is large on screen', () => {
    expect(ballAid(9, 0.5, 'enhanced', W).fade).toBe(0);
    expect(ballAid(9, 15, 'high', W).fade).toBe(0);
  });
  it('crease distance: zero inside the contact zone, growing before it', () => {
    expect(ballCreaseDistance({ x: 0.2, z: 9 }, true)).toBe(0);
    expect(ballCreaseDistance({ x: 0, z: 0 }, true)).toBeGreaterThan(5);
  });
  it('a small ball keeps full strength through the hand-over zone between far and near (no dip, no flicker)', () => {
    for (const mode of ['enhanced', 'high'] as const) for (let c = 0; c <= 10; c += 0.05) for (const r of [1, 2.5, 3.3]) { // small: the aid's job (large far balls fade out by design)
      expect(ballAid(r, c, mode, 1280).fade).toBeGreaterThan(0.99);
    }
  });
  it('rims: the outer (dark) width stays on one side of the 1 px palette switch for the whole flight', () => {
    for (let c = 0; c <= 10; c += 0.1) {
      expect(ballAid(2, c, 'high', 1280).rimDark).toBeGreaterThanOrEqual(1);
      expect(ballAid(2, c, 'enhanced', 1280).rimDark).toBeLessThan(1);
    }
  });
});
