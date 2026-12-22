import { describe, expect, it } from 'vitest';
import { currentOver, DEFAULT_OVERS, MATCH_OVERS, matchTarget, overTotals, splitOvers } from '../apps/web/src/matchLength';
import { CricketGame } from '../packages/cricket';

const ball = (runs = 1, over: { wicket?: boolean; legal?: boolean } = {}) => ({ runs, wicket: false, legal: true, ...over });

describe('match length', () => {
  it('is ten overs unless the player picks another', () => {
    expect(DEFAULT_OVERS).toBe(10);
    expect(MATCH_OVERS).toEqual([1, 5, 10]);
  });

  it('asks for more in longer matches and on harder levels, but fewer an over in longer ones', () => {
    // Deliberate change (2026-12-23): 18, 24 and 30 before. Simulated players of each level score 12 to 17 in an over.
    expect((['practice', 'club', 'pro'] as const).map(d => matchTarget(1, d, 'bat'))).toEqual([10, 15, 18]);
    for (const n of MATCH_OVERS) for (const role of ['bat', 'bowl'] as const) {
      expect(matchTarget(n, 'club', role)).toBeGreaterThan(matchTarget(n, 'practice', role));
      expect(matchTarget(n, 'pro', role)).toBeGreaterThan(matchTarget(n, 'club', role));
      expect(matchTarget(n, 'club', 'bowl')).toBeLessThan(matchTarget(n, 'club', 'bat')); // the computer scores slower
    }
    for (const role of ['bat', 'bowl'] as const) for (const d of ['practice', 'club', 'pro'] as const) {
      const [one, five, ten] = MATCH_OVERS.map(n => matchTarget(n, d, role));
      expect(five).toBeGreaterThan(one); expect(ten).toBeGreaterThan(five);
      expect(five / 5).toBeLessThan(one); expect(ten / 10).toBeLessThan(five / 5 + 0.01);
    }
  });

  it('shows only the balls of the over in progress', () => {
    expect(currentOver([])).toEqual({ balls: [], left: 6 });
    const six = Array.from({ length: 6 }, () => ball());
    expect(currentOver(six)).toMatchObject({ left: 0 });
    const next = currentOver([...six, ball(4)]);
    expect(next.balls.map(b => b.runs)).toEqual([4]);
    expect(next.left).toBe(5);
  });

  it('counts a wide in its over without using up a ball', () => {
    const history = [ball(), ball(1, { legal: false }), ...Array.from({ length: 5 }, () => ball(2)), ball(6, { wicket: false }), ball(0, { wicket: true })];
    expect(splitOvers(history).map(o => o.length)).toEqual([7, 2]);
    expect(overTotals(history)).toEqual([{ runs: 12, wickets: 0 }, { runs: 6, wickets: 1 }]);
    expect(currentOver(history).left).toBe(4);
  });

  it('plays sixty legal balls in the engine and then ends', () => {
    const g = new CricketGame({ seed: 11, difficulty: 'practice', overs: 10, target: 0 });
    for (let n = 0; n < 120 && g.getSnapshot().phase !== 'complete'; n++) {
      g.start();
      for (let i = 0; i < 60 * 40 && !['ready', 'complete'].includes(g.getSnapshot().phase); i++) g.update(1 / 60);
    }
    const s = g.getSnapshot();
    expect(s.phase).toBe('complete');
    expect(s.wickets === 10 || s.balls === 60).toBe(true);
    expect(s.balls).toBeGreaterThan(6);
  }, 60_000);
});
