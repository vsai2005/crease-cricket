/** Graphics V2 (stadium-pitch-ball plan, part 2): where the ball pitched, a scuff on the pitch that fades over SCUFF_LIFE seconds. */
import * as THREE from 'three';

export const SCUFF_LIFE = 6;

/** Detects a bounce from successive drawn heights: falling, then rising, close to the ground. */
export class BounceDetector {
  private y1 = NaN; private y2 = NaN;
  /** Feed the ball height each frame it moves; returns true on the frame after the lowest point. */
  step(y: number, inFlight: boolean): boolean {
    if (!inFlight) { this.y1 = this.y2 = NaN; return false; }
    if (y === this.y1) return false; // frozen frame
    const hit = this.y2 > this.y1 && y > this.y1 && this.y1 < 0.25;
    this.y2 = this.y1; this.y1 = y;
    return hit;
  }
}

/** A ragged grey-brown patch, darkest where the ball met the ground. */
function scuffPicture(): THREE.DataTexture {
  const n = 64, data = new Uint8Array(n * n * 4), hash = (x: number, y: number) => { const h = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return h - Math.floor(h); };
  const cloud = (x: number, y: number) => { const i = Math.floor(x), j = Math.floor(y), u = x - i, v = y - j, s = u * u * (3 - 2 * u), t = v * v * (3 - 2 * v); return (hash(i, j) * (1 - s) + hash(i + 1, j) * s) * (1 - t) + (hash(i, j + 1) * (1 - s) + hash(i + 1, j + 1) * s) * t; };
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const x = (i + .5) / n * 2 - 1, y = (j + .5) / n * 2 - 1, r = Math.hypot(x, y), rough = .6 * cloud(i * .16, j * .10) + .4 * cloud(i * .45 + 9, j * .3);
    const k = Math.max(0, Math.min(1, (1 - r) * 1.7)) * Math.max(0, Math.min(1, (rough - .28 - .3 * r) * 3.2));
    data.set([255, 255, 255, Math.round(255 * k)], (j * n + i) * 4);
  }
  const map = new THREE.DataTexture(data, n, n); map.magFilter = THREE.LinearFilter; map.minFilter = THREE.LinearMipmapLinearFilter; map.generateMipmaps = true; map.needsUpdate = true;
  return map;
}

/** Where the ball pitched. The dust it throws up is with the other effects (effects.ts). */
export class BounceMark {
  readonly group = new THREE.Group();
  private readonly scuff = new THREE.Mesh(new THREE.PlaneGeometry(.30, .62), new THREE.MeshBasicMaterial({ color: '#5c4a33', map: scuffPicture(), transparent: true, depthWrite: false, opacity: 0, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }));
  private age = Infinity;

  constructor() {
    this.scuff.name = 'BounceScuff'; this.scuff.rotation.x = -Math.PI / 2; this.scuff.visible = false;
    this.group.add(this.scuff);
  }

  /** The ball pitched at `at` (ground point). */
  trigger(at: THREE.Vector3) {
    this.age = 0;
    this.scuff.position.set(at.x, 0.006, at.z); this.scuff.rotation.z = (at.x * 37 + at.z * 11) % .5;
  }

  update(dt: number) {
    this.scuff.visible = this.age < SCUFF_LIFE;
    if (!this.scuff.visible) return;
    this.age += dt;
    this.scuff.material.opacity = .8 * Math.min(1, 2 * (1 - this.age / SCUFF_LIFE));
  }

  dispose() { this.scuff.geometry.dispose(); this.scuff.material.map?.dispose(); this.scuff.material.dispose(); }
}
