import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { BallStreak, STREAK_SPEED_MIN, streakFor } from '../apps/web/src/render/ballStreak';

describe('ball streak (Graphics V3 step 8)', () => {
  it('appears only above the speed threshold and grows with speed, capped', () => {
    expect(streakFor(STREAK_SPEED_MIN - 1).opacity).toBe(0);
    expect(streakFor(30).length).toBeGreaterThan(streakFor(20).length);
    expect(streakFor(200).length).toBeLessThanOrEqual(2.2);
  });

  it('trails behind the motion and ignores a cut (teleport)', () => {
    const s = new BallStreak(0.036), p = new THREE.Vector3(0, 1, -5);
    s.update(p, 1 / 60, true); p.z += 0.6; s.update(p, 1 / 60, true); // 36 m/s toward +z
    expect(s.mesh.visible).toBe(true);
    expect(s.mesh.material.uniforms.tail.value.z).toBeLessThan(p.z);
    p.z += 30; s.update(p, 1 / 60, true);
    expect(s.mesh.visible).toBe(false);
  });
});
