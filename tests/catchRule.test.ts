import { describe, expect, it } from 'vitest';
import { CricketGame, type Shot } from '../packages/cricket';

/**
 * Regression: a throw resets the ball's bounce count, and the catch test only compared bounces, so a throw taken on the
 * full by the bowler or keeper counted as a catch of the original stroke (the batter was given out caught seconds after
 * hitting a ball that had bounced). A catch needs the ball to be unbounced and never yet held since it left the bat.
 */
describe('caught: only a struck ball that never touched the ground nor was held', () => {
  it('no catch dismissal follows a bounce or a throw (keyboard strokes over 160 seeded balls)', () => {
    const shots: Shot[] = ['straight', 'cover', 'pull', 'loft'];
    let catches = 0, throwsSeen = 0;
    for (let seed = 1; seed <= 160; seed++) {
      const g = new CricketGame({ seed, difficulty: 'club' }); g.start();
      const c = g.getSnapshot().contactTime;
      while (g.getSnapshot().time < c - 0.005 - (seed % 4) * 0.035) g.update(1 / 120);
      g.swing(shots[seed % shots.length], 0.8);
      for (let i = 0; i < 2400 && g.getSnapshot().phase !== 'result'; i++) g.update(1 / 120);
      const s = g.getSnapshot(), ev = s.events ?? [];
      throwsSeen += ev.some(e => e.type === 'throw') ? 1 : 0;
      if (s.lastResult?.dismissal !== 'caught') continue;
      catches++;
      const bat = ev.findIndex(e => e.type === 'bat'), caught = ev.findIndex(e => e.type === 'catch');
      expect(bat, `seed ${seed}: caught without a bat contact`).toBeGreaterThanOrEqual(0);
      const between = ev.slice(bat + 1, caught).map(e => e.type);
      expect(between, `seed ${seed}: ball grounded or thrown before the catch`).not.toContain('bounce');
      expect(between, `seed ${seed}`).not.toContain('throw');
      expect(between, `seed ${seed}`).not.toContain('collect');
    }
    expect(catches, 'the scenario must include genuine catches').toBeGreaterThan(5);
    expect(throwsSeen, 'and throws').toBeGreaterThan(10);
  }, 30000);
});
