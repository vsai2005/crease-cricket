import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { BALL_RADIUS, BAT_GEOMETRY } from '../packages/cricket';

async function equipment() {
  const bytes = readFileSync('public/assets/equipment.glb');
  expect(bytes.byteLength).toBeLessThanOrEqual(2_000_000);
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  loader.register(() => ({
    name: 'KHR_texture_basisu',
    loadTexture: () => Promise.resolve(new THREE.Texture()),
  }));
  return loader.parseAsync(Uint8Array.from(bytes).buffer, '');
}

it('ships the full willow atlas and six separate rows of raised stitches', async () => {
  const gltf = await equipment();
  const bytes = readFileSync('public/assets/equipment.glb');
  const start = 28 + bytes.readUInt32LE(12);
  const doc = gltf.parser.json;
  for (const suffix of ['c', 'n', 'r']) {
    const image = doc.images.find((i: { name: string }) => i.name === 'Equipment_BatWillow_' + suffix);
    expect(image.mimeType).toBe('image/ktx2');
    const offset = start + (doc.bufferViews[image.bufferView].byteOffset ?? 0);
    expect(bytes.readUInt32LE(offset + 20)).toBe(1024);
    expect(bytes.readUInt32LE(offset + 24)).toBe(1024);
  }
  const rows = new Set<number>();
  gltf.scene.getObjectByName('Ball')!.traverse(o => {
    if (!(o instanceof THREE.Mesh) || o.material.name !== 'Equipment_BallSeam') return;
    const p = o.geometry.getAttribute('position');
    for (let i = 0; i < p.count; i++) {
      if (Math.hypot(p.getX(i), p.getY(i), p.getZ(i)) > BALL_RADIUS + .0004)
        rows.add(Math.round(p.getY(i) * 10000));
    }
  });
  expect(rows.size).toBe(6);
});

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
