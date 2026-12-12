import { describe, expect, it } from 'vitest';
import { elbowExtensionDeg, fromVerticalDeg, jointAngleDeg } from '../apps/web/src/render/boneAngles';

describe('bone-angle helper (players plan step 1)', () => {
  it('measures joint angles: straight 180, right angle 90', () => {
    expect(jointAngleDeg({ x: 0, y: 1, z: 0 }, { x: 0, y: 0, z: 0 }, { x: 0, y: -1, z: 0 })).toBeCloseTo(180, 9);
    expect(jointAngleDeg({ x: 0, y: 1, z: 0 }, { x: 0, y: 0, z: 0 }, { x: 1, y: 0, z: 0 })).toBeCloseTo(90, 9);
    expect(fromVerticalDeg({ x: 0, y: 0, z: 0 }, { x: 1, y: 1, z: 0 })).toBeCloseTo(45, 9);
  });
  it('finds elbow straightening after the most flexed point', () => {
    expect(elbowExtensionDeg([170, 160, 150, 158, 166])).toBeCloseTo(16, 9);
    expect(elbowExtensionDeg([150, 160, 170])).toBeCloseTo(20, 9);
    expect(elbowExtensionDeg([175, 170, 168])).toBe(0);
  });
});
