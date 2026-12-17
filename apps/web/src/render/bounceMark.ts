/**
 * Graphics V2 (stadium-pitch-ball plan, part 2): where the ball pitched. A small dust puff (8 points, one draw call,
 * 0.4 s) and a darker scuff on the pitch that fades over SCUFF_LIFE seconds. Both are hidden when idle (0 draws).
 */
import * as THREE from 'three';

const PUFF_POINTS = 8;
export const PUFF_LIFE = 0.4;
export const SCUFF_LIFE = 2.5;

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

export class BounceMark {
  readonly group = new THREE.Group();
  private readonly puff: THREE.Points<THREE.BufferGeometry, THREE.PointsMaterial>;
  private readonly scuff: THREE.Mesh<THREE.CircleGeometry, THREE.MeshBasicMaterial>;
  private readonly dirs = Array.from({ length: PUFF_POINTS }, (_, i) => {
    const a = i / PUFF_POINTS * Math.PI * 2 + (i % 2) * .4;
    return new THREE.Vector3(Math.cos(a), .55 + .45 * ((i * 7) % 5) / 4, Math.sin(a));
  });
  private age = Infinity;
  private scuffAge = Infinity;
  private readonly origin = new THREE.Vector3();

  constructor() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(PUFF_POINTS * 3), 3).setUsage(THREE.DynamicDrawUsage));
    this.puff = new THREE.Points(g, new THREE.PointsMaterial({ color: '#e3d6b6', size: .13, transparent: true, depthWrite: false, opacity: 0 }));
    this.puff.name = 'BouncePuff'; this.puff.frustumCulled = false; this.puff.visible = false;
    this.scuff = new THREE.Mesh(new THREE.CircleGeometry(.17, 16), new THREE.MeshBasicMaterial({
      color: '#4a3a26', transparent: true, depthWrite: false, opacity: 0, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
    }));
    this.scuff.name = 'BounceScuff'; this.scuff.rotation.x = -Math.PI / 2; this.scuff.scale.set(1, 1.7, 1); this.scuff.visible = false;
    this.group.add(this.puff, this.scuff);
  }

  /** The ball pitched at `at` (ground point). */
  trigger(at: THREE.Vector3) {
    this.origin.set(at.x, 0.02, at.z);
    this.age = 0; this.scuffAge = 0;
    this.scuff.position.set(at.x, 0.006, at.z);
  }

  update(dt: number) {
    if (this.age < PUFF_LIFE) {
      this.age += dt;
      const t = Math.min(1, this.age / PUFF_LIFE), spread = .05 + .3 * Math.sqrt(t);
      const pos = this.puff.geometry.attributes.position as THREE.BufferAttribute;
      this.dirs.forEach((d, i) => pos.setXYZ(i, this.origin.x + d.x * spread, this.origin.y + d.y * spread * .6, this.origin.z + d.z * spread));
      pos.needsUpdate = true;
      this.puff.material.opacity = .7 * (1 - t);
      this.puff.visible = t < 1;
    } else this.puff.visible = false;
    if (this.scuffAge < SCUFF_LIFE) {
      this.scuffAge += dt;
      this.scuff.material.opacity = .55 * (1 - Math.min(1, this.scuffAge / SCUFF_LIFE));
      this.scuff.visible = this.scuffAge < SCUFF_LIFE;
    } else this.scuff.visible = false;
  }

  dispose() { this.puff.geometry.dispose(); this.puff.material.dispose(); this.scuff.geometry.dispose(); this.scuff.material.dispose(); }
}
