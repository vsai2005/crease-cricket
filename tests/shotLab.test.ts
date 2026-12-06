import { describe, expect, it } from 'vitest';
import { CricketGame } from '../packages/cricket';
import { guideShape } from '../apps/web/src/swingShape';

/**
 * Physics V2 shot lab: many Beginner deliveries with varied swings (direction, lift, speed, timing +-0.25 s) through the
 * full engine. Guards the overall feel: a beginner hits most balls into the field, gets out rarely, never LBW from an
 * on-time swing, and scores a few boundaries.
 */
function lab(n: number, seed0: number) {
  let seed = seed0; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const tally: Record<string, number> = {}; let runs = 0;
  for (let k = 0; k < n; k++) {
    const g = new CricketGame({ seed: 100 + k, difficulty: 'practice', batControl: 'live', swingAssist: true, autoHit: true, timingScale: 1.5, startPace: 'crawl', readablePace: true });
    g.start();
    let s = g.getSnapshot();
    const off = (rnd() - 0.5) * 0.5;
    const shape = guideShape({ angleDeg: (rnd() - 0.5) * 160, elevDeg: rnd() * 30 - 4, speed: 10 + rnd() * 20 }, 'beginner');
    while (s.time < s.contactTime + off && s.phase === 'bowling') { g.update(1 / 120); s = g.getSnapshot(); }
    g.swing('straight', 0.8, 0, shape);
    for (let i = 0; i < 120 * 25 && !g.getSnapshot().lastResult; i++) g.update(1 / 120);
    const r = g.getSnapshot().lastResult;
    const key = String(r ? (r.wicket ? 'W:' + (r.dismissal ?? '?') : r.outcome) : 'none');
    tally[key] = (tally[key] ?? 0) + 1; runs += r?.runs ?? 0;
  }
  return { tally, runs: runs / n };
}

describe('Physics V2 shot lab (Beginner)', () => {
  it('60 varied swings: mostly runs, few wickets, no LBW, some boundaries', () => {
    const { tally, runs } = lab(60, 7);
    const get = (k: string) => tally[k] ?? 0, wickets = Object.entries(tally).filter(([k]) => k.startsWith('W:')).reduce((a, [, v]) => a + v, 0);
    expect(get('W:lbw')).toBe(0);
    expect(wickets).toBeLessThanOrEqual(6); // <= 10 %
    expect(get('four') + get('six')).toBeGreaterThanOrEqual(6);
    // Realistic fielding (realism loop 1-2: routine stops 91-96 %) stops more randomly aimed swings; real cricket has
    // ~35-40 % dots. These swings aim at random (a real player aims for gaps), so allow up to ~53 %.
    // Realism loop 3: the practice machine bowls just outside off, so uniformly random aim (+-80 deg) finds the off-side
    // ring more often. The realistic-swing match lab (tests/lab_match.test.ts) measures Beginner/practice at ~36 % dots.
    expect(get('dot')).toBeLessThanOrEqual(38);
    expect(runs).toBeGreaterThan(0.9);
  }, 120_000);
});
