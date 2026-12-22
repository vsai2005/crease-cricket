// Animation check: do the bowler and fielders face the way they move? Samples root position + facing every 100 ms
// through a keyboard over (Space to start each ball and to swing) and reports moves where the character travels
// backwards (facing more than 110 degrees from the direction of travel at > 0.4 m/s). Dev server on :45173.
import { chromium } from '@playwright/test';
const b = await chromium.launch({ channel: 'chrome', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const p = await b.newPage({ viewport: { width: 800, height: 450 } });
await p.goto('http://127.0.0.1:45173/?seed=2026');
await p.waitForFunction(() => !document.querySelector('.primary')?.disabled, null, { timeout: 90000 });
await p.click('.primary'); await p.waitForTimeout(300); await p.click('.primary'); await p.waitForTimeout(800);
await p.evaluate(() => {
  window.__fs = []; const a = window.__arena; let last = null;
  setInterval(() => {
    const all = [['bowler', a.bowler], ...a.fielders.map((f, i) => ['f' + i, f])];
    const t = performance.now() / 1000, cur = {};
    for (const [n, act] of all) { const r = act.root; const fwd = { x: Math.sin(r.rotation.y), z: Math.cos(r.rotation.y) }; cur[n] = { x: r.position.x, z: r.position.z, fx: fwd.x, fz: fwd.z, vis: r.visible }; }
    if (last) for (const n in cur) { const c = cur[n], l = last.v[n], dt = t - last.t; const vx = (c.x - l.x) / dt, vz = (c.z - l.z) / dt, sp = Math.hypot(vx, vz);
      if (sp > 0.4 && c.vis) { const ang = Math.acos(Math.max(-1, Math.min(1, (vx * c.fx + vz * c.fz) / sp))) * 180 / Math.PI; window.__fs.push({ n, t: +t.toFixed(1), sp: +sp.toFixed(2), ang: Math.round(ang), ph: window.__lastPhase }); } }
    last = { t, v: cur };
  }, 100);
});
for (let ball = 0; ball < 2; ball++) { await p.keyboard.press('Space'); await p.waitForTimeout(1600); await p.keyboard.press('Space'); await p.waitForTimeout(22000); }
const fs = await p.evaluate(() => window.__fs);
const back = fs.filter(f => f.ang > 110);
const by = {}; for (const f of back) { by[f.n] = (by[f.n] ?? 0) + 1; }
const tot = {}; for (const f of fs) { tot[f.n] = (tot[f.n] ?? 0) + 1; }
console.log(JSON.stringify({ backwardsSamples: by, movingSamples: tot, examples: back.slice(0, 12), bowlerPath: fs.filter(f => f.n === "bowler").map(f => [f.t, f.sp, f.ang]) }));
await b.close();
