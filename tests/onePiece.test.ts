import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { badge, Coats } from '../apps/web/src/render/onePiece';
import { KitPaint, marksCell, TEAM_COLOURS } from '../apps/web/src/render/teamKit';

const cloth = (name: string, map: THREE.Texture) => Object.assign(new THREE.MeshStandardMaterial({ map }), { name });

describe('players drawn with one material', () => {
  it('shares it between players who wear the same textures, and only between them', () => {
    const coats = new Coats(false), a = new THREE.Texture(), b = new THREE.Texture(), marks = new THREE.Texture();
    const one = coats.get([cloth('X_Trousers', a), cloth('X_KitWhite', a)], marks, 70, true);
    expect(coats.get([cloth('Y_KitWhite', a), cloth('Y_Trousers', a)], marks, 70, true)).toBe(one);
    expect(coats.get([cloth('Y_KitWhite', b)], marks, 70, true)).not.toBe(one);
    expect(coats.get([cloth('X_KitWhite', a)], marks, 70, false)).not.toBe(one);
  });

  it('writes the shirt behind the last bone, and sends it only when it changes', () => {
    const skeleton = new THREE.Skeleton(Array.from({ length: 70 }, () => new THREE.Bone())), paint = new KitPaint(new THREE.Texture(), 3);
    const read = () => Array.from((skeleton.boneMatrices as Float32Array).slice(70 * 16, 70 * 16 + 4));
    paint.wear('away', true); paint.number(7);
    badge(skeleton, paint);
    const [x, y] = marksCell('away', 7), version = skeleton.boneTexture!.version;
    expect(read()).toEqual([Math.fround(x), Math.fround(y), 1, 3]);
    badge(skeleton, paint);
    expect(skeleton.boneTexture!.version).toBe(version);
    paint.mirror(true); badge(skeleton, paint);
    expect(read()[2]).toBe(-1);
    expect(skeleton.boneTexture!.version).toBe(version + 1);
    paint.wear('home', false); badge(skeleton, paint);
    expect(read()[3]).toBe(1); // whites
    paint.wear('home', true); badge(skeleton, paint);
    expect(read()[3]).toBe(2);
    skeleton.update(); // the bones never write over it
    expect(read()[3]).toBe(2);
    badge(skeleton, undefined);
    expect(read()).toEqual([0, 0, 1, 0]); // an umpire
  });
});

it('a side wears one cloth: shirt, trousers and pads of a side belong together, and the two sides are told apart at a glance', () => {
  const hsl = (c: string) => new THREE.Color(c).getHSL({ h: 0, s: 0, l: 0 }), { home, away } = TEAM_COLOURS;
  for (const c of [home, away]) { expect(hsl(c.legs).l).toBeLessThan(hsl(c.main).l + .02); expect(hsl(c.pads).l).toBeLessThan(.3); expect(hsl(c.main).l).toBeLessThan(.4); } // deep, not candy
  expect(Math.abs(hsl(home.main).h - hsl(home.legs).h)).toBeLessThan(.04);
  const apart = Math.abs(hsl(home.main).h - hsl(away.main).h); expect(Math.min(apart, 1 - apart)).toBeGreaterThan(.25);
});
