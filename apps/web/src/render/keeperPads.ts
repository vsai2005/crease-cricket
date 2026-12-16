import * as THREE from 'three';

// The keeper export packs canes and knee rolls with mitts, and buckles with
// boot details. Filter by bone as well as material. Use the same curve on all
// coincident pieces, including vertices previously pinned to the shin.
export function flexKeeperPads(root: THREE.Object3D) {
  root.traverse(mesh => {
    if (!(mesh instanceof THREE.SkinnedMesh) || !/^Fielder_(Gloves|PadStraps)$/.test(mesh.material.name)) return;
    const {position,skinIndex,skinWeight} = mesh.geometry.attributes;
    const bones = mesh.skeleton.bones;
    for (const side of ['l','r']) {
      const calf = bones.findIndex(b => b.name === 'calf_'+side);
      const thigh = bones.findIndex(b => b.name === 'thigh_'+side);
      if (calf < 0 || thigh < 0) continue;
      for (let i=0; i<position.count; i++) {
        if (skinIndex.getX(i) !== calf || position.getY(i) < .405) continue;
        const t = THREE.MathUtils.smoothstep(position.getY(i), .405, .57);
        // Ease the upper strap into the roll instead of hinging at the shin.
        const bend = .72*t;
        if (mesh.material.name.endsWith('PadStraps')) {
          position.setZ(i, position.getZ(i) * (1 - .055*t));
        }
        skinIndex.setXYZW(i, calf, thigh, 0, 0);
        skinWeight.setXYZW(i, 1-bend, bend, 0, 0);
      }
    }
  });
}
