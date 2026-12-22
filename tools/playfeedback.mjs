// Keyboard-mode play-through: swings at different timings (on time, early, late, none), records the batting verdict
// flash shown for each ball, the result line, and drawn fielder positions at each release (none on the pitch).
// Needs the dev server on :45173. Usage: node tools/playfeedback.mjs [balls] [difficulty]
import { chromium } from '@playwright/test';
const balls = +(process.argv[2] ?? 6), diff = process.argv[3] ?? 'club';
const b = await chromium.launch({ channel: 'chrome', args: ['--enable-unsafe-swiftshader'] });
const p = await b.newPage({ viewport: { width: 1280, height: 720 } });
const errs = []; p.on('pageerror', e => errs.push(e.message)); p.on('console', m => { if (m.type() === 'error' || m.type() === 'warning') errs.push(m.type() + ': ' + m.text().slice(0, 160)); });
// Record what the commentary actually asks the browser to say (the real speechSynthesis path), with the game clock.
await p.addInitScript(() => {
  window.__spoken = [];
  const synth = window.speechSynthesis;
  if (synth) { const orig = synth.speak.bind(synth); synth.speak = u => { window.__spoken.push({ text: u.text, t: +(document.getElementById('game-state')?.dataset.time ?? 0) }); try { orig(u); } catch { /* headless */ } }; }
});
await p.goto('http://127.0.0.1:45173/?seed=2026');
await p.waitForFunction(() => !document.querySelector('.primary')?.disabled, null, { timeout: 90000 });
await p.click('.primary'); await p.waitForTimeout(300);
await p.selectOption('select >> nth=0', diff);
await p.click('.primary');
// Per ball: swing offset (s) relative to the ideal contact time, or null for no swing.
// data-time refreshes every ~80 ms, so presses land later than planned: offsets are biased early.
const plan = [-0.06, -0.2, 0.06, null, -0.08, -0.04, -0.1, null, -0.06, -0.16, 0.05, -0.07];
await p.evaluate(plan => {
  const out = window.__fb = { flashes: [], results: [], fieldAtRelease: [] }; let ball = -1, swung = false, lastPhase = '', seenFlash = '';
  const a = window.__arena;
  const tick = () => {
    const n = document.getElementById('game-state'), ph = n.dataset.phase, t = +n.dataset.time, c = +n.dataset.contact;
    if (ph === 'bowling' && lastPhase !== 'bowling') { ball++; swung = false; }
    if (ph === 'bowling' && a.ball.visible && !out.fieldAtRelease[ball]) out.fieldAtRelease[ball] = a.fielders.slice(1).filter(f => f.root.visible).map(f => [+f.root.position.x.toFixed(1), +f.root.position.z.toFixed(1)]);
    const off = plan[ball % plan.length];
    if (ph === 'bowling' && !swung && off !== null && t >= c + off - 0.004) { swung = true; (out.presses ??= []).push({ ball, phase: ph, late: +(t - c).toFixed(3), flashShowing: document.querySelector('.verdict-flash')?.textContent ?? '' }); document.dispatchEvent(new KeyboardEvent('keydown', { code: 'Space', bubbles: true })); }
    const f = document.querySelector('.verdict-flash');
    const key = f ? ball + ':' + f.textContent : '';
    if (f && key !== seenFlash) { seenFlash = key; out.flashes.push({ ball, plan: off, text: f.textContent, at: ph }); }
    if (ph === 'result' && lastPhase !== 'result') out.results.push({ ball, text: document.querySelector('.delivery-label h2')?.textContent, sub: document.querySelector('.delivery-label p')?.textContent });
    // Fielding sync: while the engine has the ball in a fielder's hands, and on catch / collect events, the distance from
    // the rendered ball to that fielder's nearest rendered hand.
    const sn = window.__snap;
    if (sn && sn.ballHeld >= 0 && sn.fielders?.[sn.ballHeld] && ph !== 'result' && a.ball.visible) {
      const ag = sn.fielders[sn.ballHeld], V = a.ball.position.constructor;
      const actors = [...a.fielders, a.bowler].filter(x => x?.root?.visible);
      const act = actors.reduce((m, x) => { const d = Math.hypot(x.root.position.x - ag.x, x.root.position.z - ag.z); return !m || d < m.d ? { x, d } : m; }, null);
      if (act && act.d < 0.5) { const hd = Math.min(...['hand_l', 'hand_r'].map(n => act.x.rig.b(n).getWorldPosition(new V()).distanceTo(a.ball.position)));
        (out.held ??= []).push({ hd, state: ag.state, role: ag.role, vis: a.ball.visible && !(a.handBall?.visible) }); }
    }
    // Throw release: on the first frame the ball has left the holder, distance from the ball to the thrower's hand.
    if (sn && window.__lastHolder && sn.ballHeld < 0) { const V = a.ball.position.constructor, x = window.__lastHolder; (out.release ??= []).push(Math.min(...['hand_l', 'hand_r'].map(n => x.rig.b(n).getWorldPosition(new V()).distanceTo(a.ball.position)))); window.__lastHolder = null; }
    if (sn && sn.ballHeld >= 0 && ph !== 'result') { const ag = sn.fielders?.[sn.ballHeld]; const actors = [...a.fielders, a.bowler].filter(x => x?.root?.visible); window.__lastHolder = ag && ag.state === 'throw' ? actors.reduce((m, x) => !m || Math.hypot(x.root.position.x - ag.x, x.root.position.z - ag.z) < Math.hypot(m.root.position.x - ag.x, m.root.position.z - ag.z) ? x : m, null) : null; }
    for (const e of window.__events ?? []) if ((e.type === 'catch' || e.type === 'collect') && !(window.__seenF ??= new Set()).has(e)) { window.__seenF.add(e); (out.fieldEvents ??= []).push({ type: e.type, ball: [a.ball.position.x, a.ball.position.y, a.ball.position.z].map(v => +v.toFixed(2)) }); }
    lastPhase = ph; requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}, plan);
const t0 = Date.now(); let shot = 0;
while (Date.now() - t0 < balls * 20000) {
  const s = await p.evaluate(() => ({ n: window.__fb.results.length, f: !!document.querySelector('.verdict-flash'), done: document.querySelector('.results') !== null }));
  if (s.f && shot < 2) { await p.screenshot({ path: `test-results/shots/verdict-${shot++}.png` }); }
  if (s.n >= balls || s.done) break;
  await p.waitForTimeout(120);
}
const fb = await p.evaluate(() => window.__fb);
for (const f of fb.flashes) console.log(`ball ${f.ball} swing ${f.plan === null ? 'none' : (f.plan * 1000).toFixed(0) + ' ms'} -> flash "${f.text}" (${f.at})`);
for (const q of fb.presses ?? []) console.log(`press ball ${q.ball}: phase ${q.phase}, ${(q.late * 1000).toFixed(0)} ms after ideal contact (UI clock), flash showing "${q.flashShowing}"`);
for (const q of await p.evaluate(() => window.__spoken)) console.log(`spoken at t=${q.t.toFixed(2)}: "${q.text}"`);
for (const r of fb.results) console.log(`ball ${r.ball} result: ${r.text} | ${r.sub}`);
const onPitch = fb.fieldAtRelease.flatMap((fs, i) => (fs ?? []).filter(([x, z]) => Math.abs(x) < 2.5 && Math.abs(z) < 10.5 && Math.hypot(x, z - 10.06) > 7).map(q => `ball ${i}: ${q}`));
console.log('fielders drawn on the pitch at release:', onPitch.length ? onPitch : 'none', `(${fb.fieldAtRelease.length} releases checked)`);
{ const h = fb.held ?? [], q = (x, f) => { const v = [...x].sort((m, n) => m - n); return v.length ? v[Math.floor(v.length * f)] : NaN; };
  const by = {}; for (const r of h) (by[r.state] ??= []).push(r.hd);
  const shown = {}; for (const r of h) if (r.vis) (shown[r.state] ??= []).push(r.hd);
  console.log('held, ball visible (not in the bowler hand):', Object.entries(shown).map(([k, v]) => k + ' n=' + v.length + ' median ' + (q(v, .5) * 100).toFixed(1) + ' cm').join('; ') || 'none');
  console.log(`ball held by a fielder: ${h.length} frames, rendered ball to nearest hand median ${(q(h.map(r => r.hd), .5) * 100).toFixed(1)} cm p95 ${(q(h.map(r => r.hd), .95) * 100).toFixed(1)} cm`);
  const rl = fb.release ?? []; console.log(`throw release: ${rl.length} throws, ball to thrower's nearest hand on the first free frame median ${(q(rl, .5) * 100).toFixed(1)} cm max ${(Math.max(...rl, 0) * 100).toFixed(1)} cm`);
  for (const [k, v] of Object.entries(by)) console.log(`  state ${k}: n=${v.length} median ${(q(v, .5) * 100).toFixed(1)} cm p95 ${(q(v, .95) * 100).toFixed(1)} cm`); }
console.log('page errors:', errs.length ? errs : 'none');
await b.close();
