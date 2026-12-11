import { describe, expect, it } from 'vitest';
import { shadowHalfSpan, stadiumMSAA } from '../apps/web/src/stadiumLighting';

describe('stadium rendering tiers', () => {
  it('concentrates shadows on the pitch for batting, delivery and wicket views', () => {
    expect(shadowHalfSpan('batting')).toBe(14);
    expect(shadowHalfSpan('delivery')).toBe(14);
    expect(shadowHalfSpan('wicket')).toBe(14);
    expect(shadowHalfSpan('fielding')).toBe(30);
    expect(shadowHalfSpan('replay')).toBe(30);
    expect(shadowHalfSpan('inspect')).toBe(30);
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
