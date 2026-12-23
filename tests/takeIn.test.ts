import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { takeIn } from '../apps/web/src/render/kitFit';

/** An upright tube, 18 cm in radius, open at both ends, with its sides facing straight out. */
function barrel(radius = .18) {
  const at: number[] = [], out: number[] = [];
  for (let y = .7; y < 1.5; y += .02) for (let a = 0; a < 6.28; a += .2) { at.push(radius * Math.sin(a), y, -.024 + .14 * Math.cos(a)); const n = new THREE.Vector3(Math.sin(a) / radius, 0, Math.cos(a) / .14).normalize(); out.push(n.x, n.y, n.z); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(at, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(out, 3));
  const root = new THREE.Group(); root.add(new THREE.SkinnedMesh(g, new THREE.MeshBasicMaterial()));
  const reach = (y0: number, y1: number, axis: 0 | 2) => { let most = 0; for (let i = 0; i < g.attributes.position.count; i++) { const y = g.attributes.position.getY(i); if (y >= y0 && y <= y1) most = Math.max(most, Math.abs(g.attributes.position.getComponent(i, axis) - (axis ? -.024 : 0))); } return most; };
  return { g, root, reach };
}

describe('the waist of the kit', () => {
  it('is narrower than the hips and the chest, which keep their size', () => {
    const { root, reach } = barrel();
    expect(takeIn(root)).toBeGreaterThan(0);
    expect(reach(1.1, 1.15, 0)).toBeCloseTo(.18 * .87, 3); expect(reach(1.1, 1.15, 2)).toBeCloseTo(.14 * .81, 3);
    expect(reach(.7, .89, 0)).toBeCloseTo(.18, 3); expect(reach(1.39, 1.5, 0)).toBeCloseTo(.18, 3);
  });

  it('is taken in once, however many players share the figure', () => {
    const { root, reach } = barrel();
    takeIn(root); const once = reach(1.1, 1.15, 0);
    expect(takeIn(root)).toBe(0); expect(reach(1.1, 1.15, 0)).toBe(once);
  });

  it('leaves the arms alone', () => {
    const { g, root } = barrel(.5), before = g.attributes.position.array.slice();
    takeIn(root);
    for (let i = 0; i < g.attributes.position.count; i++) if (Math.abs(before[i * 3]) > .3) expect(g.attributes.position.getX(i)).toBe(before[i * 3]);
  });

  it('turns the surface with the new shape: down towards the waist, up away from it', () => {
    const { g, root } = barrel();
    takeIn(root);
    const { position: p, normal: n } = g.attributes;
    for (let i = 0; i < p.count; i++) {
      expect(Math.hypot(n.getX(i), n.getY(i), n.getZ(i))).toBeCloseTo(1, 4);
      if (p.getY(i) > .95 && p.getY(i) < 1.03) expect(n.getY(i)).toBeGreaterThan(0); // the top of the hips
      if (p.getY(i) > 1.22 && p.getY(i) < 1.32) expect(n.getY(i)).toBeLessThan(0); // under the ribs
    }
  });
});
