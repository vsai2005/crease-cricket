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
