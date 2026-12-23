import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { cloudySky } from '../apps/web/src/render/lateSky';
import { fbm } from '../apps/web/src/render/turfMaps';

describe('the sky', () => {
  it('puts its clouds where three.js reads the photograph', () => {
    const plain = THREE.ShaderLib.backgroundCube.fragmentShader, sky = cloudySky(plain);
    expect(sky).toContain('uniform sampler2D cloudNoise;');
    expect(sky).toContain('backgroundRotation * way');
    expect(sky).not.toContain('backgroundRotation * vWorldDirection );\n\n\t#endif'); // the plain look-up is gone
  });
  it('its noise joins up at the edges', () => {
    for (const v of [.1, .37, .8]) {
      expect(fbm(0, v, 5, 71)).toBeCloseTo(fbm(1, v, 5, 71), 6);
      expect(fbm(v, 0, 5, 83)).toBeCloseTo(fbm(v, 1, 5, 83), 6);
    }
  });
});
