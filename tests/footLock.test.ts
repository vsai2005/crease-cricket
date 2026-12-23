import { Bone, Group, Quaternion, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { FootLock } from '../apps/web/src/render/footLock';

function leg() {
  const root = new Group(), thigh = new Bone(), calf = new Bone(), foot = new Bone();
  root.add(thigh); thigh.add(calf); calf.add(foot);
  thigh.position.y = 0.83;
  calf.position.set(0, -0.36, 0.18);
  foot.position.set(0, -0.37, -0.18);
  const lock = new FootLock(thigh, calf, foot, new Vector3(0, 0, 1));
  const ankle = () => foot.getWorldPosition(new Vector3());
  const rotation = () => foot.getWorldQuaternion(new Quaternion());
  return { root, thigh, calf, foot, lock, ankle, rotation };
}

describe('foot planting', () => {
  it('holds the ankle within 1 cm as the root moves 10 cm and leaves the shoe rotation alone', () => {
    const { root, thigh, calf, lock, ankle, rotation } = leg();
    const anchor = ankle(), shoe = rotation();
    for (let i = 0; i < 10; i++) lock.update(0.01, 0.1);
    for (let i = 1; i <= 10; i++) {
      lock.restore();
      root.position.x = i * 0.01;
      expect(lock.update(0.01, 0.1)).toBe(true);
      expect(ankle().distanceTo(anchor)).toBeLessThan(0.01);
      expect(rotation().angleTo(shoe)).toBeLessThan(1e-6);
      expect(calf.getWorldPosition(new Vector3()).z).toBeGreaterThan(thigh.getWorldPosition(new Vector3()).z);
    }
  });

  it('follows the clip in the air and eases out of a plant on lift-off', () => {
    const { root, calf, lock, ankle } = leg();
    for (let i = 0; i < 10; i++) lock.update(0.01, 0.1);
    for (let i = 0; i <= 8; i++) {
      lock.restore();
      calf.position.y = -0.26;
      root.position.x = i * 0.01;
      const sample = ankle();
      const corrected = lock.update(0.01, 0.1);
      if (i === 0) {
        expect(corrected).toBe(true);
        expect(ankle().y).toBeGreaterThan(0.1);
        expect(ankle().y).toBeLessThan(sample.y);
      }
      if (i === 8) expect(ankle().distanceTo(sample)).toBeLessThan(1e-6);
    }
  });

  it('never drops a planted foot back in one frame when the body has moved on',()=>{
    const {root,lock,ankle}=leg();
    for(let i=0;i<12;i++)lock.update(1/60,.1);
    let last=ankle(),worst=0;
    for(let i=1;i<=40;i++){
      lock.restore();
      root.position.x=Math.min(.3,i*.015); // walking off slowly: the lock holds for 18 cm, then lets go
      lock.update(1/60,.1);
      worst=Math.max(worst,ankle().distanceTo(last));last=ankle();
    }
    expect(worst).toBeLessThan(.05);
    expect(last.distanceTo(new Vector3(.3,ankle().y,ankle().z))).toBeLessThan(.02);
  });

  it('releases the old anchor during a running step without pulling the ankle back',()=>{
    const {root,lock,ankle}=leg();
    for(let i=0;i<12;i++)lock.update(1/60,.1);
    lock.restore();
    root.position.z=.24;
    const sample=ankle();
    lock.update(1/60,.1,false);
    expect(ankle().distanceTo(sample)).toBeLessThan(1e-6);
  });

  it('tracks a nearly straight leg without switching the bend plane',()=>{
    const {calf,foot,lock,ankle}=leg();
    let previous:Vector3|undefined;
    for(let i=-12;i<=12;i++){
      lock.restore();
      calf.position.set(0,-.403,i*.0002);
      foot.position.set(0,-.41,-i*.0002);
      const target=ankle();
      target.y+=.008;
      lock.pin(target,1);
      const knee=calf.getWorldPosition(new Vector3());
      if(previous)expect(knee.distanceTo(previous)).toBeLessThan(.005);
      previous=knee;
    }
  });

  it('does not acquire a low foot already moving across the ground', () => {
    const { root, lock, ankle } = leg();
    for (let i = 0; i < 10; i++) {
      root.position.x = i * 0.01;
      const sample = ankle();
      expect(lock.update(0.01, 0.1)).toBe(false);
      expect(ankle().distanceTo(sample)).toBe(0);
    }
  });
});
