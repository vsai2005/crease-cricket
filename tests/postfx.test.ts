import { describe, expect, it } from 'vitest';
import { gradeLut, postTierFor } from '../apps/web/src/render/postfx';

describe('Graphics V3 post chain tiers', () => {
  it('runs no composer on low or during camera play, SMAA+bloom+LUT on balanced, plus AO on ultra', () => {
    expect(postTierFor('low', false)).toBe('off');
    expect(postTierFor('ultra', true)).toBe('off');
    expect(postTierFor('balanced', false)).toBe('balanced');
    expect(postTierFor('ultra', false)).toBe('ultra');
  });
  it('keeps the grade light: black and white stay put, mid-grey moves by under 3 %', () => {
    const lut = gradeLut();
    const data = lut.image.data as ArrayLike<number>;
    const n = 32, scale = data instanceof Uint8Array ? 255 : 1;
    const at = (r: number, g: number, b: number) => 4 * (r + g * n + b * n * n);
    expect(data[at(0, 0, 0)] / scale).toBeLessThan(0.01);
    expect(data[at(31, 31, 31) + 1] / scale).toBeGreaterThan(0.97);
    const mid = at(16, 16, 16), grey = 16 / 31;
    for (let c = 0; c < 3; c++) expect(Math.abs(data[mid + c] / scale - grey)).toBeLessThan(0.03);
  });
});
