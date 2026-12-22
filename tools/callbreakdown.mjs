// Per-object draw calls in one rendered frame of the phone-landscape match view (dev server :45173).
// Usage: node tools/callbreakdown.mjs [gfx=balanced]
import { chromium } from '@playwright/test';
const gfx = process.argv[2] ?? 'balanced';
const b = await chromium.launch({ channel: 'chrome', args: ['--use-angle=d3d11', '--ignore-gpu-blocklist'] });
const p = await b.newPage({ viewport: { width: 844, height: 390 }, deviceScaleFactor: 3, hasTouch: true, isMobile: true });
await p.goto(`http://127.0.0.1:45173/?seed=2026&gfx=${gfx}`);
const qm = p.getByRole('button', { name: 'Quick match' }); await qm.waitFor({ timeout: 180000 }); while (!(await qm.isEnabled())) await p.waitForTimeout(200); await qm.tap();
const st = p.getByRole('button', { name: /Start the (over|match)/ }); await st.waitFor({ timeout: 180000 }); while (!(await st.isEnabled())) await p.waitForTimeout(200); await st.tap();
await p.waitForTimeout(5000);
const r = await p.evaluate(() => new Promise(done => {
  const A = window.__arena, R = A.renderer, counts = {};
  const orig = R.renderBufferDirect.bind(R);
  let on = false;
  R.renderBufferDirect = (camera, scene, geometry, material, object, group) => {
    if (on) { let o = object, top = (o.name || o.type) + ':' + (material.name || material.type) + (R.getRenderTarget() === A.sun?.shadow?.map ? ':SHADOW' : ''); while (o.parent && o.parent !== A.scene) { o = o.parent; } const key = (top + ' <' + (o.name || o.type) + '>').slice(0, 70); counts[key] = (counts[key] ?? 0) + 1; }
    return orig(camera, scene, geometry, material, object, group);
  };
  requestAnimationFrame(() => { on = true; requestAnimationFrame(() => { on = false; R.renderBufferDirect = orig;
    done({ calls: R.info.render.calls, top: Object.entries(counts).sort((a, b) => b[1] - a[1]).slice(0, 25) }); }); });
}));
console.log(r.calls); for (const [k, v] of r.top) console.log(v, k);
await b.close();
