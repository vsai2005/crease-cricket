import { it } from 'vitest';
import { CricketGame } from '../packages/cricket';
import { guideShape } from '../apps/web/src/swingShape';
// Realism lab: a deliberate, well-timed big lofted swing (the player means to hit a six). Outcomes over many seeds.
// Runs only with LAB=1: LAB=1 LEVEL=easy N=60 npx vitest run tests/lab_six.test.ts
it.skipIf(!process.env.LAB)('sixlab', () => {
  const level = (process.env.LEVEL ?? 'easy') as 'beginner' | 'easy' | 'natural';
  const N = Number(process.env.N ?? 60), out: Record<string, number> = {}; const carry: number[] = [];
  for (let k = 0; k < N; k++) {
    const g = new CricketGame({ seed: 4000 + k, difficulty: 'club', batControl: 'live', swingAssist: true, autoHit: level === 'beginner', timingScale: 1.5, readablePace: true });
    g.start();
    let s = g.getSnapshot();
    while (s.time < s.contactTime - 0.01 && s.phase === 'bowling') { g.update(1 / 120); s = g.getSnapshot(); }
    const shape = guideShape({ angleDeg: (k % 5 - 2) * 12, elevDeg: 32, speed: Number(process.env.BAT ?? 28) }, level);
    g.swing('loft', 1, 0, shape);
    let maxD = 0, landed = -1;
    for (let i = 0; i < 120 * 30 && !g.getSnapshot().lastResult; i++) {
      g.update(1 / 120); const b = g.getSnapshot().ball; const d = Math.hypot(b.x, b.z - 9.5);
      if (b.y > 0.2 && d > maxD) maxD = d; if (landed < 0 && maxD > 5 && b.y < 0.1) landed = d;
    }
    const r = g.getSnapshot().lastResult;
    const key = String(r ? (r.wicket ? 'W:' + (r.dismissal ?? '?') : r.outcome) : 'none');
    out[key] = (out[key] ?? 0) + 1; if (landed > 0) carry.push(Math.round(landed));
  }
  carry.sort((a, b) => a - b);
  throw new Error(`SIXLAB ${level} bat ${process.env.BAT ?? 28} n=${N} ${JSON.stringify(out)} carry m p25 ${carry[Math.floor(carry.length * 0.25)]} p50 ${carry[Math.floor(carry.length / 2)]} p75 ${carry[Math.floor(carry.length * 0.75)]}`);
});
