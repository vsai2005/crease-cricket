// Bug pass: find long frames on a tier and what changed in them (shader programs compiled, textures uploaded).
// Usage: node tools/hitchprobe.mjs [gfx=ultra] [tod=night] [seconds=10]. Dev server on :45173.
import { chromium } from '@playwright/test';
const [gfx = 'ultra', tod = 'night', secs = '10', knock = ''] = process.argv.slice(2); // knock: shadows | ao | crowd | post
const b = await chromium.launch({ channel: 'chrome', args: ['--ignore-gpu-blocklist', '--enable-gpu', '--disable-gpu-vsync', '--disable-frame-rate-limit'] });
const p = await b.newPage({ viewport: { width: 1280, height: 720 } });
await p.goto(`http://127.0.0.1:45173/?seed=2026&gfx=${gfx}&tod=${tod}&dscale=0`);
await p.waitForFunction(() => window.__arena?.umpires?.length, null, { timeout: 180000 });
await p.evaluate(async () => { await window.__arena.ready; });
await p.addStyleTag({ content: 'main>*:not(.world){display:none!important}.world-shade{display:none!important}' });
await p.evaluate(knock => { const A = window.__arena; A.debug = { pos: [0, 7.5, -34], look: [0, 0.8, 9] };
  if (knock === 'shadows') A.renderer.shadowMap.enabled = false;
  if (knock === 'crowd') A.crowd.visible = false;
  if (knock === 'ao') { const ao = A.ballVisibility.post.ao; if (ao) ao.enabled = false; }
  if (knock === 'post') A.ballVisibility.setPostTier('off');
}, knock);
await p.waitForTimeout(1500);
const t0 = Date.now();
const r = await p.evaluate(secs => new Promise(res => {
  const R = window.__arena.renderer, log = []; let last = performance.now(); const end = last + secs * 1000, start = last;
  const tick = now => { log.push([+(now - start).toFixed(0), +(now - last).toFixed(1), R.info.programs.length, R.info.memory.textures, R.info.memory.geometries]); last = now; if (now < end) requestAnimationFrame(tick); else res(log); };
  requestAnimationFrame(tick);
}), +secs);
const dts = r.map(x => x[1]).sort((a, b) => a - b);
const long = r.filter((x, i) => x[1] > 200 || (i && (x[2] !== r[i - 1][2] || x[3] !== r[i - 1][3])));
console.log(JSON.stringify({ sinceReadyMs: Date.now() - t0, frames: r.length, median: dts[dts.length >> 1], p95: dts[Math.floor(dts.length * .95)], max: dts.at(-1), first: r[0], longOrChanged: long.slice(0, 20) }));
await b.close();
