// Graphics V3 step 3: cost of the sun shadow pass on the real GPU. Same page, alternating shadows on / off (forced
// update every frame) in 2 s windows, to beat run-to-run noise. Also counts shadow casters and their triangles.
// Usage: node tools/shadowcost.mjs [gfx=ultra] [rounds=6]. Dev server on :45173.
import { chromium } from '@playwright/test';
const [gfx = 'ultra', rounds = '6'] = process.argv.slice(2);
const b = await chromium.launch({ channel: 'chrome', args: ['--ignore-gpu-blocklist', '--enable-gpu', '--disable-gpu-vsync', '--disable-frame-rate-limit'] });
const p = await b.newPage({ viewport: { width: 1280, height: 720 } });
await p.goto(`http://127.0.0.1:45173/?seed=2026&gfx=${gfx}`);
await p.waitForFunction(() => window.__arena?.umpires?.length, null, { timeout: 180000 });
await p.evaluate(async () => { await window.__arena.ready; });
await p.addStyleTag({ content: 'main>*:not(.world){display:none!important}.world-shade{display:none!important}' });
await p.evaluate(() => { window.__arena.debug = { pos: [0, 7.5, -34], look: [0, 0.8, 9] }; });
await p.waitForTimeout(3000);
const casters = await p.evaluate(() => {
  let n = 0, tris = 0, crowd = 0;
  window.__arena.scene.traverse(o => { if (o.isMesh && o.castShadow && o.visible) { n++; const g = o.geometry, c = g.index ? g.index.count : g.attributes.position.count; tris += c / 3 * (o.isInstancedMesh ? o.count : 1); if (o.isInstancedMesh) crowd++; } });
  return { casters: n, casterTriangles: Math.round(tris), instancedCasters: crowd, mapSize: window.__arena.sun.shadow.mapSize.x };
});
const window_ = on => p.evaluate(on => new Promise(resolve => {
  const r = window.__arena.renderer; r.shadowMap.enabled = on;
  window.__arena.scene.traverse(o => { if (o.material) [].concat(o.material).forEach(m => { m.needsUpdate = true; }); });
  const dts = []; let last = 0; let warm = 20;
  const tick = now => { r.shadowMap.needsUpdate = true; if (warm > 0) { warm--; last = now; requestAnimationFrame(tick); return; }
    dts.push(now - last); last = now; if (dts.length < 60) requestAnimationFrame(tick); else { dts.sort((a, b) => a - b); resolve(dts[30]); } };
  requestAnimationFrame(tick);
}), on);
const on = [], off = [];
for (let i = 0; i < +rounds; i++) { on.push(await window_(true)); off.push(await window_(false)); }
const med = a => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)];
console.log(JSON.stringify({ gfx, ...casters, onMs: on.map(v => +v.toFixed(1)), offMs: off.map(v => +v.toFixed(1)), medianOn: +med(on).toFixed(1), medianOff: +med(off).toFixed(1), shadowPassMs: +(med(on) - med(off)).toFixed(1) }));
await b.close();
