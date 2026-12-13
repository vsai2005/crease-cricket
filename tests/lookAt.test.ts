import { Bone, Euler, Group, MathUtils, Quaternion, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { HeadLookAt } from '../apps/web/src/render/lookAt';

function headRig() {
  const torso = new Group(), neck = new Bone(), head = new Bone();
  torso.add(neck); neck.add(head);
  const look = new HeadLookAt(neck, head, new Quaternion(), new Quaternion(), new Quaternion());
  const step = (target: Vector3 | null, dt: number) => { look.restore(); look.update(target, dt); };
  const angles = (bone = head) => new Euler().setFromQuaternion(bone.getWorldQuaternion(new Quaternion()), 'YXZ');
  return { torso, neck, head, step, angles };
}

const radians = MathUtils.degToRad;

describe('head tracking', () => {
  it.each([1, -1])('clamps yaw and pitch on side %s and shares the turn with the neck', side => {
    const { neck, step, angles } = headRig();
    const target = new Vector3(side, 8 * side, -1);
    for (let i = 0; i < 60; i++) step(target, 1 / 60);
    expect(angles().y).toBeCloseTo(radians(70 * side), 5);
    expect(angles().x).toBeCloseTo(radians(-35 * side), 5);
    expect(angles(neck).y).toBeCloseTo(radians(28 * side), 5);
    expect(angles(neck).x).toBeCloseTo(radians(-14 * side), 5);
  });

  it('turns smoothly in about 150 ms and settles without overshooting', () => {
    const { step, angles } = headRig();
    const target = new Vector3(1, 0, 1);
    step(target, 0.015);
    expect(angles().y).toBeGreaterThan(0);
    expect(angles().y).toBeLessThan(radians(10));
    for (let i = 1; i < 10; i++) {
      const last = angles().y;
      step(target, 0.015);
      expect(angles().y).toBeGreaterThan(last);
      expect(angles().y).toBeLessThan(radians(45));
    }
    expect(angles().y).toBeGreaterThan(radians(36));
    for (let time = 0; time < 0.5; time += 0.015) step(target, 0.015);
    expect(angles().y).toBeCloseTo(radians(45), 5);
    step(null, 0.015);
    expect(angles().y).toBeGreaterThan(radians(35));
    for (let time = 0; time < 0.5; time += 0.015) step(null, 0.015);
    expect(angles().y).toBeCloseTo(0, 5);
  });

  it('uses the actor facing to convert a world-space target', () => {
    const { torso, head, step } = headRig();
    torso.position.x = 3;
    torso.rotation.y = -Math.PI / 2;
    for (let i = 0; i < 60; i++) step(new Vector3(2, 0, 1), 1 / 60);
    const forward = new Vector3(0, 0, 1).applyQuaternion(head.getWorldQuaternion(new Quaternion()));
    expect(forward.distanceTo(new Vector3(-1, 0, 1).normalize())).toBeLessThan(1e-5);
  });
});
