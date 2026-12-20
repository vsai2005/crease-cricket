// How far each fielder moves during a ball, by state.
// Usage: node --experimental-transform-types --import ./tools/ts-resolve.mjs tools/fieldmove.ts
import { CricketGame } from '../packages/cricket/index';
const tot: Record<string, number> = {}, perBall: string[] = [];
for (let seed = 1; seed <= 24; seed++) {
  const g = new CricketGame({ seed, difficulty: 'practice' }); g.start();
  const d = new Map<number, Record<string, number>>(); let prev = g.getSnapshot(), swung = false;
  for (let i = 0; i < 1500; i++) {
    g.update(1 / 60); const s = g.getSnapshot();
    if (!swung && s.time >= s.contactTime) { swung = true; g.swing((['straight', 'cover', 'pull', 'loft', 'defend', 'cut'] as const)[seed % 6], .82); }
    s.fielders!.forEach((f, k) => {
      const p = prev.fielders![k], m = Math.hypot(f.x - p.x, f.z - p.z); if (m < .002) return;
      const key = `${s.phase}/${s.stage} ${f.role} ${f.state}`; tot[key] = (tot[key] ?? 0) + m;
      const r = d.get(f.id) ?? {}; const st = (s.phase === 'ready' ? 'R:' : '') + f.state; r[st] = (r[st] ?? 0) + m; d.set(f.id, r);
    });
    prev = s; if (s.phase === 'ready' && i > 100) break;
  }
  perBall.push(seed + ': ' + [...d].map(([id, r]) => prev.fielders![id].role[0] + id + ' ' + Object.entries(r).map(([k, v]) => k + ' ' + v.toFixed(1)).join(',')).join(' | '));
}
console.log(Object.entries(tot).sort((a, b) => b[1] - a[1]).map(([k, v]) => k + ' ' + (v / 24).toFixed(1) + ' m/ball').join('\n')); console.log(perBall.join('\n'));
