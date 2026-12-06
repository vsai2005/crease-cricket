import { it } from 'vitest';
import { CricketGame } from '../packages/cricket';
// Realism lab (docs/REALISM_PLAN.md): how straight the bowling is. The batter leaves every ball; tallies bowled / lbw /
// wide / dot. Runs only with LAB=1, e.g. LAB=1 DIFF=club N=200 npx vitest run tests/lab_bowl.test.ts
it.skipIf(!process.env.LAB)('bowllab', () => {
  const diff = (process.env.DIFF ?? 'club') as 'practice' | 'club' | 'pro';
  const N = Number(process.env.N ?? 200), out: Record<string, number> = {};
  let lineOn = 0; CricketGame.attemptLog = []; let byes = 0;
  for (let k = 0; k < N; k++) {
    const g = new CricketGame({ seed: 3000 + k, difficulty: diff, batControl: 'live', swingAssist: true, timingScale: 1.5, readablePace: process.env.READABLE === '1', bowler: process.env.BOWLER || undefined });
    g.start();
    for (let i = 0; i < 120 * 30 && !g.getSnapshot().lastResult; i++) g.update(1 / 120);
    const s = g.getSnapshot(), r = s.lastResult;
    const key = String(r ? (r.wicket ? 'W:' + (r.dismissal ?? '?') : r.outcome) : 'none');
    out[key] = (out[key] ?? 0) + 1; if (r && r.extra === 'bye') byes += r.runs;
    const d = s.debug as unknown as { wicketX?: number } | undefined;
    if (d?.wicketX !== undefined && Math.abs(d.wicketX) < 0.12) lineOn++;
  }
  const kl = CricketGame.attemptLog.filter(a => a.role === 'keeper');
  throw new Error(`BOWLLAB ${diff} ${process.env.BOWLER ?? ''} n=${N} left alone: ${JSON.stringify(out)} | keeper takes ${kl.filter(a => a.ok).length}/${kl.length} (dives ${kl.filter(a => a.dive).length}) byes ${byes} :: ${kl.filter(a => !a.ok || a.dive).slice(0, 14).map(a => `${a.ok ? 'T' : 'x'} p${a.p} ${a.dive ? 'D' : ''} s${a.stretch} v${a.speed} h${a.height} ${a.catching ? 'c' : 'g'}`).join('; ')}`);
});
