import { describe, expect, it } from 'vitest';
import { gradeLut, postTierFor, WebGLPostChain } from '../apps/web/src/render/postfx';

describe('Graphics V3 post chain tiers', () => {
  it('runs no composer on low or during camera play, SMAA+bloom+LUT on balanced, plus AO on ultra', () => {
    expect(postTierFor('low', false)).toBe('off');
    expect(postTierFor('ultra', true)).toBe('off');
    expect(postTierFor('balanced', false)).toBe('balanced');
    expect(postTierFor('ultra', false)).toBe('ultra');
  });
  it('gives the plain renderer its clearing back when the effects go off', () => {
    // The composer sets autoClear to false. Webcam play then drew against the last picture's depths: no turf, no stands.
    const renderer = { autoClear: true } as unknown as ConstructorParameters<typeof WebGLPostChain>[0], calls: string[] = [];
    const chain = new WebGLPostChain(renderer, {} as never, () => calls.push('off'), () => calls.push('on'));
    chain.setTier('balanced'); renderer.autoClear = false;
    chain.setTier('off');
    expect(renderer.autoClear).toBe(true);
    expect(calls).toEqual(['off', 'on']);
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
