import { it } from 'vitest';
// Realism lab (docs/REALISM_PLAN.md): prints its report as a failure message. Runs only with LAB=1, e.g.
//   LAB=1 LEVEL=easy DIFF=club N=150 npx vitest run tests/lab_match.test.ts
import { CricketGame } from '../packages/cricket';
import { guideShape } from '../apps/web/src/swingShape';
it.skipIf(!process.env.LAB)('matchlab', () => {
  let seed = 11; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const out: Record<string, number> = {}, ev: Record<string, number> = {}; let runs = 0, n = 0; const bins: Record<string, number> = {};
  const level = (process.env.LEVEL ?? 'easy') as 'easy' | 'beginner';
  const diff = (process.env.DIFF ?? 'club') as 'practice' | 'club' | 'pro';
  const N = Number(process.env.N ?? 150);
  CricketGame.attemptLog = [];
  for (let k = 0; k < N; k++) {
    const g = new CricketGame({ seed: 500 + k, difficulty: diff, batControl: 'live', swingAssist: true, autoHit: level === 'beginner', timingScale: 1.5, readablePace: true, startPace: level === 'beginner' ? 'crawl' : undefined });
    g.start();
    let s = g.getSnapshot();
    // A realistic club swing: timing roughly normal around the arrival (sd ~0.1 s), direction / lift / speed varied.
    const gauss = () => { let u = 0; for (let i = 0; i < 6; i++) u += rnd(); return (u - 3) / Math.sqrt(0.5); };
    const off = gauss() * 0.1;
    const shape = guideShape({ angleDeg: gauss() * 50, elevDeg: Math.abs(gauss()) * 12 - 2, speed: Number(process.env.SPEED_MIN ?? 14) + rnd() * (Number(process.env.SPEED_MAX ?? 28) - Number(process.env.SPEED_MIN ?? 14)) }, level);
    while (s.time < s.contactTime + off && s.phase === 'bowling') { g.update(1 / 120); s = g.getSnapshot(); }
    g.swing('straight', 0.8, Math.max(0, -off) * 0, shape);
    for (let i = 0; i < 120 * 30 && !g.getSnapshot().lastResult; i++) g.update(1 / 120);
    s = g.getSnapshot(); const r = s.lastResult; n++;
    const key = String(r ? (r.wicket ? 'W:' + (r.dismissal ?? '?') : r.outcome) : 'none');
    out[key] = (out[key] ?? 0) + 1; runs += r?.runs ?? 0;
    { const be = (s.events ?? []).find(e => e.type === 'bat'); if (be) { const b = `${key === 'four' ? 'four' : 'other'}:${Math.floor((be.value ?? 0) / 5) * 5}`; bins[b] = (bins[b] ?? 0) + 1; } }
    for (const e of s.events ?? []) if (['catch', 'drop', 'collect', 'misfield', 'throw', 'dive', 'wicket-broken', 'boundary', 'overthrow'].includes(e.type)) ev[e.type] = (ev[e.type] ?? 0) + 1;
  }
  const pct = (o: Record<string, number>) => Object.fromEntries(Object.entries(o).sort((a, b) => b[1] - a[1]).map(([k, v]) => [k, `${v} (${(100 * v / n).toFixed(0)}%)`]));
  const cl = CricketGame.attemptLog.filter(a => a.catching);
  const catchInfo = cl.map(a => `${a.ok ? 'C' : 'd'} p${a.p} ${a.dive ? 'DIVE ' : ''}s${a.stretch} v${a.speed} h${a.height} ${a.position}`).join('; ');
  const gl = CricketGame.attemptLog.filter(a => !a.catching && !a.throw), tl = CricketGame.attemptLog.filter(a => a.throw);
  const rate = (l: { ok: boolean }[]) => l.length ? `${l.filter(a => a.ok).length}/${l.length}` : '0/0';
  throw new Error(`ground ${rate(gl)} (dives ${rate(gl.filter(a => a.dive))}, standing easy ${rate(gl.filter(a => !a.dive && a.stretch < 0.6))}, standing stretch ${rate(gl.filter(a => !a.dive && a.stretch >= 0.6))}) throws ${rate(tl)} catches ${rate(cl)} :: ${catchInfo}
LAB ${level}/${diff} n=${n} runs/ball ${(runs / n).toFixed(2)} | outcomes ${JSON.stringify(pct(out))} | events ${JSON.stringify(ev)} | exitBins ${JSON.stringify(Object.fromEntries(Object.entries(bins).sort()))}`);
});
