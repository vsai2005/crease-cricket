import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { dressBall, dressBat } from '../apps/web/src/render/hqEquipment';
import { BALL_RADIUS, BAT_GEOMETRY } from '../packages/cricket';

it('fits the dressed grip and willow inside the original equipment envelope', async () => {
  const bytes = readFileSync('public/assets/equipment.glb');
  const gltf = await new GLTFLoader().parseAsync(Uint8Array.from(bytes).buffer, '');
  const bat = gltf.scene.getObjectByName('Bat')!;
  const maps = dressBat(bat);
  const size = new THREE.Box3().setFromObject(bat, true).getSize(new THREE.Vector3());
  expect(size.x).toBeCloseTo(2 * BAT_GEOMETRY.halfWidth, 6);
  expect(size.y).toBeCloseTo(.965, 6);
  expect(size.z).toBeLessThanOrEqual(.067);
  let triangles = 0;
  bat.traverse(o => {
    if (o instanceof THREE.Mesh) triangles += o.geometry.index.count / 3;
  });
  expect(triangles).toBeGreaterThanOrEqual(2000);
  expect(triangles).toBeLessThanOrEqual(6000);
  expect(maps.map(t => t.image.width)).toEqual([1024, 1024, 1024]);
  maps.forEach(t => t.dispose());
});

it('keeps the seam raised but within the match-ball diameter', () => {
  const ball = new THREE.Mesh(new THREE.SphereGeometry(BALL_RADIUS), new THREE.MeshStandardMaterial());
  const maps = dressBall(ball);
  const size = new THREE.Box3().setFromObject(ball, true).getSize(new THREE.Vector3());
  expect(size.y).toBeCloseTo(2 * BALL_RADIUS, 6);
  expect(size.x).toBeGreaterThan(size.y);
  expect(size.x).toBeLessThanOrEqual(.0729);
  const roughness = maps[2].image.data!;
  expect(roughness[1]).toBeGreaterThan(roughness[4 * 512 * 480 + 1]);
  maps.forEach(t => t.dispose());
});
