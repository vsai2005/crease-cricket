import { it } from 'vitest';
import { CricketGame } from '../packages/cricket';
// Realism lab: the AI bowlers' mix (lengths, variations, speeds) vs real bowling. Runs only with LAB=1:
//   LAB=1 BOWLER=swing N=200 npx vitest run tests/lab_bowlmix.test.ts
it.skipIf(!process.env.LAB)('bowlmix', () => {
  const N = Number(process.env.N ?? 200), len: Record<string, number> = {}, vari: Record<string, number> = {}; const kmh: number[] = [];
  const diff = (process.env.DIFF ?? 'club') as 'practice' | 'club' | 'pro';
  for (let k = 0; k < N; k++) {
    const g = new CricketGame({ seed: 7000 + k, difficulty: diff, bowler: process.env.BOWLER || undefined });
    g.start();
    for (let i = 0; i < 120 * 6 && g.getSnapshot().phase !== 'bowling'; i++) g.update(1 / 120);
    const d = (g as unknown as { delivery: { length: string; variation: string; velocity: { x: number; y: number; z: number } } | null }).delivery;
    if (!d) continue;
    len[d.length] = (len[d.length] ?? 0) + 1; vari[d.variation] = (vari[d.variation] ?? 0) + 1; kmh.push(Math.round(Math.hypot(d.velocity.x, d.velocity.y, d.velocity.z) * 3.6));
  }
  const pct = (o: Record<string, number>) => Object.fromEntries(Object.entries(o).sort((a, b) => b[1] - a[1]).map(([k, v]) => [k, `${Math.round(100 * v / N)}%`]));
  kmh.sort((a, b) => a - b);
  throw new Error(`BOWLMIX ${process.env.BOWLER ?? 'default'}/${diff} lengths ${JSON.stringify(pct(len))} variations ${JSON.stringify(pct(vari))} kmh p10 ${kmh[Math.floor(kmh.length * 0.1)]} p50 ${kmh[Math.floor(kmh.length / 2)]} p90 ${kmh[Math.floor(kmh.length * 0.9)]}`);
});
