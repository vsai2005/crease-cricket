// Stage 8A visual review: fixed camera views of the stadium (UI hidden) plus the live broadcast view in keyboard play.
// Needs the dev server on :45173. Usage: node tools/shot8a.mjs <tag> [graphics=balanced]
import { chromium } from '@playwright/test';
const tag = process.argv[2] ?? 'x', q = process.argv[3] ? '?gfx=' + process.argv[3] : '';
const b = await chromium.launch({ channel: 'chrome', args: ['--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const p = await b.newPage({ viewport: { width: 1280, height: 720 } });
const errs = []; p.on('pageerror', e => errs.push(e.message));
await p.goto('http://127.0.0.1:45173/' + q);
await p.waitForFunction(() => !document.querySelector('.primary')?.disabled && window.__arena?.batter, null, { timeout: 90000 });
await p.click('.primary'); await p.waitForTimeout(300); await p.click('.primary');
await p.waitForFunction(() => document.getElementById('game-state')?.dataset.phase === 'bowling', null, { timeout: 60000 });
await p.waitForTimeout(1400);
await p.screenshot({ path: `test-results/shots/8a-${tag}-broadcast.png` });
const views = {
  wide: { pos: [0, 34, 78], look: [0, 0, 0] },
  pitch: { pos: [3.5, 2.2, 13], look: [0, 0, 4] },
  batter: { pos: [2.2, 1.5, 6.6], look: [-0.6, 1.0, 9.5] },
  stands: { pos: [0, 8, -20], look: [-30, 14, -62] },
  sky: { pos: [10, 2, 20], look: [-30, 25, -60] },
};
await p.addStyleTag({ content: 'body *:not(canvas){visibility:hidden !important} canvas{visibility:visible !important}' });
for (const [k, v] of Object.entries(views)) {
  await p.evaluate(v => { window.__arena.debug = { ...v, shot: 'straight', progress: 0 }; }, v);
  await p.waitForTimeout(900);
  await p.screenshot({ path: `test-results/shots/8a-${tag}-${k}.png` });
}
const perf = await p.evaluate(() => { const r = window.__arena.renderer.info; return { calls: r.render.calls, tris: r.render.triangles, textures: r.memory.textures, geoms: r.memory.geometries }; });
console.log('renderer', JSON.stringify(perf), 'errors', errs.length ? errs : 'none');
await b.close();
