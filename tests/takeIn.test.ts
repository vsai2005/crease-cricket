import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { carriage, NECK_LIFT, refit, straightLegs, TAKEN_IN, takeIn } from '../apps/web/src/render/kitFit';
import { FACE_GLSL } from '../apps/web/src/render/faces';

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
    expect(reach(1.1, 1.15, 0)).toBeCloseTo(.18 * (1 - TAKEN_IN.across), 3); expect(reach(1.1, 1.15, 2)).toBeCloseTo(.14 * (1 - TAKEN_IN.through), 3);
    expect(reach(1.1, 1.15, 0)).toBeGreaterThan(.165); // a shirt hangs straight: no doll's waist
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

describe('the second fitting', () => {
  /** The same tube as shirt and skin or collar, one inside the other. */
  const dressed = (names: string[]) => names.map((name, i) => { const b = barrel(.125 - i * .02); (b.root.children[0] as THREE.SkinnedMesh).material = Object.assign(new THREE.MeshBasicMaterial(), { name }); return b; });
  const neck = (g: THREE.BufferGeometry) => { const p = g.attributes.position; let most = 0; for (let i = 0; i < p.count; i++) if (p.getY(i) > 1.44) most = Math.max(most, Math.hypot(p.getX(i), p.getZ(i) + .023)); return most; };
  it('closes neckline and collar round the neck, over a neck that keeps its size', () => {
    const [shirt, skin] = dressed(['Bowler_KitWhite', 'Bowler_Skin']), collar = barrel(.125); (collar.root.children[0] as THREE.SkinnedMesh).material = Object.assign(new THREE.MeshBasicMaterial(), { name: 'Bowler_Collar' });
    const before = neck(shirt.g), bare = neck(skin.g); for (const { root } of [shirt, skin, collar]) refit(root);
    expect(neck(shirt.g)).toBeLessThan(before * .93); expect(neck(collar.g)).toBeLessThanOrEqual(neck(shirt.g)); expect(Math.abs(neck(skin.g) - bare)).toBeLessThan(.002);
  });
  it('takes a tenth off the depth of the chest and leaves the hands, the pads and the hat alone', () => {
    const [shirt] = dressed(['Fielder_TeamKit']), [pads] = dressed(['Batter_Pads']), deep = shirt.reach(1.29, 1.35, 2), was = pads.g.attributes.position.array.slice();
    expect(refit(shirt.root)).toBeGreaterThan(0); expect(shirt.reach(1.29, 1.35, 2)).toBeCloseTo(deep * .9, 3); expect(refit(shirt.root)).toBe(0);
    expect(refit(pads.root)).toBe(0); expect(pads.g.attributes.position.array).toEqual(was);
  });
});

