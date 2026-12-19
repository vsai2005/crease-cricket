import * as THREE from 'three';

// Adjust bind coordinates before merging and creating depth proxies. Keep the
// finger lengths, grip joints, webbing anchors and bat sockets in place.
export function fitGloves(root: THREE.Object3D) {
  const centres: Record<string, number> = {index:-.007, middle:-.032, ring:-.058, pinky:-.082};
  root.traverse(mesh => {
    if (!(mesh instanceof THREE.SkinnedMesh) || !/^(Batter|Fielder)_(Gloves|PadStraps|Skin)$/.test(mesh.material.name)) return;
    if (mesh.userData.crease === 'modelled') return; // the full-detail batter's padding is authored at its final size
    const {position:p,skinIndex} = mesh.geometry.attributes;
    const skin = mesh.material.name.endsWith('_Skin');
    for (let i=0; i<p.count; i++) {
      const x = p.getX(i), reach = Math.abs(x), y = p.getY(i), z = p.getZ(i);
      if (reach < .6 || y < 1.3) continue;
      const bone = mesh.skeleton.bones[skinIndex.getX(i)].name.split('_')[0];
      if (reach < .7 && bone === 'lowerarm' && !skin) {
        p.setXYZ(i, Math.sign(x)*(.67+(reach-.65)*.79), 1.449+(y-1.449)*.84, -.047+(z+.047)*.85);
      } else if (bone in centres) {
        const centre = centres[bone];
        const roll = THREE.MathUtils.smoothstep(reach,.798,.841);
        // Compress the dome of each roll into a flatter leather end cap.
        const end = bone === 'pinky' ? .864 : bone === 'middle' ? .895 : .884;
        const tip = Math.max(0, reach-end);
        p.setX(i, Math.sign(x)*(reach-.48*tip));
        p.setXYZ(i, p.getX(i), 1.44+(y-1.44)*(.88-.12*roll), centre+(z-centre)*(1-.15*roll));
      } else if (bone === 'hand' || bone === 'thumb') {
        const axis = bone === 'hand' ? 1.441 : 1.415-(reach-.75)*.55;
        p.setY(i, axis+(y-axis)*.86);
      }
    }
    if (!skin) mesh.geometry.computeVertexNormals();
  });
}
