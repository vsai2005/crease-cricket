// The drawn bowler's path past the non-striker's stumps (x 0, z -10.06) in every phase (run-up, delivery, follow-
// through, walk-back), the front foot at release (popping crease z -8.84) and the closest approach to the non-striker. Dev server on :45173. Usage: node tools/bowlerpath.mjs [balls=2]
import { chromium } from '@playwright/test';
const balls = +(process.argv[2] ?? 2);
const b = await chromium.launch({ channel: 'chrome', args: ['--enable-unsafe-swiftshader'] });
const p = await b.newPage({ viewport: { width: 1000, height: 600 } });
await p.goto('http://127.0.0.1:45173/?seed=2026');
await p.waitForFunction(() => !document.querySelector('.primary')?.disabled && window.__arena?.bowler, null, { timeout: 120000 });
await p.click('.primary'); await p.waitForTimeout(300); await p.click('.primary');
await p.evaluate(() => {
  const a = window.__arena, V = a.ball.position.constructor, out = window.__bp = { samples: [], releases: [] };
  let last = '';
  const tick = () => {
    const n = document.getElementById('game-state'), ph = n?.dataset.phase, bw = a.bowler, sn = window.__snap;
    if (bw && sn && (sn.stage === 'runup' || sn.stage === 'delivery' || sn.phase === 'ready' || sn.phase === 'result' || sn.phase === 'flight')) {
      const w = x => bw.rig.b(x).getWorldPosition(new V());
      const pel = w('pelvis'), fl = w('foot_l'), fr = w('foot_r'), hand = w('hand_r');
      const ns = a.nonStriker?.root.position; out.samples.push({ ph: sn.phase, ns: ns ? [ns.x, ns.z] : null, st: sn.stage, root: [bw.root.position.x, bw.root.position.z], pel: [pel.x, pel.z], fl: [fl.x, fl.y, fl.z], fr: [fr.x, fr.y, fr.z], hand: [hand.x, hand.y, hand.z], ball: a.handBall?.visible });
    }
    if (sn && sn.stage === 'delivery' && last !== 'delivery') out.releases.push({ release: sn.delivery?.release ?? null, hand: out.samples.at(-1)?.hand, fl: out.samples.at(-1)?.fl, fr: out.samples.at(-1)?.fr, bowler: sn.delivery?.bowler });
    last = sn?.stage; requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
});
for (let i = 0; i < balls; i++) await p.waitForFunction(k => (window.__bp.releases.length > k) && document.getElementById('game-state')?.dataset.phase === 'ready', i, { timeout: 120000 });
const r = await p.evaluate(() => {
  const s = window.__bp.samples, near = s.filter(q => Math.abs(q.pel[1] + 10.06) < 0.5);
  const minStump = Math.min(...s.map(q => Math.min(Math.hypot(q.pel[0], q.pel[1] + 10.06), Math.hypot(q.fl[0], q.fl[2] + 10.06), Math.hypot(q.fr[0], q.fr[2] + 10.06))));
  const nsMin = Math.min(...s.filter(q => q.ns).map(q => Math.hypot(q.pel[0] - q.ns[0], q.pel[1] - q.ns[1])));
  const byPhase = {}; for (const q of s) { const d = Math.min(Math.hypot(q.pel[0], q.pel[1] + 10.06), Math.hypot(q.fl[0], q.fl[2] + 10.06), Math.hypot(q.fr[0], q.fr[2] + 10.06)); byPhase[q.ph] = Math.min(byPhase[q.ph] ?? 9, +d.toFixed(2)); }
  return { minToStumpsByPhase: byPhase, minBowlerToNonStriker: +nsMin.toFixed(2), nonStrikerX: s.find(q => q.ns)?.ns[0].toFixed(2), pelvisXnearStumps: near.map(q => +q.pel[0].toFixed(2)).slice(0, 8), rootXnearStumps: near.map(q => +q.root[0].toFixed(2)).slice(0, 4), minBodyToMiddleStump: +minStump.toFixed(2),
    releases: window.__bp.releases.map(x => ({ engine: x.release && Object.values(x.release).map(v => +(+v).toFixed(2)), hand: x.hand?.map(v => +v.toFixed(2)), footL: x.fl?.map(v => +v.toFixed(2)), footR: x.fr?.map(v => +v.toFixed(2)) })) };
});
console.log(JSON.stringify(r));
await b.close();
