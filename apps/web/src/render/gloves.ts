import * as THREE from 'three';

// Adjust bind coordinates before merging and creating depth proxies. Keep the
// finger lengths, grip joints, webbing anchors and bat sockets in place.
export function fitGloves(root: THREE.Object3D, phone = false) {
  const centres: Record<string, number> = {index:-.007, middle:-.032, ring:-.058, pinky:-.082};
  root.traverse(mesh => {
    if (!(mesh instanceof THREE.SkinnedMesh) || !/^(Batter|Fielder)_(Gloves|PadStraps|Skin)$/.test(mesh.material.name)) return;
    if (mesh.userData.crease !== 'modelled') slim(mesh, centres); // the full-detail batter's padding is authored at its final size
    if (mesh.material.name === 'Batter_Gloves') { softCuffs(mesh); if (phone) dropPiping(mesh.geometry); }
    if (mesh.material.name === 'Fielder_Gloves') trimLining(mesh.geometry);
    if (mesh.material.name === 'Batter_Skin') tuckWrists(mesh);
  });
}

function slim(mesh: THREE.SkinnedMesh<THREE.BufferGeometry, THREE.Material>, centres: Record<string, number>) {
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
}

/**
 * The cuff of a batting glove is soft: it goes from the hand over to the forearm along its length. Its three rings of piping were bound to
 * the forearm and the cuff they sit on to the hand, and stood off it like loops of blue wire as soon as the wrist bent.
 */
export function softCuffs(mesh: THREE.SkinnedMesh, from = -.074, to = .03) {
  const { position, skinIndex, skinWeight } = mesh.geometry.attributes, { bones, boneInverses } = mesh.skeleton, bind = new THREE.Vector3();
  for (const side of ['l', 'r']) {
    const hand = bones.findIndex(b => b.name === `hand_${side}`), fore = bones.findIndex(b => b.name === `lowerarm_${side}`);
    if (hand < 0 || fore < 0) continue;
    const wrist = Math.abs(bind.setFromMatrixPosition(boneInverses[hand].clone().invert()).x);
    for (let i = 0; i < position.count; i++) {
      const x = position.getX(i), reach = Math.abs(x) - wrist;
      if ((x > 0) !== (side === 'l') || reach > to || ![hand, fore].includes(skinIndex.getX(i))) continue;
      const share = THREE.MathUtils.smoothstep(reach, from, to);
      // The bone that has more of it comes first, as everywhere in the file.
      if (share >= .5) { skinIndex.setXYZW(i, hand, fore, 0, 0); skinWeight.setXYZW(i, share, 1 - share, 0, 0); }
      else { skinIndex.setXYZW(i, fore, hand, 0, 0); skinWeight.setXYZW(i, 1 - share, share, 0, 0); }
    }
  }
  skinIndex.needsUpdate = skinWeight.needsUpdate = true;
}

/** The three hair-thin rings on each cuff: thinned out for a phone they are pieces of wire. The cuff has its blue edge painted on. */
export function dropPiping(geometry: THREE.BufferGeometry) {
  const { position } = geometry.attributes, index = geometry.index;
  if (!index) return;
  const welded = new Map<string, number>(), parent: number[] = [], lo: number[] = [], hi: number[] = [];
  const find = (i: number) => { while (parent[i] !== i) i = parent[i] = parent[parent[i]]; return i; };
  const id = Array.from({ length: position.count }, (_, i) => {
    const key = [position.getX(i), position.getY(i), position.getZ(i)].map(v => v.toFixed(4)).join();
    let n = welded.get(key); if (n === undefined) { welded.set(key, n = parent.length); parent.push(n); lo.push(position.getX(i)); hi.push(position.getX(i)); }
    return n;
  });
  for (let i = 0; i < index.count; i++) if (i % 3) { const a = find(id[index.getX(i - 1)]), b = find(id[index.getX(i)]); if (a !== b) { parent[a] = b; lo[b] = Math.min(lo[a], lo[b]); hi[b] = Math.max(hi[a], hi[b]); } }
  const kept: number[] = [];
  for (let i = 0; i < index.count; i += 3) { const p = find(id[index.getX(i)]), wrist = Math.min(Math.abs(lo[p]), Math.abs(hi[p])) > .5; if (!wrist || hi[p] - lo[p] > .009) kept.push(index.getX(i), index.getX(i + 1), index.getX(i + 2)); }
  if (kept.length && kept.length < index.count) geometry.setIndex(kept);
}

/** The black lining of a keeper's gauntlet is only seen at its mouth. Further in, where the cuff is narrow, it came through in a ragged band. */
export function trimLining(geometry: THREE.BufferGeometry, mouth = .64): number {
  const { position, color } = geometry.attributes, index = geometry.index; if (!index || !color) return 0;
  const black = (i: number) => color.getX(i) > .02 && color.getZ(i) < .06 && Math.abs(color.getX(i) - color.getZ(i)) < .02, kept: number[] = [];
  for (let i = 0; i < index.count; i += 3) { const t = [index.getX(i), index.getX(i + 1), index.getX(i + 2)]; if (!t.every(black) || t.every(v => Math.abs(position.getX(v)) < mouth)) kept.push(...t); }
  const gone = (index.count - kept.length) / 3; if (gone) geometry.setIndex(kept); return gone;
}

/** Inside the cuff the wrist is a little slimmer, so that it does not come through when it bends. */
export function tuckWrists(mesh: THREE.SkinnedMesh) {
  const { position } = mesh.geometry.attributes, { bones, boneInverses } = mesh.skeleton, at = (name: string) => { const i = bones.findIndex(b => b.name === name); return i < 0 ? null : new THREE.Vector3().setFromMatrixPosition(boneInverses[i].clone().invert()); };
  const p = new THREE.Vector3(), axis = new THREE.Vector3(), on = new THREE.Vector3();
  for (const side of ['l', 'r']) {
    const elbow = at(`lowerarm_${side}`), wrist = at(`hand_${side}`);
    if (!elbow || !wrist) continue;
    axis.subVectors(wrist, elbow); const long = axis.length(); axis.normalize();
    for (let i = 0; i < position.count; i++) {
      p.fromBufferAttribute(position, i); if ((p.x > 0) !== (side === 'l')) continue;
      const along = on.subVectors(p, elbow).dot(axis) - long;
      if (along < -.09 || along > .12) continue;
      on.copy(elbow).addScaledVector(axis, along + long); if (p.distanceTo(on) > .06) continue;
      p.lerp(on, .45 * THREE.MathUtils.smoothstep(along, -.09, -.06)); position.setXYZ(i, p.x, p.y, p.z);
    }
  }
  position.needsUpdate = true;
}
