import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { fabricRoof, litRooms, membraneGlow, slattedScreen } from '../apps/web/src/render/standDetail';
import { againUnderRoof, ROOF_SPAN, THROUGH_ROOF, underRoof, type RoofShade } from '../apps/web/src/render/roofShade';
import { ribbonFaces, RIBBON_HIGH, RIBBON_ROWS } from '../apps/web/src/render/ribbon';

type Shader = { uniforms: Record<string, { value: unknown }>; vertexShader: string; fragmentShader: string };
const compile = (material: THREE.Material, from: 'standard' | 'lambert' = 'standard') => {
  const { vertexShader, fragmentShader } = THREE.ShaderLib[from], shader: Shader = { uniforms: {}, vertexShader, fragmentShader };
  material.onBeforeCompile(shader as never, null as never);
  return shader;
};

describe('details of the stands', () => {
  it('every place they are put into still exists in three.js', () => {
    const roof = new THREE.MeshStandardMaterial(), screen = new THREE.MeshStandardMaterial(), wall = new THREE.MeshLambertMaterial();
    fabricRoof(roof, true); slattedScreen(screen); litRooms(wall, true);
    const drawn = [compile(roof), compile(screen), compile(wall, 'lambert')];
    for (const s of drawn) { expect(s.vertexShader).toContain('vStand = (modelMatrix'); expect(s.fragmentShader).toContain('varying vec3 vStand;'); }
    expect(drawn[0].fragmentShader).toContain('outgoingLight = membrane(vStand, roofGlow)');
    expect(drawn[1].fragmentShader).toContain('diffuseColor.rgb = screenBoard(vStand.xy');
    expect(drawn[2].fragmentShader).toContain('outgoingLight = rooms(vStand');
  });
  it('the roof is lit by lamps at night only', () => {
    const night = new THREE.MeshStandardMaterial(), day = new THREE.MeshStandardMaterial();
    fabricRoof(night, true); fabricRoof(day, false);
    expect(night.defines).toHaveProperty('NIGHT_ROOF');
    expect(day.defines).not.toHaveProperty('NIGHT_ROOF');
    const glow = membraneGlow(true); // the ground's red, not a pink
    expect(glow.r).toBeGreaterThan(8 * Math.max(glow.g, glow.b));
  });
});

describe('the shadow of the roof', () => {
  const roof: RoofShade = { map: new THREE.Texture(), soft: new THREE.Texture(), slope: new THREE.Vector2(.9, .45), dispose() {} };
  it('takes the sun, and not the sky, off what stands in it', () => {
    const { vertexShader, fragmentShader, uniforms } = compile(underRoof(new THREE.MeshLambertMaterial(), roof), 'lambert');
    expect(vertexShader).toContain('vRoof = roofPlace(');
    expect(vertexShader).toContain((1 / ROOF_SPAN).toFixed(6));
    expect(fragmentShader).toContain('reflectedLight.directDiffuse *= roofShare');
    expect(fragmentShader).not.toContain('indirectDiffuse *= roofShare');
    expect(uniforms.roofShade.value).toBe(roof.map);
    expect(THROUGH_ROOF).toBeGreaterThan(0);
  });
  it('is put on once, keeps the shader that was there, and does nothing at night', () => {
    const material = new THREE.MeshLambertMaterial();
    material.onBeforeCompile = shader => { shader.fragmentShader += '// mine'; };
    material.customProgramCacheKey = () => 'mine';
    underRoof(underRoof(material, roof), roof);
    const count = (text: string) => compile(material, 'lambert').fragmentShader.split(text).length - 1;
    expect(count('// mine')).toBe(1);
    expect(count('float roofLit')).toBe(1);
    expect(material.customProgramCacheKey()).toBe('mine-roof');
    const night = new THREE.MeshLambertMaterial(), before = night.onBeforeCompile;
    expect(underRoof(night, undefined).onBeforeCompile).toBe(before);
    material.onBeforeCompile = () => {}; // a new shader, as the turf gets when the setting changes
    againUnderRoof(material, roof);
    expect(count('float roofLit')).toBe(1);
  });
});

describe('the ribbon round the tiers', () => {
  /** A closed band of `n` flat panels, two triangles each, that looks inwards or outwards. */
  const band = (n: number, r: number, inwards: boolean) => {
    const position: number[] = [], index: number[] = [];
    for (let i = 0; i < n; i++) {
      const v = position.length / 3;
      for (const k of [i, i + 1]) for (const y of [9.5, 10.1]) position.push(r * Math.cos(k / n * 2 * Math.PI + .1), y, r * Math.sin(k / n * 2 * Math.PI + .1));
      index.push(...inwards ? [v, v + 2, v + 1, v + 1, v + 2, v + 3] : [v, v + 1, v + 2, v + 1, v + 3, v + 2]);
    }
    return { position, index };
  };
  it('covers every panel that looks into the ground once, also where the angle starts again', () => {
    const { position, index } = band(40, 80, true), faces = ribbonFaces(position, index);
    expect(faces).toHaveLength(40);
    for (const { a, b, low, high } of faces) {
      expect(b.turn - a.turn).toBeCloseTo(2 * Math.PI / 40, 5); // so its lettering runs left to right, one panel into the next
      expect([low, high]).toEqual([9.5, 10.1]);
    }
  });
  it('leaves out the backs, and the clock on the pavilion roof', () => {
    const back = band(40, 80, false), far = band(40, 96, true);
    expect(ribbonFaces(back.position, back.index)).toHaveLength(0);
    expect(ribbonFaces(far.position, far.index)).toHaveLength(0);
  });
  it('has a picture for every big moment', () => {
    expect([...RIBBON_ROWS]).toEqual(['', 'FOUR', 'SIX', 'OUT']);
    expect(RIBBON_HIGH).toBeLessThan(1.3); // it must not cover the front row
  });
});
