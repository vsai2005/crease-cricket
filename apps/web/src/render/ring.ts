import * as THREE from 'three';

/**
 * The ground is a ring of stands and a camera sees one arc of it. Whatever stands round the ring (seats, spectators, the
 * phone's one-piece stand) is kept in order of its place on the ring, twice over, so that any arc, also one across the
 * seam, is a single run and can be drawn in one call. What is behind the camera is then never sent through the chip.
 */
export const SECTORS = 48;

export const sectorOf = (x: number, z: number) => Math.floor((Math.atan2(z, x) / (2 * Math.PI) + 1) * SECTORS) % SECTORS;

/** Items sorted by sector, first come first kept within one; `starts[s]` is where sector s begins (one more for the end). */
export function bySector(count: number, sector: (i: number) => number) {
  const own = new Uint8Array(count), starts = new Uint32Array(SECTORS + 1);
  for (let i = 0; i < count; i++) starts[(own[i] = sector(i)) + 1]++;
  for (let s = 0; s < SECTORS; s++) starts[s + 1] += starts[s];
  const order = new Uint32Array(count), next = starts.slice();
  for (let i = 0; i < count; i++) order[next[own[i]]++] = i;
  return { order, starts };
}

/** The shortest arc that holds every sector in view: its first sector and how many. */
export class Ring {
  readonly boxes = Array.from({ length: SECTORS }, () => new THREE.Box3());
  first = 0;
  sectors = SECTORS;
  look(view: THREE.Frustum) {
    // The longest run of sectors out of view is left out; walking the ring twice finds one that crosses the seam.
    let gap = 0, best = 0, end = 0;
    for (let i = 0; i < SECTORS * 2 && gap < SECTORS; i++) {
      const box = this.boxes[i % SECTORS];
      if (!box.isEmpty() && view.intersectsBox(box)) gap = 0;
      else if (++gap > best) { best = gap; end = i + 1; }
    }
    this.first = end % SECTORS;
    this.sectors = SECTORS - best;
    return this;
  }
  /** Where the arc begins and how many items it holds, in a list made by `bySector`. */
  run(starts: Uint32Array) {
    const from = starts[this.first], last = this.first + this.sectors;
    return { from, count: (last > SECTORS ? starts[SECTORS] + starts[last - SECTORS] : starts[last]) - from };
  }
}

/** The triangles of a mesh round the ring in order of their place on it, twice over; `geometry` keeps its vertices. */
export function roundOrder(geometry: THREE.BufferGeometry, boxes: readonly THREE.Box3[]): Uint32Array {
  const at = geometry.attributes.position, old = geometry.index, once = old ? old.count : at.count, corner = new THREE.Vector3(), middle = new THREE.Vector3();
  const vertex = (i: number) => old ? old.getX(i) : i;
  const { order, starts } = bySector(once / 3, t => {
    middle.set(0, 0, 0);
    for (let c = 0; c < 3; c++) middle.add(corner.fromBufferAttribute(at, vertex(t * 3 + c)));
    const sector = sectorOf(middle.x, middle.z);
    for (let c = 0; c < 3; c++) boxes[sector].expandByPoint(corner.fromBufferAttribute(at, vertex(t * 3 + c)));
    return sector;
  });
  const index = new Uint32Array(once * 2);
  order.forEach((t, k) => { for (let c = 0; c < 3; c++) index[k * 3 + c] = vertex(t * 3 + c); });
  index.copyWithin(once, 0, once);
  geometry.setIndex(new THREE.BufferAttribute(at.count > 65535 ? index : Uint16Array.from(index), 1));
  geometry.setDrawRange(0, once);
  geometry.userData.once = once; // for whoever reads the triangles
  return starts;
}

/** The meshes that go all round the ground where they are drawn in full (seats, steps, steelwork): some 300,000 triangles, of
 * which a camera sees a quarter. */
export class RoundMeshes {
  private readonly ring = new Ring();
  private readonly meshes: { geometry: THREE.BufferGeometry; starts: Uint32Array }[] = [];
  add(geometry: THREE.BufferGeometry) {
    if (geometry.userData.once === undefined) this.meshes.push({ geometry, starts: roundOrder(geometry, this.ring.boxes) });
  }
  look(view: THREE.Frustum) {
    if (!this.meshes.length) return;
    this.ring.look(view);
    for (const { geometry, starts } of this.meshes) { const { from, count } = this.ring.run(starts); geometry.setDrawRange(from * 3, count * 3); }
  }
}
