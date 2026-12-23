import { PerspectiveCamera, Vector2, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { ballAid, ballCreaseDistance, ballSmear } from '../apps/web/src/ballVisibility';

// Playability V4 regression: in camera play the stadium renders below display resolution, so the 3D ball near the bat
// was a ~1 px smudge while the aid was switched off there. The aid must stay drawn near the bat, at the TRUE size.
describe('ball visibility aid', () => {
  const W = 1280;
  // Near the bat the aid keeps a readable minimum instead of shrinking to the true size; a ball already larger than that is
  // drawn at its size. 2026-12-23 (Sai: the ball looks big): 7.6 px across on a phone, 10.8 px for the large ball.
  it('within reach of the bat the ball keeps a readable size (never switched off)', () => {
    for (const [mode, least] of [['enhanced', 3.8], ['high', 5]] as const) for (const crease of [0, 0.5, 1.5, 2.1]) for (const r of [1, 2.1, 3, 3.8]) {
      const a = ballAid(r, crease, mode, W);
      expect(a.fade).toBeGreaterThan(0.9);
      expect(a.radius).toBeGreaterThanOrEqual(least);
      expect(a.radius).toBeGreaterThanOrEqual(r); // never smaller than the ball itself
    }
  });
  it('far from the bat a small ball is enlarged to a readable minimum', () => {
    const e = ballAid(1.05, 15, 'enhanced', W), h = ballAid(1.05, 15, 'high', W);
    expect(e.fade).toBe(1); expect(e.radius).toBeGreaterThanOrEqual(3);
    expect(h.radius).toBeGreaterThanOrEqual(6); expect(h.radius).toBeGreaterThan(e.radius);
  });
  it('beside the bowler on a phone the ball is not wider than his head, and grows on the way', () => {
    // A phone held sideways: 844 px wide, a man at the bowler's end is about 35 px tall and his helmet 6 px wide.
    const release = ballAid(.65, 15, 'enhanced', 844), bat = ballAid(1.6, 0, 'enhanced', 844);
    expect(release.radius * 2).toBeLessThanOrEqual(6);
    expect(bat.radius).toBeGreaterThan(release.radius * 1.3);
  });
  it('a struck ball stays a little larger, its trail is often hidden behind it', () => {
    expect(ballAid(.5, 40, 'enhanced', 844, true).radius).toBeGreaterThan(ballAid(.5, 40, 'enhanced', 844).radius * 1.2);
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
  it('only grows on its way to the bat', () => {
    // It used to shrink by a quarter there. A ball of the real size grows as it comes; so must the drawn one.
    for (const mode of ['enhanced', 'high'] as const) for (const W of [844, 1280]) {
      let before = 0;
      for (let c = 18; c >= 0; c -= .25) { const r = ballAid(1 + (18 - c) * .12, c, mode, W).radius; expect(r).toBeGreaterThanOrEqual(before - 1e-9); before = r; }
    }
  });
});

describe('the ball drawn out along its flight', () => {
  const view = new Vector2(844, 390), ball = new Vector3(12, .5, -20);
  const looking = (x: number) => { const c = new PerspectiveCamera(30, 844 / 390, .1, 400); c.position.set(0, 3, 14); c.lookAt(x, 1, -20); c.updateMatrixWorld(); c.updateProjectionMatrix(); return c; };
  const seen = (c: PerspectiveCamera, p: Vector3) => { const q = p.clone().project(c); return { x: (q.x + 1) * 422, y: (q.y + 1) * 195 }; };
  it('stays round while only the camera turns', () => {
    for (const x of [6, 9, 12]) { const c = looking(x); expect(ballSmear(new Vector2(), c, ball.clone(), seen(c, ball), view, 12).length()).toBeLessThan(1e-6); }
  });
  it('points back to where the ball came from, and no further than allowed', () => {
    const c = looking(10), was = ball.clone().add(new Vector3(-.4, 0, 0)), s = ballSmear(new Vector2(), c, was, seen(c, ball), view, 12);
    expect(s.x).toBeLessThan(-1); expect(Math.abs(s.y)).toBeLessThan(.5);
    expect(ballSmear(new Vector2(), c, ball.clone().add(new Vector3(-3, 0, 0)), seen(c, ball), view, 12).length()).toBeCloseTo(12, 6);
  });
  it('is not drawn out after a jump or without a last place', () => {
    const c = looking(10);
    for (const was of [new Vector3(-30, 0, -20), new Vector3(NaN, NaN, NaN), new Vector3(0, 3, 40)]) expect(ballSmear(new Vector2(), c, was, seen(c, ball), view, 12).length()).toBe(0);
  });
});
