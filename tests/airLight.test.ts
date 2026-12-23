import * as THREE from 'three';
import { expect, it } from 'vitest';
import { AirEffect, raysOf } from '../apps/web/src/render/airLight';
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

it('follows the camera, and is lit by the sun by day and by the lamps at night', () => {
  const air = (day: boolean) => new AirEffect({ roof: day ? { map: new THREE.Texture(), soft: new THREE.Texture(), slope: new THREE.Vector2(.9, .45), dispose() {} } : undefined, toSun: new THREE.Vector3(30, 33, 15), sunlight: new THREE.Color(), sky: new THREE.Color(), thickness: .001, lamps: [new THREE.Vector3(66, 50, 76)], lamplight: new THREE.Color() });
  const day = air(true), night = air(false), eye = camera();
  expect([day.uniforms.get('airDay')!.value, night.uniforms.get('airDay')!.value]).toEqual([1, 0]);
  expect(day.uniforms.get('airSun')!.value.length()).toBeCloseTo(1);
  day.mainCamera = eye; day.update();
  expect(day.uniforms.get('airEye')!.value.toArray()).toEqual([1.8, 4.3, 19.8]);
});

it('never hides the game: across the whole ground the air takes less than a sixth of the light', () => {
  for (const { thickness } of Object.values(AIR)) expect(1 - Math.exp(-thickness * 150)).toBeLessThan(1 / 6);
});
