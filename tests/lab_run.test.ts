import { it } from 'vitest';
// Realism lab (docs/REALISM_PLAN.md): prints its report as a failure message. Runs only with LAB=1, e.g.
//   LAB=1 LEVEL=easy DIFF=club N=150 npx vitest run tests/lab_run.test.ts
import { CricketGame } from '../packages/cricket';
import { guideShape } from '../apps/web/src/swingShape';
it.skipIf(!process.env.LAB)('runlab', () => {
  let seed = 23; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const gauss = () => { let u = 0; for (let i = 0; i < 6; i++) u += rnd(); return (u - 3) / Math.sqrt(0.5); };
  const singleT: number[] = [], runsDist: Record<string, number> = {}; let runOuts = 0, n = 0, declinedSafe = 0; const weird: string[] = []; const margins: number[] = [];
  const N = Number(process.env.N ?? 150);
  for (let k = 0; k < N; k++) {
    const g = new CricketGame({ seed: 900 + k, difficulty: 'club', batControl: 'live', swingAssist: true, timingScale: 1.5, readablePace: true });
    g.start();
    let s = g.getSnapshot();
    const off = gauss() * 0.08;
    // Softer, placed club shots (the common case for running): 10-22 m/s bat speed.
    const shape = guideShape({ angleDeg: gauss() * 60, elevDeg: Math.abs(gauss()) * 6 - 2, speed: 10 + rnd() * 12 }, 'easy');
    while (s.time < s.contactTime + off && s.phase === 'bowling') { g.update(1 / 120); s = g.getSnapshot(); }
    g.swing('straight', 0.6, 0, shape);
    { const c0 = g.getSnapshot().time; for (let i = 0; i < 120 * 3 && g.getSnapshot().time < c0 + 0.5; i++) g.update(1 / 120);
      const W = (g as unknown as { world: { stage: string; batTouched: boolean } }).world; if (W.stage === 'in-play' && W.batTouched) margins.push((g as unknown as { runMargin(t: number, n: boolean): number }).runMargin(g.getSnapshot().time, true)); }
    for (let i = 0; i < 120 * 30 && !g.getSnapshot().lastResult; i++) g.update(1 / 120);
    s = g.getSnapshot(); const r = s.lastResult; n++;
    const evs = s.events ?? [];
    const bat = evs.find(e => e.type === 'bat'), run1 = evs.find(e => e.type === 'run');
    if (bat && run1) { singleT.push(run1.t - bat.t); if (run1.t - bat.t < 2.5) weird.push(`seed ${900 + k}: bat@${bat.t.toFixed(2)} run@${run1.t.toFixed(2)} ` + evs.map(e => e.type + '@' + e.t.toFixed(2)).join(' ')); }
    if (r && !r.wicket && r.outcome === 'runs') runsDist[String(r.runs)] = (runsDist[String(r.runs)] ?? 0) + 1;
    if (r?.dismissal === 'run-out') runOuts++;
    if (r && r.outcome === 'dot' && bat) declinedSafe++;
  }
  singleT.sort((a, b) => a - b);
  const q = (p: number) => singleT.length ? singleT[Math.floor(p * (singleT.length - 1))].toFixed(2) : '-';
  margins.sort((a, b) => a - b); const mq = (p: number) => margins.length ? margins[Math.floor(p * (margins.length - 1))].toFixed(2) : '-';
  throw new Error(`MARGINS n${margins.length} p10 ${mq(0.1)} p25 ${mq(0.25)} p50 ${mq(0.5)} p75 ${mq(0.75)} p90 ${mq(0.9)} within[-0.5,1]: ${margins.filter(m => m > -0.5 && m < 1).length}` + ` RUNLAB n=${n} firstRun s: p10 ${q(0.1)} p50 ${q(0.5)} p90 ${q(0.9)} (count ${singleT.length}) | runs ${JSON.stringify(runsDist)} | runOuts ${runOuts} | dots after contact ${declinedSafe}`);
});
