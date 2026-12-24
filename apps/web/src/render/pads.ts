/**
 * Players fix (Sai, 2026-12-12): batting pads looked like stacked white tubes. At load:
 * - slimmer: each pad's vertices are drawn 18 % in toward its own vertical centre line in the bind pose (so they still
 *   follow the leg's skinning);
 * - canes: the pad shader adds the vertical cane ribs of a real pad (alternating light / shadowed bolsters around the
 *   front), slightly brighter, rounder rolled edges at the sides, and a little fabric roughness variation.
 * The straps keep their own geometry and material.
 */
import * as THREE from 'three';

export const PAD_SLIM = 0.82;

/** Vertex index sets of the pad groups (each pad is its own group), from a merged character mesh. */
function padVertexSets(mesh: THREE.SkinnedMesh): Set<number>[] {
  const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
  const idx = mesh.geometry.index;
  if (!idx) return [];
  return mesh.geometry.groups.filter(g => {
    const m = mats[g.materialIndex ?? 0];
    return /(^|_)Pads$/.test(m?.name ?? '') && m.userData.crease !== 'modelled'; // authored at its final size, canes and all
  }).map(g => {
    const s = new Set<number>(); for (let i = g.start; i < g.start + g.count; i++) s.add(idx.getX(i)); return s;
  });
}

/** The buckles on the straps were sky blue, like a toy's: dark plastic, as on match pads. */
export function plainBuckles(root: THREE.Object3D): number {
  let done = 0;
  root.traverse(o => {
    if (!(o instanceof THREE.SkinnedMesh) || Array.isArray(o.material) || !/_PadStraps$/.test(o.material.name)) return;
    const { position: p, color: c } = o.geometry.attributes; if (!c) return;
    for (let i = 0; i < c.count; i++) if (p.getY(i) < .8 && c.getZ(i) > .12 && c.getZ(i) > 3 * c.getX(i)) { const k = c.getZ(i) / .52; c.setXYZ(i, .050 * k, .056 * k, .072 * k); done++; }
    c.needsUpdate = true;
  });
  return done;
}

/** Slim the pads of every merged character mesh under `root`; returns the pads' bind-pose centre lines (x, z). */
export function slimPads(root: THREE.Object3D): { x: number; z: number }[] {
  const centres: { x: number; z: number }[] = [];
  root.traverse(o => {
    if (!(o instanceof THREE.SkinnedMesh) || o.name === 'ShadowProxy') return;
    const pos = o.geometry.getAttribute('position') as THREE.BufferAttribute;
    const normal = o.geometry.getAttribute('normal') as THREE.BufferAttribute;
    const n = new THREE.Vector3();
    for (const set of padVertexSets(o)) {
      let cx = 0, cz = 0; for (const i of set) { cx += pos.getX(i); cz += pos.getZ(i); } cx /= set.size; cz /= set.size;
      for (const i of set) {
        pos.setXYZ(i, cx + (pos.getX(i) - cx) * PAD_SLIM, pos.getY(i), cz + (pos.getZ(i) - cz) * PAD_SLIM);
        // Scale the pad's own normals. Recomputing the merged mesh would crease every player at its texture seams.
        n.fromBufferAttribute(normal, i); n.x /= PAD_SLIM; n.z /= PAD_SLIM; n.normalize();
        normal.setXYZ(i, n.x, n.y, n.z);
      }
      centres.push({ x: cx, z: cz });
    }
    if (centres.length) { pos.needsUpdate = normal.needsUpdate = true; o.geometry.computeBoundingSphere(); }
  });
  return centres;
}

/** Cane ribs and rolled edges on the pad material (bind-pose coordinates; `centres` from slimPads). */
export function styleBattingPads(material: THREE.MeshStandardMaterial, centres: { x: number; z: number }[]): void {
  if (!centres.length) return;
  const c = centres.slice(0, 2).map(p => new THREE.Vector2(p.x, p.z));
  while (c.length < 2) c.push(c[0].clone());
  const prev = material.onBeforeCompile;
  material.onBeforeCompile = (shader, renderer) => {
    prev.call(material, shader, renderer);
    shader.uniforms.padCentre = { value: c };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vPadBind;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvPadBind = position;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vPadBind;\nuniform vec2 padCentre[2];')
      .replace('#include <map_fragment>', `#include <map_fragment>
        {
          vec2 q = vPadBind.xz, a = q - padCentre[0], b = q - padCentre[1];
          vec2 d = dot(a, a) < dot(b, b) ? a : b;
          float ang = atan(d.x, d.y);                 // around the pad
          float cane = 0.5 + 0.5 * cos(ang * 14.0);   // vertical bolsters
          float side = smoothstep(1.1, 1.5, abs(ang)); // toward the rolled side edges
          float welt = abs(abs(vPadBind.y-.484)-.024);
          float piping = 1.-smoothstep(.001,.003+fwidth(welt),welt);
          diffuseColor.rgb *= 1.-.23*piping;
          diffuseColor.rgb *= mix(0.84, 1.0, cane) * mix(1.0, 1.06, side);
        }`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = clamp(roughnessFactor + 0.08 * (0.5 - fract(vPadBind.y * 6.0)), 0.3, 1.0);');
  };
  const key = material.customProgramCacheKey.bind(material);
  material.customProgramCacheKey = () => key() + '-pad-canes';
  material.needsUpdate = true;
}
