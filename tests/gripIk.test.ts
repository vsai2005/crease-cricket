import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { BottomHandIk, GRIP_TOLERANCE } from '../apps/web/src/render/gripIk';

/** A right arm: shoulder at (0.2, 1.4, 0), upper arm and forearm 0.3 m along -y, a grip socket 8 cm past the wrist. */
function arm() {
  const root = new THREE.Group(), names = ['upperarm_r', 'lowerarm_r', 'hand_r', 'Socket_BatGrip'] as const;
  const bones = names.map(n => { const b = new THREE.Bone(); b.name = n; return b; });
  root.add(bones[0]); bones[0].position.set(0.2, 1.4, 0);
  bones[0].add(bones[1]); bones[1].position.set(0, -0.3, 0);
  bones[1].add(bones[2]); bones[2].position.set(0, -0.3, 0);
  bones[2].add(bones[3]); bones[3].position.set(0, -0.08, 0);
  root.updateMatrixWorld(true);
  return { root, get: (n: string) => bones[names.indexOf(n as typeof names[number])] };
}

describe('players step 3: bottom hand pinned by CCD IK', () => {
  it('brings the grip socket onto a reachable handle point within 2 cm', () => {
    const { root, get } = arm();
    const ik = new BottomHandIk(root, get, 'r');
    const err = ik.solve(new THREE.Vector3(0.05, 0.95, 0.35));
    expect(err).toBeLessThan(GRIP_TOLERANCE);
    expect(GRIP_TOLERANCE).toBe(0.02);
  });

  it('follows a moving handle frame after frame (no drift)', () => {
    const { root, get } = arm();
    const ik = new BottomHandIk(root, get, 'r');
    for (let i = 0; i < 30; i++) {
      const t = i / 30, target = new THREE.Vector3(0.05 + 0.1 * Math.sin(t * 6), 0.9 + 0.2 * t, 0.3 + 0.05 * Math.cos(t * 4));
      expect(ik.solve(target)).toBeLessThan(GRIP_TOLERANCE);
    }
  });
});
