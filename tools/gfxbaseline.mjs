// Graphics V3 baseline: for day / night x performance / balanced / ultra, a fixed broadcast view (debug camera):
// screenshot, renderer.info (calls / triangles / textures) and frame time (rAF interval median / p95 over 4 s) on the
// real GPU. Dev server on :45173. Usage: node tools/gfxbaseline.mjs <tag> [tods=day,night] [tiers=performance,balanced,ultra]
// Writes test-results/shots/<tag>-<tod>-<tier>.png and test-results/gfx-<tag>.json.
import { mkdir, writeFile } from 'node:fs/promises';
import { chromium } from '@playwright/test';

const [tag = 'base', tods = 'day,night', tiers = 'performance,balanced,ultra'] = process.argv.slice(2);
const VIEW = { pos: [0, 7.5, -34], look: [0, 0.8, 9] };
await mkdir('test-results/shots', { recursive: true });
const browser = await chromium.launch({ channel: 'chrome', args: ['--ignore-gpu-blocklist', '--enable-gpu', '--disable-gpu-vsync', '--disable-frame-rate-limit'] });
const results = [];
try {
  for (const tod of tods.split(',')) for (const gfx of tiers.split(',')) {
    const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
    const errors = [];
    page.on('pageerror', e => errors.push(String(e).slice(0, 200)));
    page.on('console', m => { if (m.type() === 'error') errors.push(m.text().slice(0, 200)); });
    await page.goto(`http://127.0.0.1:45173/?seed=2026&gfx=${gfx}&tod=${tod}&dscale=0`);
    await page.waitForFunction(() => window.__arena?.batter && window.__arena?.umpires?.length, null, { timeout: 180000 });
    await page.evaluate(async () => { await window.__arena.ready; });
    await page.addStyleTag({ content: 'main>*:not(.world){display:none!important}.world-shade{display:none!important}' });
    await page.evaluate(v => { window.__arena.debug = v; }, VIEW);
    await page.waitForTimeout(3000);
    const sample = await page.evaluate(() => new Promise(resolve => {
      const dts = []; let last = performance.now(); const end = last + 4000;
      const tick = now => { dts.push(now - last); last = now; if (now < end) requestAnimationFrame(tick); else {
        dts.sort((a, b) => a - b);
        const r = window.__arena.renderer;
        resolve({ frames: dts.length, medianMs: +dts[Math.floor(dts.length / 2)].toFixed(2), p95Ms: +dts[Math.floor(dts.length * .95)].toFixed(2),
          calls: r.info.render.calls, triangles: r.info.render.triangles, textures: r.info.memory.textures, geometries: r.info.memory.geometries,
          pixelRatio: r.getPixelRatio(), size: [r.domElement.width, r.domElement.height] });
      } };
      requestAnimationFrame(tick);
    }));
    await page.screenshot({ path: `test-results/shots/${tag}-${tod}-${gfx}.png` });
    results.push({ tod, gfx, ...sample, errors });
    console.log(JSON.stringify({ tod, gfx, ...sample, errors: errors.length }));
    await page.close();
  }
} finally {
  await browser.close();
}
await writeFile(`test-results/gfx-${tag}.json`, JSON.stringify(results, null, 2));
