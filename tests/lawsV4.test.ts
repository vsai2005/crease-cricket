import { describe, expect, it } from 'vitest';
import { boundaryDecision } from '../packages/cricket/index';
import { BAIL_OFF, wicketDownFromPoses, type BodyPose } from '../packages/cricket/jolt';
import { BAIL_X, BAIL_Y, STUMP_SPACING, WICKET_HEIGHT, WICKET_Z } from '../packages/cricket/config';

const level = { x: 0, y: 0, z: 0, w: 1 };
const tiltX = (deg: number) => ({ x: Math.sin(deg * Math.PI / 360), y: 0, z: 0, w: Math.cos(deg * Math.PI / 360) });
function wicket(): { stumps: BodyPose[]; bails: BodyPose[] } {
  return {
    stumps: [-1, 0, 1].map(i => ({ position: { x: i * STUMP_SPACING, y: WICKET_HEIGHT / 2, z: WICKET_Z }, rotation: { ...level } })),
    bails: [-1, 1].map(s => ({ position: { x: s * BAIL_X, y: BAIL_Y, z: WICKET_Z }, rotation: { ...level } })),
  };
}

describe('Law 29: when the wicket is down (physics plan step 7)', () => {
  it('stays up when untouched, a bail jumps in its grooves, or is still in the air above the stumps', () => {
    expect(wicketDownFromPoses(wicket(), WICKET_Z)).toBe(false);
    const jumped = wicket(); jumped.bails[0].position.y += 0.03; jumped.bails[0].position.z += 0.02;
    expect(wicketDownFromPoses(jumped, WICKET_Z)).toBe(false);
  });

  it('is down once a bail is completely off the top, or a stump is out of the ground', () => {
    const fell = wicket(); fell.bails[1].position = { x: 0.2, y: 0.3, z: WICKET_Z + 0.1 };
    expect(wicketDownFromPoses(fell, WICKET_Z)).toBe(true);
    const slid = wicket(); slid.bails[0].position.z += BAIL_OFF + 0.01;
    expect(wicketDownFromPoses(slid, WICKET_Z)).toBe(true);
    const leaning = wicket(); leaning.stumps[2].rotation = tiltX(30);
    expect(wicketDownFromPoses(leaning, WICKET_Z)).toBe(true);
    const nudged = wicket(); nudged.stumps[1].rotation = tiltX(8);
    expect(wicketDownFromPoses(nudged, WICKET_Z)).toBe(false);
    const uprooted = wicket(); uprooted.stumps[0].position.z += 0.08;
    expect(wicketDownFromPoses(uprooted, WICKET_Z)).toBe(true);
  });
});

describe('Law 19: six or four (physics plan step 7)', () => {
  const base = { touched: false, beyond: false, overRope: false, airborne: false, firstLanding: false, landed: false };
  it('waits while a hit is over the rope line in the air, then gives six where it first lands beyond', () => {
    const over = boundaryDecision({ ...base, beyond: true, airborne: true });
    expect(over).toEqual({ award: 0, overRope: true });
    expect(boundaryDecision({ ...base, beyond: true, overRope: true, airborne: true })).toEqual({ award: 0, overRope: true });
    expect(boundaryDecision({ ...base, beyond: true, overRope: true, landed: true, firstLanding: true })).toEqual({ award: 6, overRope: false });
  });

  it('counts touching the rope (or boards beyond it) as beyond: six on the full, four after a bounce', () => {
    expect(boundaryDecision({ ...base, touched: true, airborne: true }).award).toBe(6);
    expect(boundaryDecision({ ...base, touched: true, landed: true }).award).toBe(4);
    expect(boundaryDecision({ ...base, touched: true, overRope: true, landed: true, firstLanding: true }).award).toBe(6);
  });

  it('plays on when a hit over the rope line comes back and lands inside; four if it then reaches the rope', () => {
    expect(boundaryDecision({ ...base, overRope: true, landed: true, firstLanding: true })).toEqual({ award: 0, overRope: false });
    expect(boundaryDecision({ ...base, beyond: true, landed: true }).award).toBe(4);
    expect(boundaryDecision(base)).toEqual({ award: 0, overRope: false });
  });
});
