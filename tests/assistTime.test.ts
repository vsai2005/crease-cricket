import { describe, expect, it } from 'vitest';
import { autoOffset, RING, ringSize, ringView, slowMoScale, SLOW } from '../apps/web/src/assistTime';

const at = (dt: number, phase = 'bowling') => ({ phase, time: 3 + dt, contactTime: 3, releaseTime: 1.5 });
describe('slow motion near the bat (Beginner)', () => {
  it('full speed far away, half speed as the ball arrives, back to full after', () => {
    expect(slowMoScale(at(-1))).toBe(1);
    expect(slowMoScale(at(-0.2))).toBeCloseTo(SLOW.factor, 5);
    expect(slowMoScale(at(0))).toBeCloseTo(SLOW.factor, 5);
    expect(slowMoScale(at(0.45))).toBe(1);
    expect(slowMoScale(at(-0.2, 'flight'))).toBe(1); // after the hit: normal time
  });
  it('changes smoothly (no jump bigger than 5% per 1/60 s)', () => {
    let prev = slowMoScale(at(-1));
    for (let t = -1; t <= 0.5; t += 1 / 60) { const v = slowMoScale(at(t)); expect(Math.abs(v - prev)).toBeLessThan(0.05); prev = v; }
  });
});
describe('swing-now ring', () => {
  it('appears a second before, closes on the ball at the arrival, fades just after', () => {
    expect(ringView(at(-1.2))).toBeNull();
    expect(ringView(at(-0.5))!.scale).toBeCloseTo(2.5, 5);
    const now = ringView(at(0))!;
    expect(now.scale).toBe(1); expect(now.now).toBe(true);
    expect(ringView(at(0.2))).toBeNull();
    expect(ringView(at(-0.5, 'flight'))).toBeNull();
  });
});
describe('auto timing fix', () => {
  it('moves halfway toward three consistently late swings, capped at 60 ms a step', () => {
    expect(autoOffset([0.1, 0.12, 0.08], 0)).toEqual({ offset: 50, used: true });
    expect(autoOffset([0.3, 0.3, 0.3], 100)).toEqual({ offset: 160, used: true });
    expect(autoOffset([-0.1, -0.1, -0.2], 0)).toEqual({ offset: -50, used: true });
  });
  it('leaves mixed or small errors alone', () => {
    expect(autoOffset([0.1, -0.1, 0.1], 40).used).toBe(false);
    expect(autoOffset([0.03, 0.04, 0.05], 40).used).toBe(false);
    expect(autoOffset([0.2, 0.2], 40).used).toBe(false);
  });

  it('closes at the press for the buttons, from full size whatever the pace of the ball', () => {
    for (const flight of [.5, .9]) {
      const s = { phase: 'bowling', releaseTime: 3, contactTime: 3 + flight + .1, due: 3 + flight, perfect: .045 };
      expect(ringView({ ...s, time: 3 })!.scale).toBeCloseTo(RING.buttonScale, 5);
      expect(ringView({ ...s, time: 3 + flight - .05 })).toMatchObject({ now: false });
      const at = ringView({ ...s, time: 3 + flight })!; expect(at.scale).toBeCloseTo(1, 5); expect(at.now).toBe(true);
      expect(ringView({ ...s, time: 3 + flight + .04 })!.now).toBe(true); // late, and still perfect
      expect(ringView({ ...s, time: 3 + flight + .2 })).toBeNull();
    }
  });

  it('stays close to the ball for the buttons, and wide for a player who stands back from the camera', () => {
    for (const r of [1, 3, 6]) {
      const near = ringSize(r, true), wide = ringSize(r, false);
      expect(near).toBeGreaterThan(r * 2); // clear of the ball it closes on
      expect(near * RING.buttonScale).toBeLessThan(wide * RING.maxScale * .5);
    }
    expect(ringSize(2, true) * RING.buttonScale).toBeLessThanOrEqual(32); // a phone, as the ball is let go
  });
});
