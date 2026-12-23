import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { AISLES, glassFront, paintedPanels, paintedSteps, STAND_GLSL, TIERS } from '../apps/web/src/render/standDetail';
import { signGeometry, tunnelAt, TUNNELS } from '../apps/web/src/render/standSigns';

type Shader = { uniforms: Record<string, { value: unknown }>; vertexShader: string; fragmentShader: string };
const compile = (material: THREE.Material) => {
  const { vertexShader, fragmentShader } = THREE.ShaderLib.standard, shader: Shader = { uniforms: {}, vertexShader, fragmentShader };
  material.onBeforeCompile(shader as never, null as never);
  return shader;
};
const bytes = readFileSync('public/assets/stadium_seats.bin'), seats = new Float32Array(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
/** standTurn of STAND_GLSL in numbers: degrees from the middle of the nearest aisle. */
const fromAisle = (x: number, z: number) => { const v = z * .945, turn = Math.atan2(v / (1.01 - .0019 * (Math.hypot(x, v) - 76)), x) / (2 * Math.PI); const f = ((turn * AISLES + .5) % 1 + 1) % 1; return Math.abs(f - .5) * 360 / AISLES; };

describe('paint on the stands', () => {
  it('lies in the aisles, where nobody sits', () => {
    expect(STAND_GLSL).toContain('(1.01 - .0019 * (length(vec2(at.x, z)) - 76.))'); expect(STAND_GLSL).toContain('d.y /= 1.01 - .0019 * (r - 76.)');
    expect(STAND_GLSL.split('d = vec2(d.x * d.x - d.y * d.y, 2. * d.x * d.y)')).toHaveLength(1 + Math.log2(AISLES));
    let in_ = 0; const all = seats.length / 4;
    for (let i = 0; i < all; i++) if (fromAisle(seats[i * 4], seats[i * 4 + 2]) < .45) in_++;
    expect(in_ / all).toBeLessThan(.002); // without the aisles it would be a share of 8 in a hundred
  });
  it('follows the steps of every tier, up to the last row of seats and not up the wall behind it', () => {
    const heights = [...new Set(Array.from({ length: seats.length / 4 }, (_, i) => +seats[i * 4 + 1].toFixed(2)))];
    TIERS.forEach(({ from, base, rise, to }, i) => {
      const rows = heights.filter(h => h > from && h < (TIERS[i + 1]?.from ?? 99)); expect(rows.length).toBeGreaterThan(6);
      expect(Math.max(...rows)).toBeLessThan(to + .45); expect(Math.max(...rows)).toBeGreaterThan(to - .1);
      const steps = (to - base) / rise; expect(Math.min(steps % 1, 1 - steps % 1)).toBeLessThan(.2);
    });
  });
  it('keeps what a material already does', () => {
    for (const [put, call] of [[paintedSteps, 'standSteps(vStand'], [paintedPanels, 'standPanels(vStand'], [glassFront, 'standGlass(vStand)']] as const) {
      const material = new THREE.MeshStandardMaterial();
      material.onBeforeCompile = shader => { shader.fragmentShader += '// mine'; }; material.customProgramCacheKey = () => 'mine';
      put(material);
      const { vertexShader, fragmentShader } = compile(material);
      expect(fragmentShader).toContain('// mine'); expect(fragmentShader).toContain(call); expect(vertexShader).toContain('vStand = (modelMatrix');
      expect(material.customProgramCacheKey()).toMatch(/^mine-/);
    }
  });
});

describe('the ways out', () => {
  it('have a passage and a sign each, facing the field and readable from there', () => {
    const g = signGeometry(), p = g.attributes.position, uv = g.attributes.uv, at = (i: number) => new THREE.Vector3().fromBufferAttribute(p, i);
    expect(p.count).toBe(TUNNELS * 2 * 4);
    for (let q = 0; q < p.count; q += 4) {
      const [a, b, c] = [0, 1, 2].map(k => at(g.index!.getX(q / 4 * 6 + k))), facing = b.clone().sub(a).cross(c.clone().sub(a)).normalize(), { inward } = tunnelAt(Math.floor(q / 8));
      expect(facing.x * inward[0] + facing.z * inward[1]).toBeGreaterThan(.99);
      // To somebody in the middle of the ground, the picture runs from left to right.
      const right = at(q + 1).sub(at(q)), look = at(q).setY(0).normalize(); expect(uv.getX(q + 1)).toBeGreaterThan(uv.getX(q));
      expect(look.cross(new THREE.Vector3(0, 1, 0)).dot(right)).toBeGreaterThan(0);
    }
  });
  it('open at the top of an aisle', () => { for (let i = 0; i < TUNNELS; i++) { const { x, z } = tunnelAt(i); expect(fromAisle(x, z)).toBeLessThan(.5); } });
});
