import { it } from 'vitest';
import { CricketGame, type BowlLine } from '../packages/cricket';
import type { LengthKind } from '../packages/cricket/bowling';
// Realism lab (round 3, player bowling): runs and wickets per requested length x line against the AI batter.
// Good bowling (good length, off-stump corridor) should be economical and take wickets; short wide / full on the pads
// should be punished. LAB=1 AI=club N=40 npx vitest run tests/lab_playerbowl.test.ts
it.skipIf(!process.env.LAB)('playerbowl', () => {
  const N = Number(process.env.N ?? 40), ai = (process.env.AI ?? 'club') as 'club' | 'good' | 'pro';
  const rows: string[] = [];
  const lengths: LengthKind[] = ['yorker', 'full', 'good', 'short', 'bouncer'], lines: BowlLine[] = ['wide-off', 'off', 'middle', 'leg'];
  for (const length of lengths) for (const line of lines) {
    let runs = 0, wk = 0, left = 0;
    for (let k = 0; k < N; k++) {
      const g = new CricketGame({ seed: 8000 + k, difficulty: 'club', bowler: process.env.BOWLER || 'swing', aiBatter: ai });
      g.requestDelivery({ length, line });
      g.start();
      for (let i = 0; i < 120 * 30 && !g.getSnapshot().lastResult; i++) g.update(1 / 120);
      const r = g.getSnapshot().lastResult;
      runs += r?.runs ?? 0; if (r?.wicket) wk++; if (g.lastAiDecision?.action === 'leave') left++;
    }
    rows.push(`${length}/${line}: ${(runs / N).toFixed(2)} r/b, wkts ${Math.round(100 * wk / N)}%, left ${Math.round(100 * left / N)}%`);
  }
  throw new Error(`PLAYERBOWL ai=${ai} n=${N}/cell\n` + rows.join('\n'));
});
