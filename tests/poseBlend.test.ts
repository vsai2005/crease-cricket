import { describe, expect, it } from 'vitest';
import { PoseBlend } from '../apps/web/src/render/poseBlend';
import { characterRig } from './characterRigFixture';

describe('sampled pose crossfade', () => {
  it('blends from the displayed pose on clip changes, including an interrupted reset to stance', () => {
    const rig = characterRig('batter'), pelvis = rig.b('pelvis');
    const blend = new PoseBlend(rig);
    const frame = (source: string, x: number) => {
      pelvis.position.x = x;
      blend.apply(source, 0.04);
      return pelvis.position.x;
    };
    expect(frame('Stance', 0)).toBe(0);
    expect(frame('straight', 0.2)).toBe(0);
    expect(frame('straight', 0.2)).toBeGreaterThan(0);
    const mid = frame('straight', 0.2);
    expect(mid).toBeCloseTo(0.1);
    expect(frame('Stance', 0)).toBe(mid);
    expect(frame('Stance', 0)).toBeLessThan(mid);
    frame('Stance', 0);
    frame('Stance', 0);
    expect(frame('Stance', 0)).toBe(0);
  });
});
