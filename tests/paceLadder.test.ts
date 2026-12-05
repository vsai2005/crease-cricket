import { describe, expect, it } from 'vitest';
import { climb, LADDER_START, MAX_STEP } from '../apps/web/src/paceLadder';

const run = (vs: string[]) => vs.reduce(climb, LADDER_START);
describe('pace ladder (camera Easy)', () => {
  it('steps up after 3 good hits in a row', () => {
    expect(run(['perfect', 'clean']).step).toBe(0);
    expect(run(['perfect', 'clean', 'clean']).step).toBe(1);
  });
  it('a miss breaks the run; 2 misses in a row step back down, never below the start', () => {
    expect(run(['clean', 'clean', 'miss', 'clean']).step).toBe(0);
    expect(run(['clean', 'clean', 'clean', 'miss', 'late']).step).toBe(0);
    expect(run(['miss', 'miss', 'miss']).step).toBe(0);
  });
  it('caps at MAX_STEP; leaves and blocks change nothing', () => {
    expect(run(Array(12).fill('perfect')).step).toBe(MAX_STEP);
    expect(run(['clean', 'clean', 'left', 'defended', 'clean']).step).toBe(1);
  });
});
