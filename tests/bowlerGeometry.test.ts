import { describe, expect, it } from 'vitest';
import { BOWLERS, bowlerSideX, chooseDelivery, releasePoint, RELEASE_BEHIND_FOOT, type BowlerProfile } from '../packages/cricket/bowling';
import { BOWLER_CREASE_Z } from '../packages/cricket/config';
import { makeRunners } from '../packages/cricket/running';

// Playability V4 regression: right-arm over released on the leg side (x -0.20), the drawn bowler ran through the
// non-striker's stumps, and the hand 0.35 m ahead of the crease put the drawn front foot 0.6 m over the line.
const variants: BowlerProfile[] = [];
for (const b of Object.values(BOWLERS)) for (const arm of ['right', 'left'] as const) for (const side of ['over', 'around'] as const) variants.push({ ...b, arm, side });

describe('bowler geometry', () => {
  it('right-arm over runs in and releases on the off side (+x), around on the leg side; left-arm mirrors', () => {
    expect(bowlerSideX({ arm: 'right', side: 'over' })).toBe(1);
    expect(bowlerSideX({ arm: 'right', side: 'around' })).toBe(-1);
    expect(bowlerSideX({ arm: 'left', side: 'over' })).toBe(-1);
    expect(bowlerSideX({ arm: 'left', side: 'around' })).toBe(1);
    for (const b of variants) for (const crease of ['close', 'normal', 'wide'] as const) for (const j of [-1, 0, 1]) {
      const r = releasePoint(b, crease, j, j), side = bowlerSideX(b), armX = b.arm === 'right' ? 1 : -1;
      expect(Math.sign(r.x)).toBe(side); // the hand is on the bowler's side of the stumps
      const bodyX = r.x + 0.25 * armX; // the body is 0.25 m to the bowling hand's left (right-armer)
      expect(bodyX * side).toBeGreaterThanOrEqual(0.4); // clear of the stumps (half-width 0.114 m + the body)
      expect(Math.abs(r.x)).toBeLessThanOrEqual(1.32); // inside the return crease
      if (b.side === 'over') expect(Math.abs(r.x)).toBeLessThan(Math.abs(bodyX)); // over: arm next to the stumps
    }
  });
  it('the front foot lands legally unless the bowler oversteps, and the hand stays consistent with it', () => {
    let seed = 7; const random = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    let legal = 0, noBalls = 0;
    for (let i = 0; i < 4000; i++) {
      const b = variants[i % variants.length];
      const d = chooseDelivery({ hand: i % 2 ? 'left' : 'right', difficulty: 'club', bowler: b, history: [], score: 0, wickets: 0, ballsRemaining: 6, target: 18, wear: 0, pitchKind: 'hard' }, random);
      expect(d.release.z).toBeCloseTo(d.frontFootZ - RELEASE_BEHIND_FOOT, 9);
      const heel = d.frontFootZ - 0.15;
      if (heel <= BOWLER_CREASE_Z) legal++; else noBalls++;
      // Either clearly legal (heel at least 5 cm behind the line) or a clear overstep: nothing on the line by accident.
      const past = d.frontFootZ - BOWLER_CREASE_Z;
      expect(past <= 0.1 + 1e-9 || past >= 0.17 - 1e-9).toBe(true);
    }
    expect(noBalls / (legal + noBalls)).toBeLessThan(0.03);
  });
  it('the non-striker stands on the other side of the stumps from the bowler, clear of the striker\'s lane', () => {
    for (const hand of ['right', 'left'] as const) for (const side of [1, -1] as const) {
      const [striker, non] = makeRunners(hand, side);
      expect(Math.sign(non.x)).toBe(-side);
      expect(Math.abs(non.x)).toBeGreaterThanOrEqual(1);
      if (Math.sign(striker.x) === Math.sign(non.x)) expect(Math.abs(non.x - striker.x)).toBeGreaterThanOrEqual(0.8);
    }
  });
});
