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
