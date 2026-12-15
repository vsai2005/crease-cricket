import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { BALL_RADIUS, BAT_GEOMETRY } from '../packages/cricket';

async function equipment() {
  const bytes = readFileSync('public/assets/equipment.glb');
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  loader.register(() => ({
    name: 'KHR_texture_basisu',
    loadTexture: () => Promise.resolve(new THREE.Texture()),
  }));
  return loader.parseAsync(Uint8Array.from(bytes).buffer, '');
}

it('fits the offline grip and willow inside the equipment envelope', async () => {
  const gltf = await equipment();
  const bat = gltf.scene.getObjectByName('Bat')!;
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
  const willow = await gltf.parser.getDependency('material',
    gltf.parser.json.materials.findIndex((m: THREE.Material) => m.name === 'Equipment_BatWillow'));
  for (const map of [willow.map, willow.normalMap, willow.roughnessMap]) expect(map).toBeTruthy();
});

it('keeps the exported seam raised but within the match-ball diameter', async () => {
  const gltf = await equipment();
  const ball = gltf.scene.getObjectByName('Ball')!;
  const size = new THREE.Box3().setFromObject(ball, true).getSize(new THREE.Vector3());
  expect(size.y).toBeCloseTo(2 * BALL_RADIUS, 6);
  expect(size.x).toBeGreaterThan(size.y);
  expect(size.x).toBeLessThanOrEqual(.0729);
  const leather = await gltf.parser.getDependency('material',
    gltf.parser.json.materials.findIndex((m: THREE.Material) => m.name === 'Equipment_BallLeather'));
  expect(leather.normalMap).toBeTruthy();
  expect(leather.roughnessMap).toBeTruthy();
});
