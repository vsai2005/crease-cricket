/**
 * Graphics V3 step 5 (Ultra only): longer grass in the band just inside the boundary rope, as small crossed blade
 * cards. The band is split into angular chunks, one InstancedMesh each with its own bounding sphere, so only the
 * chunks in view are drawn (typically 3-6 draw calls). No textures: each card is a three-blade tuft of thin triangles
 * with per-instance colour, lit with an upward normal so it shades like the turf it stands on. Casts no shadow.
 */
import * as THREE from 'three';

export interface GrassCardOptions {
  /** Rope half-axes (m): x across the ground, z along the pitch (packages/cricket/config BOUNDARY). */
  rx: number;
  rz: number;
  chunks?: number;
  perChunk?: number;
  /** Band inside the rope, as a fraction of the rope's radius on that bearing. */
  inner?: number;
  outer?: number;
  seed?: number;
}

function tuftGeometry(): THREE.BufferGeometry {
  // Three blades fanned around the tuft centre; height 1 (scaled per instance), base width 0.035.
  const pos: number[] = [], nrm: number[] = [];
  for (let b = 0; b < 3; b++) {
    const a = (b / 3) * Math.PI + 0.3, c = Math.cos(a), s = Math.sin(a), w = 0.0175, lean = 0.18 * (b - 1);
    pos.push(-c * w, 0, -s * w, c * w, 0, s * w, lean * s, 1, -lean * c);
    for (let k = 0; k < 3; k++) nrm.push(0, 1, 0);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  return g;
}

export class GrassCards {
  readonly group = new THREE.Group();
  private readonly material: THREE.MeshStandardMaterial;
  private readonly geometry: THREE.BufferGeometry;

  constructor(opts: GrassCardOptions) {
    const { rx, rz, chunks = 16, perChunk = 1800, inner = 0.93, outer = 0.992, seed = 7 } = opts;
    this.group.name = 'GrassCards';
    this.geometry = tuftGeometry();
    this.material = new THREE.MeshStandardMaterial({ roughness: 0.95, metalness: 0, side: THREE.DoubleSide });
    let state = seed | 0;
    const rnd = () => { state = (state + 0x6d2b79f5) | 0; let m = Math.imul(state ^ (state >>> 15), state | 1); m ^= m + Math.imul(m ^ (m >>> 7), m | 61); return ((m ^ (m >>> 14)) >>> 0) / 4294967296; };
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), p = new THREE.Vector3(), sc = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0), c = new THREE.Color();
    for (let k = 0; k < chunks; k++) {
      const mesh = new THREE.InstancedMesh(this.geometry, this.material, perChunk);
      mesh.name = 'GrassCardsChunk';
      mesh.castShadow = false;
      mesh.receiveShadow = true;
      for (let i = 0; i < perChunk; i++) {
        const theta = ((k + rnd()) / chunks) * Math.PI * 2, f = inner + (outer - inner) * Math.sqrt(rnd());
        p.set(Math.sin(theta) * rx * f, 0, Math.cos(theta) * rz * f);
        const tall = 0.035 + 0.045 * rnd() * (0.5 + 0.5 * (f - inner) / (outer - inner)); // a little longer right at the rope
        q.setFromAxisAngle(up, rnd() * Math.PI * 2);
        sc.set(0.8 + 0.5 * rnd(), tall, 0.8 + 0.5 * rnd());
        mesh.setMatrixAt(i, m.compose(p, q, sc));
        // Players fix (Sai): the tufts read as dark speckles; they now take the lit turf's tones (sRGB greens measured
        // off the outfield), with a little straw.
        c.setRGB(0.36 + 0.08 * rnd(), 0.5 + 0.1 * rnd(), 0.2 + 0.06 * rnd(), THREE.SRGBColorSpace);
        if (rnd() < 0.08) c.lerp(new THREE.Color(0.62, 0.6, 0.36), 0.4);
        mesh.setColorAt(i, c);
      }
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      mesh.computeBoundingSphere();
      this.group.add(mesh);
    }
  }

  dispose() {
    this.geometry.dispose();
    this.material.dispose();
    this.group.children.forEach(o => (o as THREE.InstancedMesh).dispose());
  }
}
