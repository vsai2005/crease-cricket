import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { crowdOfPeople } from '../apps/web/src/render/crowdPeople';
import { bySector, Ring, sectorOf, SECTORS } from '../apps/web/src/render/ring';

const bytes = readFileSync('public/assets/stadium_seats.bin');
const seats = new Float32Array(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));

function views() {
  const out: THREE.Frustum[] = [];
  // Behind either batter, the long shots, straight across the seam of the ring, and a camera high outside the ground.
  type At = [number, number, number];
  const shots: [At, At, number][] = [[[0, 2, 13], [0, 1, -10], 50], [[0, 3, -20], [0, 1, 10], 40], [[2, 9, 70], [0, 0, 0], 20], [[0, 2, 0], [50, 8, 0], 60], [[0, 2, 0], [50, 8, 1], 12], [[180, 120, 0], [0, 0, 0], 70], [[0, 2, 0], [0, 200, .1], 20]];
  for (const [eye, to, fov] of shots) {
    const camera = new THREE.PerspectiveCamera(fov, 844 / 390, .05, 400);
    camera.position.set(...eye); camera.lookAt(...to); camera.updateMatrixWorld();
    out.push(new THREE.Frustum().setFromProjectionMatrix(new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)));
  }
  return out;
}

describe('the arc of the ground in view', () => {
  it('sorts by sector without losing or repeating anything', () => {
    const { order, starts } = bySector(1000, i => (i * 7) % SECTORS);
    expect(new Set(order).size).toBe(1000);
    for (let s = 0; s < SECTORS; s++) for (let k = starts[s]; k < starts[s + 1]; k++) expect((order[k] * 7) % SECTORS).toBe(s);
    expect(starts[SECTORS]).toBe(1000);
  });

  it('leaves out only sectors that are out of view, across the seam too', () => {
    const ring = new Ring();
    for (let s = 0; s < SECTORS; s++) { const a = (s + .5) / SECTORS * 2 * Math.PI; ring.boxes[s].setFromCenterAndSize(new THREE.Vector3(80 * Math.cos(a), 5, 80 * Math.sin(a)), new THREE.Vector3(6, 10, 6)); }
    let smallest = SECTORS;
    for (const view of views()) {
      ring.look(view);
      for (let s = 0; s < SECTORS; s++) if (view.intersectsBox(ring.boxes[s])) expect((s - ring.first + SECTORS) % SECTORS).toBeLessThan(ring.sectors);
      smallest = Math.min(smallest, ring.sectors);
    }
    expect(smallest).toBe(0); // straight up into the sky: nobody
  });

  it('draws every spectator the camera can see, each once', () => {
    const { mesh, look, seats: placed } = crowdOfPeople(new THREE.Texture(), seats, null, false, .94);
    expect(placed).toBe(Math.round(seats.length / 4 * .94));
    const at = new THREE.Vector3(), all = new Set<string>();
    const read = (g: THREE.InstancedBufferGeometry) => { const place = g.attributes.place as THREE.InterleavedBufferAttribute, out: string[] = []; for (let i = 0; i < g.instanceCount; i++) out.push([place.getX(i), place.getY(i), place.getZ(i)].join()); return out; };
    for (const who of read(mesh.geometry as THREE.InstancedBufferGeometry)) all.add(who);
    expect(all.size).toBe(placed);
    const drawn: number[] = [];
    for (const view of views()) {
      look(view);
      const list = read(mesh.geometry as THREE.InstancedBufferGeometry), some = new Set(list);
      expect(some.size).toBe(list.length);
      for (const who of all) { at.fromArray(who.split(',').map(Number)); if (view.containsPoint(at) && !some.has(who)) throw new Error('missing ' + who); }
      drawn.push(list.length / placed);
    }
    expect(Math.max(...drawn.slice(0, 5))).toBeLessThan(.6); // from inside the ground, never the whole ring
  });
});
