import { it } from 'vitest';
import { CricketGame } from '../packages/cricket';
// Realism lab: skied chances (steep, mistimed lofts / top edges) - do fielders get under them and hold them like
// real fielders (~85-90 % for a regulation skier)? Runs only with LAB=1: LAB=1 N=80 npx vitest run tests/lab_sky.test.ts
it.skipIf(!process.env.LAB)('skylab', () => {
  const N = Number(process.env.N ?? 80), out: Record<string, number> = {};
  CricketGame.attemptLog = [];
  let seed = 5; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let k = 0; k < N; k++) {
    const g = new CricketGame({ seed: 6000 + k, difficulty: 'club', batControl: 'live', swingAssist: true, timingScale: 1.5, readablePace: true });
    g.start();
    let s = g.getSnapshot();
    while (s.time < s.contactTime - 0.01 && s.phase === 'bowling') { g.update(1 / 120); s = g.getSnapshot(); }
    g.swing('loft', 0.8, 0, { angleDeg: (rnd() - 0.5) * 140, elevDeg: 40 + rnd() * 25, speed: 12 + rnd() * 8 });
    for (let i = 0; i < 120 * 30 && !g.getSnapshot().lastResult; i++) g.update(1 / 120);
    const r = g.getSnapshot().lastResult;
    const key = String(r ? (r.wicket ? 'W:' + (r.dismissal ?? '?') : r.outcome) : 'none');
    out[key] = (out[key] ?? 0) + 1;
  }
  const cl = CricketGame.attemptLog.filter(a => a.catching);
  const rate = (l: { ok: boolean }[]) => `${l.filter(a => a.ok).length}/${l.length}`;
  throw new Error(`SKYLAB n=${N} ${JSON.stringify(out)} | catches ${rate(cl)} standing ${rate(cl.filter(a => !a.dive))} diving ${rate(cl.filter(a => a.dive))} | ${cl.slice(0, 10).map(a => `${a.ok ? 'C' : 'd'} p${a.p}${a.dive ? ' D' : ''} s${a.stretch} v${a.speed} h${a.height} ${a.position}`).join('; ')}`);
});
