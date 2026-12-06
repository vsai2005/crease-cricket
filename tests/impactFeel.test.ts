import { describe, expect, it } from 'vitest';
import { impactFeel, shudder } from '../apps/web/src/impactFeel';

describe('impact feel', () => {
  it('a middled hit stops briefly (<= 120 ms) and kicks harder the harder it is hit', () => {
    const soft = impactFeel('good', 15), hard = impactFeel('perfect', 44);
    expect(hard.stopMs).toBeLessThanOrEqual(120); expect(soft.stopMs).toBeGreaterThanOrEqual(45);
    expect(hard.kickPx).toBeGreaterThan(soft.kickPx); expect(hard.stopMs).toBeGreaterThan(soft.stopMs);
  });
  it('an edge does not stop the game but shudders the bat', () => {
    const e = impactFeel('edge', 20);
    expect(e.stopMs).toBe(0); expect(e.shudder).toBe(true);
  });
  it('the shudder decays to nothing', () => {
    expect(shudder(-0.1)).toBe(0); expect(shudder(0.2)).toBe(0);
    expect(Math.abs(shudder(0.009))).toBeGreaterThan(0.005);
  });
});
