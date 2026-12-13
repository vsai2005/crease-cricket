import { describe, expect, it } from 'vitest';
import { turfVariationData } from '../apps/web/src/render/turfMaps';

describe('turf variation map (Graphics V3 step 5)', () => {
  it('is deterministic and uses the full value range without flat areas', () => {
    const a = turfVariationData(64), b = turfVariationData(64);
    expect(Buffer.from(a).equals(Buffer.from(b))).toBe(true);
    const r = Array.from({ length: 64 * 64 }, (_, i) => a[i * 4]);
    expect(Math.max(...r) - Math.min(...r)).toBeGreaterThan(80);
    const roughness = Array.from({ length: 64 * 64 }, (_, i) => a[i * 4 + 2]);
    const mean = roughness.reduce((s, v) => s + v, 0) / roughness.length;
    expect(mean).toBeGreaterThan(100); // centred near 0.5 (no net roughness change)
    expect(mean).toBeLessThan(170);
  });

  it('is drier toward the rope than at the square', () => {
    const n = 128, d = turfVariationData(n);
    const dry = (u: number, v: number) => d[(Math.round(v * (n - 1)) * n + Math.round(u * (n - 1))) * 4 + 1];
    let centre = 0, edge = 0;
    for (let k = 0; k < 16; k++) {
      const a = (k / 16) * Math.PI * 2;
      centre += dry(0.5 + 0.05 * Math.cos(a), 0.5 + 0.05 * Math.sin(a));
      edge += dry(0.5 + 0.42 * Math.cos(a), 0.5 + 0.42 * Math.sin(a));
    }
    expect(edge).toBeGreaterThan(centre);
  });
});
