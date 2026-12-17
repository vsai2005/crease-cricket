import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { BounceDetector, BounceMark, PUFF_LIFE, SCUFF_LIFE } from '../apps/web/src/render/bounceMark';

describe('bounce mark (Graphics V2, plan part 2)', () => {
  it('detects the frame after the lowest point near the ground, once, and ignores frozen frames', () => {
    const d = new BounceDetector(), hits: number[] = [];
    [2, 1.4, .8, .2, .2, .4, .9, 1.2].forEach((y, i) => { if (d.step(y, true)) hits.push(i); });
    expect(hits).toEqual([5]);
    const high = new BounceDetector();
    expect([3, 2, 1.5, 2].some(y => high.step(y, true))).toBe(false); // the lowest point is well above the pitch
  });
  it('shows the puff briefly and the scuff longer, then nothing', () => {
    const m = new BounceMark();
    m.trigger(new THREE.Vector3(0.2, 0, 3)); m.update(0.05);
    expect(m.group.children.every(c => c.visible)).toBe(true);
    m.update(PUFF_LIFE); expect(m.group.getObjectByName('BouncePuff')!.visible).toBe(false);
    expect(m.group.getObjectByName('BounceScuff')!.visible).toBe(true);
    m.update(SCUFF_LIFE); expect(m.group.getObjectByName('BounceScuff')!.visible).toBe(false);
  });
});
