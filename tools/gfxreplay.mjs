// Graphics V3 step 8: render the replay look (camera motion blur + depth of field) during a slow pan; prints draw calls with
// the replay passes on and off, and saves test-results/shots/s8-replay.png. Usage: node tools/gfxreplay.mjs [ultra|balanced]
import { chromium } from '@playwright/test';
const b = await chromium.launch({ channel: 'chrome', args: ['--ignore-gpu-blocklist'] });
const p = await b.newPage({ viewport: { width: 1280, height: 720 } }); const errs = [];
p.on('console', m => { if (m.type() === 'error') errs.push(m.text().slice(0, 300)); }); p.on('pageerror', e => errs.push(String(e).slice(0, 300)));
await p.goto('http://127.0.0.1:45173/?gfx=' + (process.argv[2] || 'ultra'));
await p.waitForFunction(() => window.__arena?.umpires?.length, null, { timeout: 180000 });
await p.evaluate(async () => { await window.__arena.ready; });
await p.addStyleTag({ content: 'main>*:not(.world){display:none!important}.world-shade{display:none!important}' });
// A slow pan (the camera moves every frame), focus on the striker.
await p.evaluate(() => { const A = window.__arena; let t = 0; A.ballVisibility.setReplay(true, { x: -0.65, y: 1, z: 9.5 });
  const tick = () => { t += 1 / 60; A.debug = { pos: [6 * Math.sin(t * 2), 2.2, 2 + 6 * Math.cos(t * 2)], look: [-0.65, 1, 9.5] }; if (t < 5) requestAnimationFrame(tick); }; tick(); });
await p.waitForTimeout(1500);
await p.screenshot({ path: 'test-results/shots/s8-replay.png' });
const info = await p.evaluate(() => { const i = window.__arena.renderer.info.render; return [i.calls, i.triangles]; });
await p.evaluate(() => window.__arena.ballVisibility.setReplay(false));
await p.waitForTimeout(500);
console.log(JSON.stringify({ replay: info, live: await p.evaluate(() => { const i = window.__arena.renderer.info.render; return [i.calls, i.triangles]; }), errs }));
await b.close();
