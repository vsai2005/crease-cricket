import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { BounceDetector, BounceMark, SCUFF_LIFE } from '../apps/web/src/render/bounceMark';

describe('bounce mark (Graphics V2, plan part 2)', () => {
  it('detects the frame after the lowest point near the ground, once, and ignores frozen frames', () => {
    const d = new BounceDetector(), hits: number[] = [];
    [2, 1.4, .8, .2, .2, .4, .9, 1.2].forEach((y, i) => { if (d.step(y, true)) hits.push(i); });
    expect(hits).toEqual([5]);
    const high = new BounceDetector();
    expect([3, 2, 1.5, 2].some(y => high.step(y, true))).toBe(false); // the lowest point is well above the pitch
  });
  it('leaves a scuff that fades, then nothing', () => {
    const m = new BounceMark(), scuff = m.group.getObjectByName('BounceScuff') as THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
    m.update(.1); expect(scuff.visible).toBe(false);
    m.trigger(new THREE.Vector3(0.2, 0, 3)); m.update(0.05);
    expect(scuff.visible).toBe(true); expect(scuff.position.toArray()).toEqual([.2, .006, 3]);
    const fresh = scuff.material.opacity; m.update(SCUFF_LIFE * .8); expect(scuff.material.opacity).toBeLessThan(fresh);
    m.update(SCUFF_LIFE); m.update(.1); expect(scuff.visible).toBe(false);
  });
});
