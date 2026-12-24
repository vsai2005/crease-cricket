import { MathUtils, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { armStyle } from '../apps/web/src/render/armStyle';
import { noReach, reachFor, type DrawnStroke } from '../apps/web/src/render/meetBall';
import { riseWith } from '../apps/web/src/poses';
import { characterRig } from './characterRigFixture';

const SHOTS = ['straight', 'cover', 'pull', 'sweep', 'defend', 'loft', 'cut', 'backdefend'];

describe('the arms of a stroke', () => {
  it.each(SHOTS)('%s begins in the one stance, never rolls the bat while the ball is met, and moves without a jerk', shot => {
    const first = armStyle(shot, 0), start = first.top.clone(); expect(first.roll).toBeCloseTo(0, 9);
    expect(start.angleTo(armStyle('straight', 0).top)).toBeLessThan(.05);
    for (let p = 0; p <= .47; p += .01) expect(Math.abs(armStyle(shot, p).roll)).toBeLessThan(1e-9);
    let was = { roll: 0, top: start, bottom: armStyle(shot, 0).bottom.clone(), slant: [...armStyle(shot, 0).slant] };
    for (let p = 1 / 120; p <= 1; p += 1 / 120) {
      const s = armStyle(shot, p), now = { roll: s.roll, top: s.top.clone(), bottom: s.bottom.clone(), slant: [...s.slant] };
      expect(now.top.length()).toBeCloseTo(1, 6); expect(now.bottom.length()).toBeCloseTo(1, 6);
      expect(MathUtils.radToDeg(Math.abs(now.roll - was.roll))).toBeLessThan(12);
      for (const k of [0, 1]) { expect(Math.abs(now.slant[k])).toBeLessThanOrEqual(24); expect(Math.abs(now.slant[k] - was.slant[k])).toBeLessThan(4); }
      was = now;
    }
  });
  it('knows the stance by any name', () => { expect(armStyle('Stance', 0).roll).toBe(0); expect(armStyle('Stance', 0).top.length()).toBeCloseTo(1, 6); });
});

describe('a ball that bounces higher than the stroke was recorded for', () => {
  const stroke = (clip: string, y: number) => ({ input: 3.8, impact: 4, quality: 'perfect', clip, meet: { x: .4, y, z: 8.4, vx: 0, vy: 0, vz: 25, reach: true, advance: 0 } }) as unknown as DrawnStroke;
  it('brings the body up first in a drive, and leaves it where it is in a pull', () => {
    const at = (clip: string, y: number) => { const r = reachFor(stroke(clip, y), 1, { x: 0, y: 0, z: 9.25 }, 4, noReach()); return { rise: r.rise, arms: r.arms.y }; };
    expect(at('straight', .3).rise).toBeCloseTo(0, 6);
    const high = at('straight', .6); expect(high.rise).toBeGreaterThan(.15); expect(high.arms).toBeLessThan(high.rise);
    expect(at('straight', .1).rise).toBeLessThan(0); expect(at('pull', 1.4).rise).toBeLessThan(.05);
  });
  it('raises head and shoulders with the feet where they are', () => {
    const rig = characterRig('batter'), at = (b: string) => rig.b(b).getWorldPosition(new Vector3());
    rig.reset(); rig.translatePelvis(new Vector3(0, -.2, 0)); // knees bent, leaning forward
    rig.b('spine_01').rotateOnWorldAxis(new Vector3(1, 0, 0), .5); rig.root.updateMatrixWorld(true);
    for (const side of ['l', 'r'] as const) rig.ik(side, 'leg', at(`foot_${side}`).add(new Vector3(0, .2, 0)), new Vector3(0, 0, 1));
    rig.root.updateMatrixWorld(true); const feet = [at('foot_l'), at('foot_r')], head = at('Head').y, shoulder = at('upperarm_l').y;
    riseWith(rig, .12); rig.root.updateMatrixWorld(true);
    expect(at('upperarm_l').y - shoulder).toBeGreaterThan(.08); expect(at('upperarm_l').y - shoulder).toBeLessThan(.17); expect(at('Head').y).toBeGreaterThan(head + .08);
    expect(at('foot_l').distanceTo(feet[0])).toBeLessThan(.01); expect(at('foot_r').distanceTo(feet[1])).toBeLessThan(.01);
  });
});
