import { describe, expect, it } from 'vitest';
import { toRadar } from '../apps/web/src/FieldRadar';
import { BOUNDARY } from '../packages/cricket/config';

describe('round field map', () => {
  it('puts the rope on the rim, right to the right and the bowler up', () => {
    expect(toRadar(BOUNDARY.rx, 0).x).toBeCloseTo(1);
    expect(toRadar(0, BOUNDARY.rz).y).toBeCloseTo(1);
    expect(toRadar(0, -BOUNDARY.rz).y).toBeCloseTo(-1);
    expect(toRadar(0, 0)).toEqual({ x: 0, y: 0 });
  });
  it('keeps the direction and the order of distances, and gives the middle more room', () => {
    const near = toRadar(9, 12), far = toRadar(27, 36);
    expect(Math.atan2(near.y, near.x)).toBeCloseTo(Math.atan2(far.y, far.x));
    expect(Math.hypot(near.x, near.y)).toBeLessThan(Math.hypot(far.x, far.y));
    expect(Math.hypot(near.x, near.y)).toBeGreaterThan(Math.hypot(9 / BOUNDARY.rx, 12 / BOUNDARY.rz));
  });
});
