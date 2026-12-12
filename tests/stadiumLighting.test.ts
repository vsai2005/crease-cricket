import { describe, expect, it } from 'vitest';
import { shadowFrame, shadowHalfSpan, stadiumMSAA } from '../apps/web/src/stadiumLighting';

describe('stadium rendering tiers', () => {
  it('concentrates shadows on the pitch for batting, delivery and wicket views (Graphics V3: tighter, shifted box)', () => {
    for (const state of ['batting', 'delivery', 'wicket'] as const) {
      const { halfSpan, centerZ } = shadowFrame(state);
      expect(halfSpan).toBeLessThan(14); // tighter than before (sharper shadows)
      for (const z of [-10.6, 9.5, 13.6]) expect(Math.abs(z - centerZ)).toBeLessThanOrEqual(halfSpan); // release, striker, keeper up
      expect(shadowHalfSpan(state)).toBe(halfSpan);
    }
    for (const state of ['fielding', 'replay', 'inspect'] as const) {
      expect(shadowFrame(state).halfSpan).toBeLessThan(30);
      expect(shadowFrame(state).halfSpan).toBeGreaterThanOrEqual(20); // square-leg umpire and runners stay inside
    }
  });

  it('only allows MSAA outside camera use on Balanced and Ultra', () => {
    for (const quality of ['low', 'balanced', 'ultra']) {
      expect(stadiumMSAA(quality, true, true)).toBe(false);
      expect(stadiumMSAA(quality, false, false)).toBe(false);
      expect(stadiumMSAA(quality, false, true)).toBe(quality !== 'low');
    }
  });
});

describe('Graphics V3 ambient balance', () => {
  it('lets the HDRI carry the ambient light, with the hemisphere lowered to compensate', async () => {
    const { AMBIENT } = await import('../apps/web/src/stadiumLighting');
    expect(AMBIENT.day.environment).toBeGreaterThan(AMBIENT.day.hemisphere);
    expect(AMBIENT.night.environment).toBeLessThan(AMBIENT.day.environment);
    expect(AMBIENT.day.environment + AMBIENT.day.hemisphere).toBeLessThan(0.48 + 0.65 + 0.05); // no brighter overall than before
  });
});
