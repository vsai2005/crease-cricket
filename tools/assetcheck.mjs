// Graphics V2: light check that the compressed (meshopt + KTX2) assets load and draw. One small headless page; reports
// page errors, failed requests, draw calls / triangles / textures and a small screenshot. Dev server on :45173.
// Usage: node tools/assetcheck.mjs [tag]
import { chromium } from '@playwright/test';
const tag = process.argv[2] ?? 'assets';
const b = await chromium.launch({ channel: 'chrome', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const p = await b.newPage({ viewport: { width: 640, height: 360 } });
const errors = [], failed = [];
p.on('pageerror', e => errors.push(String(e).slice(0, 300)));
p.on('console', m => { if (m.type() === 'error') errors.push(m.text().slice(0, 300)); });
p.on('requestfailed', r => failed.push(r.url()));
p.on('response', r => { if (r.status() >= 400) failed.push(`${r.status()} ${r.url()}`); });
await p.goto('http://127.0.0.1:45173/?seed=2026');
await p.waitForFunction(() => window.__arena?.batter, null, { timeout: 120000 });
await p.waitForTimeout(2500);
const info = await p.evaluate(() => { const r = window.__arena.renderer?.info; return r ? { calls: r.render.calls, triangles: r.render.triangles, textures: r.memory.textures, geometries: r.memory.geometries } : null; });
await p.screenshot({ path: `test-results/shots/${tag}.png` });
console.log(JSON.stringify({ info, errors, failed }));
await b.close();
