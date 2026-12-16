import * as THREE from 'three';

// Stable by fielding slot, independent of the seeded delivery simulation.
// Only the skin tint and head proportions vary. Keep shared LOD geometry,
// shadow buffers, texture maps, uniform team colours and animation clips.
const squad = [
  [1.08, 1.04, .96, 1.04, .98], [.58, .52, .49, .96, 1.04],
  [1.35, 1.46, 1.52, 1.01, 1.02], [.83, .76, .68, 1.05, .96],
  [.47, .41, .38, 1.02, 1.01], [1.18, 1.11, 1.03, .96, .99],
  [.94, .93, .9, .98, 1.05], [1.45, 1.63, 1.76, 1.03, 1.02],
  [.74, .69, .64, .97, .96],
];

export function personaliseFielder(root: THREE.Object3D, slot: number) {
  const [r,g,b,width,height] = squad[slot];
  root.getObjectByName('Head')?.scale.multiply(new THREE.Vector3(width,height,1));
  root.traverse(o => {
    if (!(o instanceof THREE.SkinnedMesh) || !Array.isArray(o.material)) return;
    o.material = o.material.map(m => {
      if (!(m instanceof THREE.MeshStandardMaterial) || m.name !== 'Fielder_Skin') return m;
      const skin = m.clone();
      skin.color.multiply(new THREE.Color(r,g,b));
      return skin;
    });
  });
}
