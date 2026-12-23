import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { shapeKit } from '../apps/web/src/render/kitFit';

/** An upright tube as one part of a figure. */
const tube = (name: string, radius: number, from: number, to: number) => {
  const at: number[] = [], out: number[] = [];
  for (let k = 0; k <= 12; k++) for (let a = 0; a < 6.28; a += .3) { at.push(radius * Math.sin(a), from + (to - from) * k / 12, .005 + radius * Math.cos(a)); out.push(Math.sin(a), 0, Math.cos(a)); }
  const g = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(at, 3)).setAttribute('normal', new THREE.Float32BufferAttribute(out, 3));
  return new THREE.SkinnedMesh(g, Object.assign(new THREE.MeshStandardMaterial(), { name }));
};
const figure = (...parts: THREE.SkinnedMesh[]) => { const g = new THREE.Group(); g.add(...parts); return g; };
const widest = (m: THREE.SkinnedMesh, y0: number, y1: number) => { const p = m.geometry.attributes.position; let w = 0; for (let i = 0; i < p.count; i++) if (p.getY(i) >= y0 && p.getY(i) <= y1) w = Math.max(w, Math.hypot(p.getX(i), p.getZ(i) - .005)); return w; };
const top = (m: THREE.SkinnedMesh) => { const p = m.geometry.attributes.position; let y = 0; for (let i = 0; i < p.count; i++) y = Math.max(y, p.getY(i)); return y; };

describe('caps and collars', () => {
  it('closes the crown over the head and leaves the peak and the band as they were', () => {
    const cap = tube('Fielder_Cap', .078, 1.616, 1.738), root = figure(cap);
    shapeKit(root);
    expect(widest(cap, 1.61, 1.645)).toBeCloseTo(.078, 4);
    expect(widest(cap, 1.73, 1.74)).toBeLessThan(.06);
    expect(widest(cap, 1.68, 1.70)).toBeGreaterThan(widest(cap, 1.71, 1.73));
  });

  it('keeps the hair and the scalp inside it', () => {
    const cap = tube('Fielder_Cap', .078, 1.616, 1.738), hair = tube('Fielder_Hair', .074, 1.56, 1.70), skin = tube('Fielder_Skin', .072, 1.5, 1.70), root = figure(cap, hair, skin);
    expect(shapeKit(root).under).toBeGreaterThan(0);
    for (let y = 1.665; y < 1.70; y += .01) for (const inside of [hair, skin]) expect(widest(inside, y - .008, y + .008)).toBeLessThan(widest(cap, y - .008, y + .012));
    expect(widest(skin, 1.5, 1.64)).toBeCloseTo(.072, 4); // the face
  });

  it('does not touch a bare head, and does nothing twice', () => {
    const hair = tube('Bowler_Hair', .08, 1.56, 1.74), collar = tube('Bowler_Collar', .09, 1.4, 1.6), root = figure(hair, collar), before = hair.geometry.attributes.position.array.slice();
    shapeKit(root);
    expect(hair.geometry.attributes.position.array).toEqual(before);
    const folded = top(collar); expect(folded).toBeLessThan(1.59); expect(folded).toBeGreaterThan(1.55);
    expect(shapeKit(root)).toEqual({ collar: 0, cap: 0, under: 0 }); expect(top(collar)).toBe(folded);
  });
});
