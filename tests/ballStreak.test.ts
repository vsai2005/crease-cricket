import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { BallStreak, HEAD_ALPHA, STREAK_SPEED_MIN, streakFor, TRAIL_MAX_LENGTH, TRAIL_STEP } from '../apps/web/src/render/ballStreak';
import { NO_SHADOW_PROPS } from '../apps/web/src/stadiumLighting';

describe('ball trail (Graphics V2, plan part 2)', () => {
  const camera = new THREE.PerspectiveCamera(45, 2, 0.1, 500);
  camera.position.set(0, 3, 15); camera.lookAt(0, 0, 0); camera.updateMatrixWorld();

  it('appears only above the speed threshold', () => {
    expect(streakFor(STREAK_SPEED_MIN - 1).opacity).toBe(0);
    expect(streakFor(STREAK_SPEED_MIN + 6).opacity).toBe(1);
  });

  it('is only a hint in a close-up', () => {
    const shown = (strength?: number) => { const s = new BallStreak(.036), p = new THREE.Vector3(0, 1, -10); for (let i = 0; i < 8; i++) { s.update(p, 1 / 30, true, camera, 1, strength); p.z += 1.3; } return s.mesh.material.uniforms.opacity.value as number; };
    expect(shown()).toBe(1); expect(shown(.3)).toBeCloseTo(.3, 5);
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

  it('casts no shadow: it is not a thing on the ground', () => { expect(new BallStreak(0.036).mesh.name).toMatch(NO_SHADOW_PROPS); });

  it('is as long whatever the frame rate, and strong for most of its length', () => {
    const lengths = [30, 60, 120].map(fps => {
      const s = new BallStreak(0.036), p = new THREE.Vector3(0, 1, -10);
      for (let i = 0; i <= fps * .5; i++) { s.update(p, 1 / fps, true, camera, 2); p.z += 20 / fps; } // half a second at 20 m/s
      const pos = s.mesh.geometry.attributes.position.array as Float32Array, alpha = s.mesh.geometry.attributes.alpha.array as Float32Array;
      const zs = Array.from({ length: pos.length / 3 }, (_, i) => pos[3 * i + 2]), head = Math.max(...zs), long = head - Math.min(...zs);
      expect(Array.from(alpha).filter((_, i) => head - zs[i] < long / 2 && alpha[i] < HEAD_ALPHA * .7)).toEqual([]);
      return long;
    });
    for (const l of lengths) { expect(l).toBeGreaterThan(9); expect(Math.abs(l - lengths[0])).toBeLessThan(TRAIL_STEP * 2); }
  });
});
