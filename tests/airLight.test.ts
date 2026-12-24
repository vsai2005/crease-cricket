import * as THREE from 'three';
import { expect, it } from 'vitest';
import { AirEffect, airInFog, raysOf } from '../apps/web/src/render/airLight';
import { AIR } from '../apps/web/src/stadiumLighting';

const camera = () => { const c = new THREE.PerspectiveCamera(47, 844 / 390, .1, 400); c.position.set(1.8, 4.3, 19.8); c.lookAt(0, 1, -3); c.updateMatrixWorld(); return c; };

it('finds every place again from where it is on the screen and how deep in the picture', () => {
  const eye = camera(), rays = raysOf(eye, new THREE.Matrix3());
  for (const [x, y, z] of [[0, 0, 0], [30, 12, -70], [-8, 3, -20], [2, .1, 12]]) {
    const at = new THREE.Vector3(x, y, z), screen = at.clone().project(eye), deep = -at.clone().applyMatrix4(eye.matrixWorldInverse).z;
    const found = new THREE.Vector3(screen.x, screen.y, 1).applyMatrix3(rays).multiplyScalar(deep).add(eye.position);
    expect(found.distanceTo(at)).toBeLessThan(1e-4);
  }
});

const air = (day: boolean, eye: THREE.PerspectiveCamera) => new AirEffect({ roof: day ? { map: new THREE.Texture(), soft: new THREE.Texture(), slope: new THREE.Vector2(.9, .45), dispose() {} } : undefined, toSun: new THREE.Vector3(30, 33, 15), sunlight: new THREE.Color(), sky: new THREE.Color(), thickness: .001, lamps: [new THREE.Vector3(66, 50, 76)], lamplight: new THREE.Color() }, eye);

it('is lit by the sun by day and by the lamps at night', () => {
  const day = air(true, camera()), night = air(false, camera());
  expect([day.uniforms.get('airDay')!.value, night.uniforms.get('airDay')!.value]).toEqual([1, 0]);
  expect(day.uniforms.get('airSun')!.value.length()).toBeCloseTo(1);
});

it('looks where the camera looks, as the pass over the picture runs it and with nobody else telling it', () => {
  const eye = camera(), effect = air(true, eye), rays = () => new THREE.Vector3(0, 0, 1).applyMatrix3(effect.uniforms.get('airRays')!.value).normalize();
  const sun = new THREE.Vector3(30, 33, 15).normalize();
  for (const [at, to] of [[new THREE.Vector3(0, 3, 0), new THREE.Vector3(30, 3, 15)], [new THREE.Vector3(5, 8, -30), new THREE.Vector3(-30, 8, -45)]]) {
    eye.position.copy(at); eye.lookAt(to); eye.updateMatrixWorld();
    effect.update(); // all that the library calls for every picture
    expect(effect.uniforms.get('airEye')!.value.toArray()).toEqual(at.toArray());
    expect(rays().distanceTo(eye.getWorldDirection(new THREE.Vector3()))).toBeLessThan(1e-6);
    // Towards the sun in the first view, away from it in the second.
    expect(Math.sign(rays().dot(sun))).toBe(to.x > 0 ? 1 : -1);
  }
});

it('never hides the game: across the whole ground the air takes less than a sixth of the light', () => {
  for (const { thickness } of Object.values(AIR)) expect(1 - Math.exp(-thickness * 150)).toBeLessThan(1 / 6);
});

it('stands in for the fog on Performance, day, evening and night, and leaves the pictures of the other settings alone', () => {
  const before = { ...THREE.ShaderChunk };
  try {
    for (const time of ['day', 'dusk', 'night'] as const) {
      airInFog(time); const night = time !== 'day';
      const { fog_fragment: paint, fog_vertex: place, fog_pars_vertex, fog_pars_fragment } = THREE.ShaderChunk;
      expect(paint).toContain('if (fogNear < 1000.)'); expect(paint).not.toMatch(/NaN|undefined|Infinity/);
      expect(paint.includes('1.09 -')).toBe(!night); // brighter towards the sun, by day only
      expect(place).toContain('vFogWay = mvPosition.xyz * mat3(viewMatrix)');
      for (const part of [fog_pars_vertex, fog_pars_fragment]) expect(part).toContain('varying vec3 vFogWay');
    }
    // A row times the view matrix is the way back into the world.
    const eye = camera(), at = new THREE.Vector3(3, 1, -7), seen = at.clone().applyMatrix4(eye.matrixWorldInverse), m = eye.matrixWorldInverse.elements;
    const back = new THREE.Vector3(m[0] * seen.x + m[1] * seen.y + m[2] * seen.z, m[4] * seen.x + m[5] * seen.y + m[6] * seen.z, m[8] * seen.x + m[9] * seen.y + m[10] * seen.z);
    expect(back.distanceTo(at.sub(eye.position))).toBeLessThan(1e-6);
  } finally { Object.assign(THREE.ShaderChunk, before); }
});
