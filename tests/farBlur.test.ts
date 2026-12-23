import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { FAR_LAYER, FarBlur, isFar, MELT } from '../apps/web/src/render/farBlur';

const named = (name: string, material = '') => { const m = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshLambertMaterial({ name: material })); m.name = name; return m; };
const renderer = {} as THREE.WebGLRenderer; // nothing is drawn here

describe('the blurred background of close-ups', () => {
  it('stands, crowd, boards and sky are far; turf, pitch and people are not', () => {
    for (const [name, material] of [['stadium_batch', 'Stadium_Concrete'], ['stadium_batch', 'Stadium_AdBoardLED'], ['PhoneShell', ''], ['CrowdPeople', ''], ['LateSky', ''], ['Ribbon', ''], ['BigScreen', '']]) expect(isFar(named(name, material))).toBe(true);
    for (const [name, material] of [['stadium_batch', 'Stadium_Grass'], ['stadium_batch', 'Stadium_Pitch'], ['stadium_batch', 'PhoneTurf'], ['CharacterMerged', ''], ['Bat', ''], ['', '']]) expect(isFar(named(name, material))).toBe(false);
  });
  it('is there at once after a cut, and comes and goes softly otherwise', () => {
    const blur = new FarBlur(renderer, new THREE.Scene());
    blur.aim(8, true, 1 / 60); expect(blur.strength).toBe(1);
    blur.aim(0, false, 1 / 60); expect(blur.strength).toBeGreaterThan(.9); expect(blur.strength).toBeLessThan(1);
    for (let i = 0; i < 30; i++) blur.aim(0, false, 1 / 60);
    expect(blur.strength).toBe(0);
    blur.aim(8, false, 1 / 60); expect(blur.strength).toBeGreaterThan(0); expect(blur.strength).toBeLessThan(.1);
  });
  it('sends a distant man away with all he wears, but not the mesh that only casts his shadow, and brings him back', () => {
    const blur = new FarBlur(renderer, new THREE.Scene()), man = new THREE.Group(), shirt = named('shirt'), proxy = named('ShadowProxy');
    proxy.layers.set(2); man.add(shirt); shirt.add(proxy);
    blur.aim(8, true, 1 / 60);
    expect(blur.far(8 + MELT[1] + 1)).toBe(true); expect(blur.far(8 + MELT[0])).toBe(false);
    blur.send(man, true);
    expect(shirt.layers.mask).toBe(1 << FAR_LAYER); expect(proxy.layers.mask).toBe(1 << 2);
    blur.gather();
    expect(shirt.layers.mask).toBe(1); expect(proxy.layers.mask).toBe(1 << 2);
  });
  it('the ground melts away after everything else has been worked out, in both kinds of material', () => {
    for (const lib of [THREE.ShaderLib.standard, THREE.ShaderLib.lambert]) {
      const blur = new FarBlur(renderer, new THREE.Scene()), m = blur.melt(new THREE.MeshLambertMaterial()), shader = { uniforms: {} as Record<string, unknown>, vertexShader: lib.vertexShader, fragmentShader: lib.fragmentShader };
      m.onBeforeCompile(shader as never, renderer);
      expect(/varying vec3 vViewPosition|lights_lambert_pars_fragment/.test(lib.fragmentShader)).toBe(true);
      expect(shader.fragmentShader.indexOf('texture2D(farPicture')).toBeGreaterThan(shader.fragmentShader.indexOf('#include <colorspace_fragment>'));
      expect(Object.keys(shader.uniforms)).toEqual(expect.arrayContaining(['farPicture', 'farTexel', 'farMelt']));
      expect(m.customProgramCacheKey()).toContain('melt');
    }
  });
});
