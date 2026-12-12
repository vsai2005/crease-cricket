import { describe, expect, it } from 'vitest';
import { CrowdReaction, crowdInstanceAttributes, vatFromBuffers } from '../apps/web/src/render/crowdVat';

describe('crowd VAT (Graphics V3 step 7)', () => {
  it('accepts a VAT only when its size matches the metadata', () => {
    const meta = { vertices: 10, idleFrames: 4, cheerFrames: 2, fps: 12 };
    expect(vatFromBuffers(meta, new ArrayBuffer(10 * 6 * 8))?.texture.image.width).toBe(10);
    expect(vatFromBuffers(meta, new ArrayBuffer(10 * 6 * 8 - 8))).toBeNull();
    expect(vatFromBuffers({ ...meta, cheerFrames: 0 }, new ArrayBuffer(10 * 4 * 8))).toBeNull();
  });

  it('swells fast on a boundary and dies away over a few seconds', () => {
    const r = new CrowdReaction();
    r.trigger(1);
    let t = 0; while (r.level < 0.9 && t < 2) { r.update(1 / 60); t += 1 / 60; }
    expect(t).toBeLessThan(0.6);
    for (let i = 0; i < 60 * 3; i++) r.update(1 / 60);
    expect(r.level).toBeLessThan(0.75);
    for (let i = 0; i < 60 * 12; i++) r.update(1 / 60);
    expect(r.level).toBeLessThan(0.02);
  });

  it('gives every spectator its own phase, excitability, skin tone and trousers (seeded)', () => {
    const a = crowdInstanceAttributes(500), b = crowdInstanceAttributes(500);
    expect(Array.from(a.anim.array)).toEqual(Array.from(b.anim.array));
    const phases = new Set(Array.from({ length: 500 }, (_, i) => Math.round(a.anim.getX(i))));
    expect(phases.size).toBeGreaterThan(20);
    const tones = Array.from({ length: 500 }, (_, i) => a.look.getX(i));
    expect(Math.max(...tones) - Math.min(...tones)).toBeGreaterThan(0.4);
  });
});

describe('VAT channel detection', () => {
  it('finds the index UV set whichever slot the exporter used', async () => {
    const THREE = await import('three');
    const { vatIndexChannel } = await import('../apps/web/src/render/crowdVat');
    const g = new THREE.BufferGeometry();
    g.setAttribute('uv', new THREE.Float32BufferAttribute([0.13, 0.9, 0.71, 0.2, 0.4, 0.4], 2)); // texture UVs
    g.setAttribute('uv1', new THREE.Float32BufferAttribute([0.5 / 4, 0.5, 2.5 / 4, 0.5, 3.5 / 4, 0.5], 2));
    expect(vatIndexChannel(g, 4)).toBe('uv1');
    g.deleteAttribute('uv1');
    expect(vatIndexChannel(g, 4)).toBeNull();
  });
});
