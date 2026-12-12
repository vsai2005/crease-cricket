import { describe, expect, it } from 'vitest';
import { FOOTMARKS, footmarkDepthAt } from '../packages/cricket/footmarks';
import { BOWLER_CREASE_Z, STRIKER_CREASE_Z } from '../packages/cricket/config';
import { PITCH_HALF_WIDTH } from '../packages/cricket/surfaces';

describe('pitch footmarks (shared by the pitch shader and the ball physics)', () => {
  it('lies in the follow-through zones in front of each popping crease, on the pitch', () => {
    expect(FOOTMARKS.length).toBe(24);
    for (const m of FOOTMARKS) {
      const crease = m.z < 0 ? BOWLER_CREASE_Z : STRIKER_CREASE_Z;
      const ahead = (m.z - crease) * -Math.sign(crease);
      expect(ahead).toBeGreaterThanOrEqual(0.3);
      expect(ahead).toBeLessThanOrEqual(2.2);
      expect(Math.abs(m.x) + m.r).toBeLessThanOrEqual(PITCH_HALF_WIDTH);
      expect(Math.abs(m.x)).toBeGreaterThanOrEqual(0.25); // never on the stump line
      expect(m.depth).toBeGreaterThan(0);
      expect(m.depth).toBeLessThanOrEqual(1);
    }
  });

  it('is fixed (no match RNG) and reports depth only inside a patch', () => {
    const m = FOOTMARKS[0];
    expect(footmarkDepthAt(m.x, m.z)).toBeCloseTo(m.depth, 5);
    expect(footmarkDepthAt(0, 0)).toBe(0);
    expect(footmarkDepthAt(0, 10.06)).toBe(0);
    expect(Object.isFrozen(FOOTMARKS)).toBe(true);
  });
});
