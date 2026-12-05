import { describe, expect, it } from 'vitest';
import { BAT_GEOMETRY } from '../packages/cricket/livebat';
import type { Shot } from '../packages/cricket/shots';
import { classicImpact } from '../packages/cricket/stroke';

const bands = [
  ['straight', 0.25, 1.05],
  ['cover', 0.25, 1.05],
  ['loft', 0.2, 0.5],
  ['defend', 0.25, 1.05],
  ['pull', 0.7, 1.6],
  ['sweep', 0.1, 0.6],
] as const satisfies ReadonlyArray<readonly [Shot, number, number]>;
const heights = Array.from({ length: 35 }, (_, i) => (10 + 5 * i) / 100);
const qualityRank = { miss: 0, edge: 1, good: 2, perfect: 3 };

function impactAt(shot: Shot, y: number) {
  return classicImpact(shot, 'perfect', 0.8, 0, 'right', {
    position: { x: 0, y, z: 8.4 }, velocity: { x: 0, y: -1, z: 25 }, spin: { x: 0, y: 0, z: 0 },
  }, 0);
}

describe('keyboard stroke height bands', () => {
  it.each(bands)('%s middles perfectly timed balls from %s to %s m and degrades outside', (shot, min, max) => {
    let previousRank = qualityRank.miss;
    for (const y of heights) {
      const { along, region, quality } = impactAt(shot, y);
      const rank = qualityRank[quality];
      const atHeight = `${shot} at ${y.toFixed(2)} m`;
      if (y >= min && y <= max) {
        expect(quality, atHeight).toBe('perfect');
        expect(region, atHeight).toBe('sweet-spot');
        expect(along, atHeight).toBe(BAT_GEOMETRY.sweetCentre);
      } else {
        expect(rank, atHeight).toBeLessThanOrEqual(qualityRank.perfect);
        if (y < min) expect(rank, atHeight).toBeGreaterThanOrEqual(previousRank);
        if (y > max) expect(rank, atHeight).toBeLessThanOrEqual(previousRank);
        // Well outside the band the contact is off the middle (the label follows the impact physics, not a cut-off).
        if (Math.max(min - y, y - max) > 0.15 + 1e-9) expect(quality, atHeight).not.toBe('perfect');
      }
      previousRank = rank;
    }
  });

  it.each(['straight', 'cover', 'defend'] as const)('%s uses the blade above and below the height band', shot => {
    expect(impactAt(shot, 0.1)).toMatchObject({ quality: 'good', region: 'lower-blade' });
    expect(impactAt(shot, 1.2)).toMatchObject({ quality: 'good', region: 'upper-blade' });
  });

  it.each([
    ['pull', 0.6, 0.55, 'inside-edge'],
    ['pull', 1.7, 1.75, 'outside-edge'],
    ['sweep', 0.7, 0.75, 'outside-edge'],
  ] as const)('%s tolerates %s m and edges at %s m', (shot, tolerated, edgeHeight, region) => {
    expect(impactAt(shot, tolerated)).toMatchObject({ quality: 'perfect', region: 'sweet-spot' });
    expect(impactAt(shot, edgeHeight)).toMatchObject({ quality: 'edge', region });
  });
});
