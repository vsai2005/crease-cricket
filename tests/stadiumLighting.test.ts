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

  it('smooths edges on Balanced, High and Ultra, and gives that up when webcam play is short of time', () => {
    for (const quality of ['low', 'balanced', 'high', 'ultra']) {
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
    // Graphics V2: the exponential fog that lifted every shadow toward grey is gone, so the sky fill rose to keep whites
    // white in shade (was capped at 1.18 in V3); still bounded so the sun keeps its modelling.
    expect(AMBIENT.day.environment + AMBIENT.day.hemisphere).toBeLessThanOrEqual(1.65);
  });
});

describe('sky matched to the key light (Graphics V3 step 9)', () => {
  it('finds the brightest texel above the horizon and turns it to the key azimuth', async () => {
    const { skyPeakAzimuth, skyYawToKey } = await import('../apps/web/src/stadiumLighting');
    const w = 16, h = 8, data = new Float32Array(w * h * 4).fill(0.1);
    const put = (x: number, y: number, v: number) => { const o = 4 * (y * w + x); data[o] = data[o + 1] = data[o + 2] = v; };
    put(12, 2, 5);  // sky peak
    put(3, 6, 50);  // brighter, but below the horizon (ignored)
    const peak = skyPeakAzimuth(data, w, h)!;
    expect(peak).toBeCloseTo(((12.5 / w) - 0.5) * Math.PI * 2, 6);
    const key = -2.29, yaw = skyYawToKey(peak, key);
    // three.js shows sky azimuth p at p - yaw: the peak lands on the key.
    expect(Math.cos(peak - yaw - key)).toBeCloseTo(1, 6);
    expect(Math.abs(yaw)).toBeLessThanOrEqual(Math.PI);
  });
});
