import { describe, expect, it } from 'vitest';
import { CricketGame } from '../packages/cricket';

// Round 3 running cue: the risk level must agree with what then happens to batters who run on it.
describe('run-risk cue', () => {
  it('is null when no run is possible, and DANGER runs end in more run-outs than SAFE ones', () => {
    const g0 = new CricketGame({ seed: 1, difficulty: 'club' }); g0.start();
    expect(g0.runRisk()).toBeNull(); // still bowling
    const tally = { safe: { n: 0, out: 0 }, risky: { n: 0, out: 0 }, danger: { n: 0, out: 0 } };
    for (let k = 0; k < 80; k++) {
      const g = new CricketGame({ seed: 9500 + k, difficulty: 'club', autoRun: false }); g.start();
      let s = g.getSnapshot();
      while (s.time < s.contactTime - 1e-9 && s.phase === 'bowling') { g.update(Math.min(1 / 240, s.contactTime - s.time)); s = g.getSnapshot(); }
      g.swing('straight', 0.6, 0, { angleDeg: ((k * 37) % 120) - 60, elevDeg: 2, speed: 12 + (k % 5) * 2 });
      for (let i = 0; i < 60; i++) g.update(1 / 120); // ~0.5 s after contact: the call
      const risk = g.runRisk();
      if (!risk) continue;
      g.callRun('run');
      for (let i = 0; i < 120 * 20 && !g.getSnapshot().lastResult; i++) g.update(1 / 120);
      const t = tally[risk.level]; t.n++; if (g.getSnapshot().lastResult?.dismissal === 'run-out') t.out++;
    }
    const rate = (t: { n: number; out: number }) => (t.n ? t.out / t.n : 0);
    expect(tally.safe.n + tally.risky.n + tally.danger.n).toBeGreaterThan(30);
    expect(rate(tally.safe)).toBeLessThanOrEqual(0.1);
    if (tally.danger.n >= 5) expect(rate(tally.danger)).toBeGreaterThan(rate(tally.safe));
  }, 120_000);
});

import { DIVE_REACH, stepRunner, makeRunners, type Runner } from '../packages/cricket/running';
describe('diving for the crease (round 3)', () => {
  it('a diving batter grounds the bat ~0.7 m further near the crease', () => {
    const [r] = makeRunners('right');
    const run = (dive: boolean): Runner => { const x: Runner = { ...r, target: 'bowler', state: 'running', z: -7.2, v: -6.5, diving: dive }; stepRunner(x, 1 / 120); return x; };
    expect(Math.abs(run(true).ground - run(false).ground)).toBeCloseTo(DIVE_REACH, 1);
  });
});
