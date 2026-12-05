import { describe, expect, it } from 'vitest';
import { cameraHint } from '../apps/web/src/missReason';

describe('camera miss reasons', () => {
  it('names the problem the player can fix', () => {
    expect(cameraHint({ kind: 'left', reject: null, outOfReach: false })).toMatch(/No swing seen/);
    expect(cameraHint({ kind: 'left', reject: { reason: 'early', timing: -0.82 }, outOfReach: false })).toMatch(/Too early by 0\.8 s/);
    expect(cameraHint({ kind: 'late', reject: { reason: 'late', timing: 0.5 }, outOfReach: false })).toMatch(/Too late by 0\.5 s/);
    expect(cameraHint({ kind: 'miss', reject: null, outOfReach: true })).toMatch(/Out of reach/);
    expect(cameraHint({ kind: 'tracking-lost', reject: null, outOfReach: false })).toMatch(/hands in view/);
  });
  it('says nothing after a hit or a block', () => {
    expect(cameraHint({ kind: 'perfect', reject: null, outOfReach: false })).toBeNull();
    expect(cameraHint({ kind: 'defended', reject: null, outOfReach: false })).toBeNull();
  });
});
