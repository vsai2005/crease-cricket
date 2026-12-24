import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { addShadowProxy } from './characterMaterials';

/**
 * glTF splits a character into one SkinnedMesh per primitive; Three updates the skeleton once per
 * SkinnedMesh per pass. Merge them into one mesh with material groups so each character costs one
 * skeleton update (measured: 57 skinned meshes cost ~11 ms of a 17 ms frame on Intel UHD).
 */
export function mergeSkinned(root: THREE.Object3D) {
  const meshes: THREE.SkinnedMesh[] = [];
  root.traverse(o => { if (o instanceof THREE.SkinnedMesh) meshes.push(o); });
  if (meshes.length < 2) return;
  const first = meshes[0];
  const common = Object.keys(first.geometry.attributes).filter(k => meshes.every(m => m.geometry.attributes[k]));
  // Untextured accessories (the umpire's hat and band) lack UVs. Preserve
  // them on the body, eyes and clothing when merging the material groups.
  const uv = meshes.find(m => m.geometry.attributes.uv)?.geometry.attributes.uv;
  if (uv && !common.includes('uv')) common.push('uv');
  // The full-detail batter's gear and skin carry vertex colours (paint and contact shade); its textured cloth has none.
  const tint = meshes.find(m => m.geometry.attributes.color)?.geometry.attributes.color;
  if (tint && !common.includes('color')) common.push('color');
  const geoms = meshes.map(m => {
    const g = m.geometry.clone();
    if (tint) {
      const own = g.attributes.color as THREE.BufferAttribute | undefined, white = new Uint8Array(g.attributes.position.count * 4).fill(255);
      if (own) for (let i = 0; i < own.count; i++) { white[i * 4] = 255 * own.getX(i); white[i * 4 + 1] = 255 * own.getY(i); white[i * 4 + 2] = 255 * own.getZ(i); }
      g.setAttribute('color', new THREE.BufferAttribute(white, 4, true));
    }
    if (uv && !g.attributes.uv) {
      const zeros = new Float32Array(g.attributes.position.count * 2);
      g.setAttribute('uv', uv instanceof THREE.InterleavedBufferAttribute
        ? new THREE.InterleavedBufferAttribute(new THREE.InterleavedBuffer(zeros, 2), 2, 0)
        : new THREE.BufferAttribute(zeros, 2));
    }
    for (const k of Object.keys(g.attributes)) if (!common.includes(k)) g.deleteAttribute(k);
    return g;
  });
  const merged = mergeGeometries(geoms, true);
  if (!merged) return;
  // Neighbouring parts in one material (two pads, a face and its hands) are one draw.
  const materials: THREE.Material[] = [], parts = merged.groups;
  merged.clearGroups();
  for (const [i, { start, count }] of parts.entries()) {
    const material = meshes[i].material as THREE.Material, last = merged.groups.at(-1);
    if (last && materials.at(-1) === material) last.count += count;
    else { merged.addGroup(start, count, materials.length); materials.push(material); }
  }
  const mesh = new THREE.SkinnedMesh(merged, materials);
  mesh.name = 'CharacterMerged';
  first.parent!.add(mesh);
  mesh.bind(first.skeleton, first.bindMatrix);
  mesh.position.copy(first.position); mesh.quaternion.copy(first.quaternion); mesh.scale.copy(first.scale);
  meshes.forEach(m => m.removeFromParent());
  geoms.forEach(g => g.dispose());
  addShadowProxy(mesh); // Graphics V3 step 6: one shadow draw per character, not one per material group
}
