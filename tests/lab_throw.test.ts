import { it } from 'vitest';
import { CricketGame } from '../packages/cricket';
import { guideShape } from '../apps/web/src/swingShape';
// Realism lab: throws. Direct-hit attempts and hits by distance (real fielders hit the stumps ~15-30 % from the ring and
// rarely from the deep; Cricket 24 was criticised for too many long-range direct hits).
// LAB=1 N=300 npx vitest run tests/lab_throw.test.ts
it.skipIf(!process.env.LAB)('throwlab', () => {
  const N = Number(process.env.N ?? 300);
  let seed = 31; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const bins: Record<string, { tries: number; hits: number }> = {}; const kinds: Record<string, number> = {};
  for (let k = 0; k < N; k++) {
    const g = new CricketGame({ seed: 11000 + k, difficulty: 'club', batControl: 'live', swingAssist: true, timingScale: 1.5, readablePace: true });
    g.start();
    let s = g.getSnapshot();
    while (s.time < s.contactTime - 0.01 && s.phase === 'bowling') { g.update(1 / 120); s = g.getSnapshot(); }
    g.swing('straight', 0.6, 0, guideShape({ angleDeg: (rnd() - 0.5) * 140, elevDeg: rnd() * 6 - 2, speed: 10 + rnd() * 12 }, 'easy'));
    for (let i = 0; i < 120 * 30 && !g.getSnapshot().lastResult; i++) g.update(1 / 120);
    const evs = g.getSnapshot().events ?? [];
    evs.forEach((e, i) => {
      if (e.type !== 'throw') return;
      kinds[e.detail ?? '?'] = (kinds[e.detail ?? '?'] ?? 0) + 1;
      if (e.detail !== 'direct' || e.x === undefined || e.z === undefined) return;
      const d = Math.min(Math.hypot(e.x, e.z - 10.06), Math.hypot(e.x, e.z + 10.06));
      const bin = d < 15 ? '<15m' : d < 25 ? '15-25m' : d < 35 ? '25-35m' : '35m+';
      const b = (bins[bin] ??= { tries: 0, hits: 0 }); b.tries++;
      const next = evs.slice(i + 1).find(x => ['wicket-broken', 'collect', 'catch'].includes(x.type));
      if (next?.type === 'wicket-broken') b.hits++;
    });
  }
  const pct = Object.fromEntries(Object.entries(bins).map(([k, v]) => [k, `${v.hits}/${v.tries}`]));
  throw new Error(`THROWLAB n=${N} kinds ${JSON.stringify(kinds)} direct hits by distance ${JSON.stringify(pct)}`);
});
