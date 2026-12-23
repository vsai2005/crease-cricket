import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { expect, it } from 'vitest';
import { crowdFlags, FLAGS, flagSeats, homeBlock } from '../apps/web/src/render/crowdFlags';

const bytes = readFileSync('public/assets/stadium_seats.bin');
const seats = new Float32Array(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));

it('gives the flags to people all round the ground, on both sides, never close together', () => {
  const held = flagSeats(seats);
  expect(held).toHaveLength(FLAGS); expect(flagSeats(seats)).toEqual(held); // the same every time
  const at = (i: number) => new THREE.Vector3(seats[i * 4], seats[i * 4 + 1], seats[i * 4 + 2]);
  for (const [k, i] of held.entries()) for (const j of held.slice(k + 1)) { const d = at(i).sub(at(j)); d.y *= 2; expect(d.length()).toBeGreaterThanOrEqual(7.5); }
  const quarters = [0, 0, 0, 0]; let home = 0;
  for (const i of held) { const p = at(i); quarters[(p.x > 0 ? 1 : 0) + (p.z > 0 ? 2 : 0)]++; home += homeBlock(p.x, p.z); expect(p.y).toBeGreaterThan(3.4); } // clear of the boards
  for (const q of quarters) expect(q).toBeGreaterThan(FLAGS * .12);
  expect(home / FLAGS).toBeGreaterThan(.3); expect(home / FLAGS).toBeLessThan(.7);
});

it('draws them all at once, on the clock of the crowd', () => {
  const clock = { crowdTime: { value: 0 }, crowdReaction: { value: 0 } }, { mesh, dispose } = crowdFlags(seats, null, clock, false);
  const g = mesh.geometry as THREE.InstancedBufferGeometry, shader = { uniforms: {} as Record<string, unknown>, vertexShader: '', fragmentShader: '' };
  expect(g.instanceCount).toBe(FLAGS); expect(g.index!.count / 3 * FLAGS).toBeLessThan(10000);
  mesh.material.onBeforeCompile(shader as never, null as never);
  expect(shader.uniforms.crowdReaction).toBe(clock.crowdReaction);
  dispose();
});
