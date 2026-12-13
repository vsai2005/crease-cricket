import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { batClearance, keepBatClear, segmentDistance, SHIN_R, THIGH_R, type LegSegments } from '../apps/web/src/render/batClearance';

const legs: LegSegments[] = [
  { a: { x: 0, y: 0.9, z: 0.15 }, b: { x: -0.1, y: 0.5, z: 0.18 }, r: THIGH_R, name: 'thigh_l' },
  { a: { x: -0.1, y: 0.5, z: 0.18 }, b: { x: 0, y: 0.1, z: 0.2 }, r: SHIN_R, name: 'shin_l' },
  { a: { x: 0, y: 0.9, z: -0.15 }, b: { x: -0.1, y: 0.5, z: -0.16 }, r: THIGH_R, name: 'thigh_r' },
  { a: { x: -0.1, y: 0.5, z: -0.16 }, b: { x: 0, y: 0.1, z: -0.18 }, r: SHIN_R, name: 'shin_r' },
];

describe('players fix: the bat never passes through the legs or pads', () => {
  it('measures segment distances exactly', () => {
    expect(segmentDistance({ x: 0, y: 0, z: 0 }, { x: 1, y: 0, z: 0 }, { x: 0.5, y: 1, z: -1 }, { x: 0.5, y: 1, z: 1 }).d).toBeCloseTo(1, 9);
  });

  it('turns a bat hanging through the back shin out until the blade is clear, and leaves a clear bat alone', () => {
    const grip = new THREE.Vector3(-0.1, 0.85, -0.05);
    const through = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, -1, 0), new THREE.Vector3(0.05, -0.75, -0.2).normalize());
    expect(batClearance(grip, through, legs).clearance).toBeLessThan(0);
    const r = keepBatClear(grip, through, legs);
    expect(r.clearance).toBeGreaterThanOrEqual(0);
    expect(r.turnedDeg).toBeGreaterThan(0);
    expect(batClearance(grip, through, legs).clearance).toBeGreaterThanOrEqual(0);
    const clear = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, -1, 0), new THREE.Vector3(-0.6, -0.75, -0.1).normalize());
    const before = clear.clone();
    expect(keepBatClear(new THREE.Vector3(-0.35, 0.85, 0), clear, legs).turnedDeg).toBe(0);
    expect(clear.equals(before)).toBe(true);
  });
});