describe('the third fitting: trousers', () => {
  /** One leg as the figures have it: wide at the thigh, narrow at the knee, wide at the shin, and ending at the ankle. */
  const OUT: [number, number][] = [[.09, .191], [.3, .206], [.47, .201], [.62, .182], [.72, .204], [.81, .190]], IN: [number, number][] = [[.09, .055], [.3, .047], [.47, .060], [.62, .026], [.72, .003], [.81, 0]];
  const along = (list: [number, number][], y: number) => { let i = 1; while (i < list.length - 1 && list[i][0] < y) i++; const [a, b] = [list[i - 1], list[i]]; return a[1] + (b[1] - a[1]) * Math.min(1, Math.max(0, (y - a[0]) / (b[0] - a[0]))); };
  function leg(padded = false) {
    const at: number[] = [], out: number[] = [];
    for (let y = .09; y <= .812; y += .01) for (let a = 0; a < 6.28; a += .2) { const o = along(OUT, y), i = along(IN, y); at.push((o + i) / 2 + (o - i) / 2 * Math.cos(a), y, -.087 + .08 * Math.sin(a)); out.push(Math.cos(a), 0, Math.sin(a)); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(at, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(out, 3));
    const root = new THREE.Group(); root.add(new THREE.SkinnedMesh(g, new THREE.MeshBasicMaterial({ name: 'Fielder_Trousers' })));
    if (padded) root.add(new THREE.SkinnedMesh(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0], 3)), new THREE.MeshBasicMaterial({ name: 'Batter_Pads' })));
    const p = g.attributes.position, outer = (y: number) => { let most = 0; for (let i = 0; i < p.count; i++) if (Math.abs(p.getY(i) - y) < .012) most = Math.max(most, p.getX(i)); return most; };
    return { g, root, p, outer };
  }
  it('fall in one straight line from the hip to the boot', () => {
    const { root, outer } = leg(), bowed = Math.max(outer(.72), outer(.3)) - outer(.62);
    expect(bowed).toBeGreaterThan(.02);
    straightLegs(root);
    const line = [.25, .35, .45, .55, .62, .7].map(outer); expect(Math.max(...line) - Math.min(...line)).toBeLessThan(.008);
  });
  it('touch the heel and break over the laces, but never push through a pad', () => {
    for (const padded of [false, true]) {
      const { root, p, g } = leg(padded), z = Array.from({ length: p.count }, (_, i) => p.getZ(i)); straightLegs(root);
      let heel = 1, laces = -1; for (let i = 0; i < p.count; i++) { heel = Math.min(heel, p.getY(i)); laces = Math.max(laces, p.getY(i) < .12 ? p.getZ(i) : -1); }
      expect(heel).toBeGreaterThan(.02); expect(heel).toBeLessThan(.05);
      if (padded) expect(Array.from({ length: p.count }, (_, i) => p.getZ(i))).toEqual(z); else expect(laces).toBeGreaterThan(.05);
      for (let i = 0; i < p.count; i++) expect(Math.hypot(g.attributes.normal.getX(i), g.attributes.normal.getY(i), g.attributes.normal.getZ(i))).toBeCloseTo(1, 4);
      expect(straightLegs(root)).toBe(0); // once, however many players share the figure
    }
  });
});

describe('how a man carries his head', () => {
  const figure = (name: string, points: number[][]) => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(points.flat(), 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(points.flatMap(() => [0, 1, 0]), 3)); const root = new THREE.Group(); root.add(new THREE.SkinnedMesh(g, new THREE.MeshBasicMaterial({ name }))); return { root, p: g.attributes.position, n: g.attributes.normal }; };
  it('lifts the whole head on a longer neck and leaves the hands where they are', () => {
    const { root, p } = figure('Fielder_Skin', [[0, 1.44, 0], [0, 1.52, .09], [.03, 1.63, .08], [.8, 1.46, 0]]); carriage(root);
    expect(p.getY(0)).toBeCloseTo(1.44, 5); expect(p.getY(1)).toBeCloseTo(1.52 + NECK_LIFT, 5); expect(p.getY(2)).toBeCloseTo(1.63 + NECK_LIFT, 5); expect(p.getY(3)).toBeCloseTo(1.46, 5);
    // The bare shoulder under a shirt goes down with the shirt: it came through beside the collar.
    const bare = figure('Batter_Skin', [[.13, 1.485, -.03]]), shirt = figure('Batter_KitWhite', [[.13, 1.487, -.03]]); carriage(bare.root); carriage(shirt.root); expect(bare.p.getY(0)).toBeLessThan(shirt.p.getY(0));
    expect(carriage(root)).toBe(0); expect(FACE_GLSL).toContain(`p.y -= ${NECK_LIFT.toFixed(4)}`); // the face is painted by its place on the head
  });
  it('lets the shoulders slope away from the neck', () => {
    const { root, p, n } = figure('Fielder_TeamKit', [[.05, 1.49, 0], [.11, 1.49, 0], [.18, 1.49, 0], [-.11, 1.49, 0], [.18, 1.2, 0]]); carriage(root);
    expect(p.getY(0)).toBeCloseTo(1.49, 5); expect(p.getY(1)).toBeLessThan(1.485); expect(p.getY(2)).toBeLessThan(1.472); expect(p.getY(4)).toBeCloseTo(1.2, 5);
    expect(n.getX(1)).toBeGreaterThan(.1); expect(n.getX(3)).toBeCloseTo(-n.getX(1), 5);
  });
});
