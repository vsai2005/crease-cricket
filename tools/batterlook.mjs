// Close-up views of the batter character (front face, front body, side body, back) with the dev-only fixed camera
// (window.__arena.debug). Dev server on :45173. Usage: node tools/batterlook.mjs <tag>
import { chromium } from '@playwright/test';
const tag = process.argv[2] ?? 'x';
const b = await chromium.launch({ channel: 'chrome', args: ['--enable-unsafe-swiftshader'] });
const p = await b.newPage({ viewport: { width: 900, height: 900 } });
const errs = []; p.on('pageerror', e => errs.push(e.message));
await p.goto('http://127.0.0.1:45173/?seed=2026&gfx=ultra');
await p.waitForFunction(() => !document.querySelector('.primary')?.disabled && window.__arena?.batter, null, { timeout: 120000 });
await p.click('.primary'); await p.waitForTimeout(300); await p.click('.primary'); await p.waitForTimeout(1500);
await p.evaluate(() => { for (const el of document.querySelectorAll('.score-hud, .bottom-hud, .delivery-label, header, .hud-top, .shot-card, .verdict-flash')) el.style.visibility = 'hidden'; });
const info = await p.evaluate(() => { const a = window.__arena, V = a.ball.position.constructor; const r = a.batter.root.position; const h = a.batter.rig.b('Head').getWorldPosition(new V());
  const helm = []; a.batter.root.traverse(o => { if (o.isMesh || o.isSkinnedMesh) helm.push(o.name); }); return { root: r.toArray(), head: h.toArray().map(v => +v.toFixed(2)), meshes: helm }; });
const [rx, , rz] = info.root, [hx, hy, hz] = info.head;
const views = { face: [[hx, hy + 0.05, hz - 0.9], [hx, hy, hz]], front: [[rx, 1.0, rz - 3.2], [rx, 0.95, rz]], side: [[rx + 3.2, 1.0, rz], [rx, 0.95, rz]], back: [[rx, 1.2, rz + 3.2], [rx, 0.95, rz]] };
for (const [k, [pos, look]] of Object.entries(views)) {
  await p.evaluate(([pos, look]) => { window.__arena.debug = { pos, look }; }, [pos, look]);
  await p.waitForTimeout(700);
  await p.screenshot({ path: `test-results/shots/look-${tag}-${k}.png` });
}
console.log(JSON.stringify({ ...info, errors: errs.length ? errs : 'none' }));
await b.close();
