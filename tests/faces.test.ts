import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { FACE_GLSL, NAILS } from '../apps/web/src/render/faces';
import { badge, Coats, partOf } from '../apps/web/src/render/onePiece';
import { skinFinish } from '../apps/web/src/render/characterMaterials';
import { underRoof } from '../apps/web/src/render/roofShade';

const compile = (m: THREE.Material, lib: 'lambert' | 'physical') => {
  const shader = { uniforms: {} as Record<string, { value: unknown }>, vertexShader: THREE.ShaderLib[lib].vertexShader, fragmentShader: THREE.ShaderLib[lib].fragmentShader };
  m.onBeforeCompile(shader as never, null as never);
  return shader;
};
const named = (name: string) => Object.assign(new THREE.MeshStandardMaterial(), { name });

describe('faces and hands', () => {
  it('has a nail for each finger, at the end of the hand', () => {
    expect(NAILS).toHaveLength(5);
    for (const [x, , lean] of NAILS) { expect(x).toBeGreaterThan(.75); expect(x).toBeLessThan(.95); expect(Math.abs(lean)).toBeLessThan(1.5); }
    expect(FACE_GLSL).not.toContain('NaN'); expect(FACE_GLSL).not.toContain('undefined');
  });

  it('is the same skin in both ways of drawing a player, and only close up on a phone', () => {
    const skin = new THREE.MeshPhysicalMaterial(); skinFinish(skin, .5);
    expect(compile(skin, 'physical').fragmentShader).toContain('vec3 faceTone(');
    const coats = new Coats(false), kit = [named('X_KitWhite'), named('X_Skin')];
    expect(compile(coats.get(kit, undefined, 70, true), 'lambert').fragmentShader).toContain('dye = faceTone(');
    expect(compile(coats.get(kit, undefined, 70, false), 'lambert').fragmentShader).not.toContain('faceTone(');
  });

  it('draws caps as cloth, pads as leather and only the shell of a helmet as lacquer', () => {
    expect(partOf('Fielder_Cap')).toBe('felt'); expect(partOf('Umpire_Hat')).toBe('felt');
    expect(partOf('Batter_Pads')).toBe('hide'); expect(partOf('Fielder_Gloves')).toBe('hide');
    expect(partOf('Batter_Helmet')).toBe('shell'); expect(partOf('Batter_HelmetGrille')).toBe('plain');
  });

  it('sends each player his own stubble', () => {
    const skeleton = new THREE.Skeleton(Array.from({ length: 70 }, () => new THREE.Bone()));
    badge(skeleton, undefined, .5);
    const version = skeleton.boneTexture!.version;
    expect(Array.from(skeleton.boneMatrices as Float32Array).slice(70 * 16)).toContain(.5);
    badge(skeleton, undefined, .5); expect(skeleton.boneTexture!.version).toBe(version);
    badge(skeleton, undefined, .25); expect(skeleton.boneTexture!.version).toBe(version + 1);
  });

  it('keeps the light of the camera on players in the shade of the roof, but not on the ground', () => {
    const roof = { map: new THREE.Texture(), soft: new THREE.Texture(), slope: new THREE.Vector2(), dispose() {} };
    const person = compile(underRoof(new THREE.MeshPhysicalMaterial(), roof, 1.9), 'physical').fragmentShader, ground = compile(underRoof(new THREE.MeshPhysicalMaterial(), roof), 'physical').fragmentShader;
    expect(person).toContain('directionalLights[1]'); expect(ground).not.toContain('directionalLights[1]');
    const keys = [1.9, 0].map(p => underRoof(new THREE.MeshPhysicalMaterial(), roof, p).customProgramCacheKey());
    expect(keys[0]).not.toBe(keys[1]);
  });
});
