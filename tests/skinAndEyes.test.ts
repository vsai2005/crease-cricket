import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { eyeFinish, skinFinish } from '../apps/web/src/render/characterMaterials';
import { rimOf } from '../apps/web/src/render/hairFuzz';

type Shader = { uniforms: Record<string, { value: unknown }>; vertexShader: string; fragmentShader: string };
const compile = (material: THREE.Material) => {
  const { vertexShader, fragmentShader } = THREE.ShaderLib.physical, shader: Shader = { uniforms: {}, vertexShader, fragmentShader };
  material.onBeforeCompile(shader as never, null as never);
  return shader;
};
/** BLEED_GLSL in numbers. */
const bleed = (turned: number, far: number) => { const soft = Math.min(1, Math.max(0, (turned + far) / (1 + far))); return soft * (1 - far + far * soft); };

describe('skin', () => {
  it('finds every place in three.js that it changes', () => {
    const skin = new THREE.MeshPhysicalMaterial(); skinFinish(skin, .4);
    const { fragmentShader } = compile(skin);
    for (const part of ['faceTone(diffuseColor.rgb', '#define RE_Direct RE_Direct_Skin', 'normal = poreNormal(', '- .10 * faceOil', 'vec3 skinSmooth;']) expect(fragmentShader).toContain(part);
    // Its light has to be known before it is used, and after three's own.
    expect(fragmentShader.indexOf('#define RE_Direct RE_Direct_Skin')).toBeGreaterThan(fragmentShader.indexOf('#include <lights_physical_pars_fragment>'));
    expect(fragmentShader.indexOf('#define RE_Direct RE_Direct_Skin')).toBeLessThan(fragmentShader.indexOf('#include <lights_fragment_begin>'));
  });
  it('fades through red where it turns away from the light, and is as bright as before in full light', () => {
    const [r, g, b] = [.46, .17, .09];
    expect(bleed(1, r)).toBeCloseTo(1); expect(bleed(1, b)).toBeCloseTo(1);
    expect(bleed(0, r)).toBeGreaterThan(1.5 * bleed(0, g)); expect(bleed(0, g)).toBeGreaterThan(bleed(0, b));
    expect(bleed(-.5, r)).toBe(0); // the far side stays dark
  });
});

it('eyes are painted by angle, on the place where the picture of them was', () => {
  const eye = new THREE.MeshPhysicalMaterial(); eyeFinish(eye);
  const { fragmentShader, vertexShader } = compile(eye);
  expect(vertexShader).toContain('eyeOut = normal;');
  expect(fragmentShader).toContain('diffuseColor.rgb = eyeLook(eyePos, eyeOut);');
  expect(fragmentShader).toContain('roughnessFactor = mix(.30, .16, eyeIris)');
  expect(fragmentShader).not.toContain('EYE_UP');
});

describe('the hairline', () => {
  it('knows the rim of a patch, and which way leads off it', () => {
    // Three by three corners, flat, a metre apart; the middle one is given twice, as at a seam of the picture.
    const at: number[] = []; for (let z = 0; z < 3; z++) for (let x = 0; x < 3; x++) at.push(x, 0, z); at.push(1, 0, 1);
    const index: number[] = []; for (let z = 0; z < 2; z++) for (let x = 0; x < 2; x++) { const a = z * 3 + x, c = (i: number) => (i === 4 && z ? 9 : i); index.push(c(a), c(a + 1), c(a + 3), c(a + 1), c(a + 4), c(a + 3)); }
    const rim = rimOf(at, index), way = (i: number) => [...rim.slice(i * 3, i * 3 + 3)].map(v => +v.toFixed(2) + 0);
    expect(way(4)).toEqual([0, 0, 0]); expect(way(9)).toEqual([0, 0, 0]);
    expect(way(1)).toEqual([0, 0, -1]); expect(way(5)).toEqual([1, 0, 0]);
    expect(Math.hypot(...way(8))).toBeCloseTo(1, 1); expect(way(8)[0]).toBeGreaterThan(.5);
  });
});
