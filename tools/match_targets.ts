/**
 * Simulated innings behind the match-length targets (docs/MATCH_LENGTH.md, apps/web/src/matchLength.ts).
 * node --no-warnings --experimental-transform-types --import ./tools/ts-resolve.mjs tools/match_targets.ts \
 *   <practice|club|pro> <bat|ai> <innings> <timing error sd, ms> <share lofted> <overs> <target>
 * bat: a player with straight, cover and leg-side strokes and random timing errors. ai: the computer batting.
 */
import { bowlingAttack, CricketGame } from '../packages/cricket/index';
const [,, difficulty, mode, nS, sd, loftP, ov, tg] = process.argv;
const out: string[] = [];
for (let seed = 1; seed <= +nS; seed++) {
  let z = seed * 7919; const r = () => ((z = (z * 16807) % 2147483647) / 2147483647);
  const gauss = () => Math.sqrt(-2 * Math.log(r() + 1e-9)) * Math.cos(6.283 * r());
  const ai = mode === 'ai' ? (difficulty === 'practice' ? 'club' : difficulty === 'club' ? 'good' : 'pro') : undefined;
  const g = new CricketGame({ seed, difficulty, overs: +ov, target: +tg, attack: bowlingAttack(+ov, seed), autoRun: true, aiBatter: ai, ...(ai ? {} : { manualBatting: { format: 'open', inputOffsetMs: 0 } }) } as never);
  let t = 0; const per: number[] = []; let guard = 0, strike = '';
  while (g.getSnapshot().phase !== 'complete' && guard++ < 120) {
    const n = g.getSnapshot().history.length; g.start(); let done = false; const err = -.09 + gauss() * +sd / 1000, dirs = [['straight', 'straight', 0], ['cover', 'cover', 45], ['pull', 'pull', -80]], d = dirs[Math.floor(r() * 3)];
    const loft = r() < +loftP;
    for (let i = 0; i < 60 * 60; i++) { g.update(1 / 60); t += 1 / 60; const s = g.getSnapshot(), a = (s as any).manualBatting?.arrival;
      if (!ai && !done && a && s.time >= a.contact + err) { done = true; (g as any).swingManual(loft ? 'loft' : d[0], loft ? 'loft' : d[1], d[2], s.time); }
      if (s.phase === 'ready' || s.phase === 'complete') break; }
    if (g.getSnapshot().history.length === n) { out.push('stuck'); break; }
  }
  const s = g.getSnapshot(); let legal = 0; for (const h of s.history as any[]) { const o = Math.floor(legal / 6); per[o] = (per[o] ?? 0) + h.runs; if (h.legal !== false) legal++; }
  out.push(`${s.score}/${s.wickets} (${s.balls}b ${Math.round(t)}s) [${per.join(',')}]`);
}
console.log(difficulty, mode, 'sd', sd, 'loft', loftP, '\n  ' + out.join('\n  '));
