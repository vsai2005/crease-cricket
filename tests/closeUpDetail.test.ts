import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { HAIR_LENGTH, HairFuzz, tuftGeometry } from '../apps/web/src/render/hairFuzz';
import { HIDE_GLSL, shadeHollows } from '../apps/web/src/render/padding';

/** A strip bent to a V along z: its middle is a hollow seen from above, its ends are not. The two halves do not share vertices. */
function fold(up: 1 | -1) {
  const g = new THREE.BufferGeometry(), p: number[] = [], n: number[] = [], index: number[] = [], s = Math.SQRT1_2;
  for (const [x0, x1, nx] of [[-1, 0, 1], [0, 1, -1]] as const) {
    const at = p.length / 3; for (const z of [0, 1]) for (const x of [x0, x1]) { p.push(x * .02, up * Math.abs(x) * .02, z * .02); n.push(nx * s * up, s, 0); }
    index.push(at, at + 2, at + 1, at + 1, at + 2, at + 3);
  }
  g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(n, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(new Array(p.length).fill(1), 3)); g.setIndex(index);
  return g;
}

describe('gloves and pads', () => {
  it('are darker in their hollows and nowhere else', () => {
    const valley = fold(1), ridge = fold(-1), all = [{ start: 0, count: 12 }];
    shadeHollows(valley, all, .6); shadeHollows(ridge, all, .6);
    const shade = (g: THREE.BufferGeometry, middle: boolean) => Array.from({ length: g.attributes.position.count }, (_, i) => i).filter(i => (Math.abs(g.attributes.position.getX(i)) < 1e-6) === middle).map(i => g.attributes.color.getX(i));
    for (const c of shade(valley, true)) expect(c).toBeLessThan(.75);
    for (const c of [...shade(valley, false), ...shade(ridge, true)]) expect(c).toBeGreaterThan(.99);
  });
  it('leave the rest of the player alone', () => {
    const g = fold(1); shadeHollows(g, [], .6);
    expect(Array.from(g.attributes.color.array).every(c => c === 1)).toBe(true);
  });
  it('ask nothing of the shader they are put into', () => { expect(HIDE_GLSL).not.toContain('vViewPosition'); });
});

describe('short hair', () => {
  const body = () => {
    const g = new THREE.SphereGeometry(.09, 12, 8), n = g.attributes.position.count, all = g.index!.count;
    g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(new Array(n * 4).fill(0), 4)); g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(Array.from({ length: n * 4 }, (_, i) => i % 4 ? 0 : 1), 4));
    g.clearGroups(); g.addGroup(0, all - 60, 0); g.addGroup(all - 60, 60, 1);
    const bone = new THREE.Bone(), mesh = new THREE.SkinnedMesh(g, [new THREE.MeshStandardMaterial(), new THREE.MeshStandardMaterial({ name: 'Bowler_Hair' })]);
    mesh.add(bone); mesh.bind(new THREE.Skeleton([bone])); return mesh;
  };
  it('grows on the hair alone, in layers of one draw', () => {
    const mesh = body(), g = tuftGeometry(mesh.geometry, mesh.geometry.groups[1]);
    expect(g.index!.count).toBe(60); expect(g.attributes.position.count).toBeLessThan(mesh.geometry.attributes.position.count);
    const layers = Array.from(g.attributes.layer.array); expect(g.instanceCount).toBe(layers.length);
    expect([layers[0] > 0, layers.at(-1), [...layers].sort((a, b) => a - b).join() === layers.join()]).toEqual([true, 1, true]);
    expect(HAIR_LENGTH).toBeLessThan(.012);
  });
  it('moves with the head and takes its colour from whoever bowls', () => {
    const mesh = body(), hair = new HairFuzz(mesh, 1);
    expect([hair.mesh.skeleton === mesh.skeleton, hair.mesh.parent === mesh, hair.mesh.visible]).toEqual([true, true, false]);
    (mesh.material as THREE.MeshStandardMaterial[])[1].color.set('#ff0000');
    expect((hair.mesh.material as THREE.MeshStandardMaterial).color.getHexString()).toBe('ff0000');
    hair.show(true); expect(hair.mesh.visible).toBe(true);
  });
});
