import * as THREE from 'three';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { BALL_RADIUS, BOUNDARY, ROPE_HEIGHT, ROPE_TUBE_RADIUS, ropeScale } from '../packages/cricket/config';
import { cushionEnds, ropeCushions } from '../apps/web/src/render/ropeCushion';

beforeEach(() => { vi.stubGlobal('document', { createElement: () => ({ width: 0, height: 0, getContext: () => null }) }); });
afterEach(() => { vi.unstubAllGlobals(); });

it('lies along the rope end to end, all cushions of one length', () => {
  const ends = cushionEnds(), long = ends.map(([ax, az, bx, bz]) => Math.hypot(bx - ax, bz - az));
  expect(ends.length).toBeGreaterThan(190); expect(Math.max(...long) - Math.min(...long)).toBeLessThan(.01);
  for (const [ax, az, bx, bz] of ends) { expect(ropeScale(ax, az)).toBeCloseTo(1, 4); expect(ropeScale(bx, bz)).toBeCloseTo(1, 4); }
  ends.forEach(([, , bx, bz], i) => { const [cx, cz] = ends[(i + 1) % ends.length]; expect(Math.hypot(cx - bx, cz - bz)).toBeLessThan(.06); }); // no hole anywhere
});

it('is one small mesh that covers the rope and never reaches into the field', () => {
  const mesh = ropeCushions(), p = mesh.geometry.attributes.position, n = mesh.geometry.attributes.normal;
  expect(p.count / 3).toBeLessThan(1500);
  let inner = Infinity, top = 0;
  for (let i = 0; i < p.count; i++) { const x = p.getX(i), z = p.getZ(i), r = Math.hypot(x, z), rope = r / Math.hypot(x / BOUNDARY.rx, z / BOUNDARY.rz); inner = Math.min(inner, r - rope); top = Math.max(top, p.getY(i)); expect(p.getY(i)).toBeGreaterThanOrEqual(0); expect(Math.hypot(n.getX(i), n.getY(i), n.getZ(i))).toBeCloseTo(1, 4); }
  expect(inner).toBeGreaterThan(-(ROPE_TUBE_RADIUS + BALL_RADIUS + .05)); // a ball that touches the rope is not seen inside the foam
  expect(top).toBeGreaterThan(ROPE_HEIGHT + ROPE_TUBE_RADIUS); expect(top).toBeLessThan(.35);
  // The face with the words looks at the field.
  const at = new THREE.Vector3(p.getX(0), 0, p.getZ(0)).normalize(), face = new THREE.Vector3(n.getX(0), 0, n.getZ(0)); expect(face.dot(at)).toBeLessThan(0);
  // And they are not in mirror writing: from the middle of the ground the left end of every cushion is the left end of its picture.
  const uv = mesh.geometry.attributes.uv; for (let i = 0; i < p.count; i += 18) { const right = new THREE.Vector3(-p.getZ(i), 0, p.getX(i)), along = new THREE.Vector3(p.getX(i + 1) - p.getX(i), 0, p.getZ(i + 1) - p.getZ(i)); expect((uv.getX(i + 1) - uv.getX(i)) * along.dot(right)).toBeGreaterThan(0); }
});
