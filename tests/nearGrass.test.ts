import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { BLADE, FINEST, flatMap, NearGrass, sightFor, tufts } from '../apps/web/src/render/nearGrass';

const camera = (y: number, look: [number, number, number], fov: number) => {
  const c = new THREE.PerspectiveCamera(fov, 844 / 390, .1, 400); c.position.set(0, y, 0); c.lookAt(...look); c.updateMatrixWorld(true); return c;
};
const field = () => {
  const g = new THREE.PlaneGeometry(150, 170).rotateX(-Math.PI / 2), m = new THREE.MeshStandardMaterial({ name: 'Stadium_Grass' });
  m.onBeforeCompile = s => { s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 turfWorld;').replace('#include <begin_vertex>', '#include <begin_vertex>\nturfWorld = (modelMatrix * vec4(transformed, 1.)).xyz;'); };
  m.customProgramCacheKey = () => 'turf';
  return new THREE.Mesh(g, m);
};

describe('standing grass', () => {
  const LOW = () => camera(1.4, [0, .8, -8], 24), look = (c: THREE.PerspectiveCamera, room = 9000, height = 780) => {
    const out = new Int16Array(room * 4), n = tufts(c, height, out);
    return Array.from({ length: n }, (_, i) => { const step = FINEST * 2 ** out[i * 4 + 2]; return { x: (out[i * 4] + .5) * step, z: (out[i * 4 + 1] + .5) * step, step, tall: out[i * 4 + 3] }; });
  };

  it('stands where the camera can see single blades, and nowhere else', () => {
    const c = LOW(), all = look(c), far = sightFor(24, 780);
    expect(all.length).toBeGreaterThan(3000);
    for (const t of all) {
      expect(Math.hypot(t.x, 1.4, t.z)).toBeLessThan(far);
      const p = new THREE.Vector3(t.x, 0, t.z).project(c); expect(Math.abs(p.x)).toBeLessThan(1.05); expect(p.z).toBeLessThan(1);
    }
    expect(BLADE * 780 / (2 * far * Math.tan(THREE.MathUtils.degToRad(12)))).toBeGreaterThan(2.5); // pixels, at the far end
    expect(look(camera(40, [0, 0, -60], 50))).toHaveLength(0); // from the roof
    expect(look(camera(1.5, [0, 30, -20], 30))).toHaveLength(0); // a ball in the sky
  });

  it('is closer together near the camera, never on the pitch, and always fits', () => {
    for (const room of [3000, 9000, 22000]) {
      const c = LOW(), all = look(c, room); expect(all.length).toBeGreaterThan(room * .4); expect(all.length).toBeLessThanOrEqual(room);
      const at = (a: number, b: number) => { const s = all.filter(t => -t.z >= a && -t.z < b).map(t => t.step); return s.reduce((x, y) => x + y, 0) / s.length; };
      expect(at(3, 5)).toBeLessThan(at(9, 13));
      expect(all.some(t => Math.abs(t.x) < 1.6 && Math.abs(t.z) < 11.6)).toBe(false);
      expect(Math.max(...all.map(t => -t.z))).toBeGreaterThan(sightFor(24, 780) * .8); // it thins out, it is not cut off
    }
  });

  it('gives up thinning out when there is hardly any room', () => { expect(look(LOW(), 60)).toHaveLength(60); });

  it('keeps its tufts in place when the camera moves', () => {
    const key = (t: { x: number; z: number; step: number }) => `${t.step}/${t.x.toFixed(3)}/${t.z.toFixed(3)}`;
    const before = look(LOW()), moved = LOW(); moved.position.x += .05; moved.updateMatrixWorld(true);
    const now = new Map(look(moved).map(t => [key(t), t.tall])); let kept = 0, jump = 0;
    for (const t of before) { const h = now.get(key(t)); if (h === undefined) { if (t.tall > 250 && Math.abs(new THREE.Vector3(t.x, 0, t.z).project(moved).x) < .95) jump++; continue; } kept++; if (Math.abs(h - t.tall) > 250) jump++; }
    expect(kept / before.length).toBeGreaterThan(.9); expect(jump / before.length).toBeLessThan(.02);
  });

  it('reads the picture of the turf at the same place as the turf', () => {
    const { geometry: g } = field(), m = flatMap(g), { position: p, uv } = g.attributes;
    for (let i = 0; i < p.count; i++) { expect(p.getX(i) * m.x + m.y).toBeCloseTo(uv.getX(i), 5); expect(p.getZ(i) * m.z + m.w).toBeCloseTo(uv.getY(i), 5); }
  });

  it('wears the turf\'s own shader, and follows it when that is changed', () => {
    const turf = field(), grass = new NearGrass(turf, 900), c = camera(1.4, [0, .8, -8], 24);
    grass.aim(c, 780, true);
    const worn = grass.mesh.material, shader = { uniforms: {} as Record<string, unknown>, vertexShader: THREE.ShaderLib.physical.vertexShader, fragmentShader: THREE.ShaderLib.physical.fragmentShader };
    worn.onBeforeCompile(shader as never, null as never);
    expect(worn.customProgramCacheKey()).toBe('blades-turf');
    expect(shader.vertexShader.indexOf('transformed = grassPoint;')).toBeGreaterThan(0);
    expect(shader.vertexShader.lastIndexOf('turfWorld = grassGround;')).toBeGreaterThan(shader.vertexShader.indexOf('turfWorld = (modelMatrix')); // the turf behind the blade, not the blade
    expect(shader.fragmentShader).toContain('vBlade.x');
    grass.aim(c, 780, true); expect(grass.mesh.material).toBe(worn);
    turf.material.needsUpdate = true; grass.aim(c, 780, true); expect(grass.mesh.material).not.toBe(worn);
  });

  it('goes away when it is not wanted, and leaves no mark in the depth picture', () => {
    const grass = new NearGrass(field(), 900), c = camera(1.4, [0, .8, -8], 24);
    grass.aim(c, 780, true); expect(grass.mesh.visible).toBe(true);
    const worn = grass.mesh.material; expect(worn.depthWrite).toBe(false); expect(worn.depthTest).toBe(true); // boots hide it, ambient occlusion does not see it
    grass.aim(c, 780, false); expect(grass.mesh.visible).toBe(false);
  });
});
