import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { BallStreak, HEAD_ALPHA, STREAK_SPEED_MIN, streakFor, TRAIL_MAX_LENGTH } from '../apps/web/src/render/ballStreak';

describe('ball trail (Graphics V2, plan part 2)', () => {
  const camera = new THREE.PerspectiveCamera(45, 2, 0.1, 500);
  camera.position.set(0, 3, 15); camera.lookAt(0, 0, 0); camera.updateMatrixWorld();

  it('appears only above the speed threshold', () => {
    expect(streakFor(STREAK_SPEED_MIN - 1).opacity).toBe(0);
    expect(streakFor(STREAK_SPEED_MIN + 6).opacity).toBe(1);
  });

  it('follows the ball, fades to zero at the tail, never longer than the cap, and ignores a cut', () => {
    const s = new BallStreak(0.036), p = new THREE.Vector3(0, 1, -10);
    for (let i = 0; i < 12; i++) { s.update(p, 1 / 30, true, camera, 2); p.z += 1.3; } // 39 m/s at 30 fps
    expect(s.mesh.visible).toBe(true);
    const pos = s.mesh.geometry.attributes.position.array as Float32Array, alpha = s.mesh.geometry.attributes.alpha.array as Float32Array;
    expect(alpha[0]).toBeCloseTo(HEAD_ALPHA);
    expect(Math.max(...Array.from(alpha).slice(-2))).toBe(0);
    const zs = Array.from({ length: pos.length / 3 }, (_, i) => pos[3 * i + 2]);
    expect(Math.max(...zs) - Math.min(...zs)).toBeLessThanOrEqual(TRAIL_MAX_LENGTH + 1.4);
    p.z += 30; s.update(p, 1 / 30, true, camera, 2);
    expect(s.mesh.visible).toBe(false);
  });
});
