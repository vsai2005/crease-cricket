// One fixed debug-camera frame (dev server :45173), for fast look iteration.
// Usage: node tools/viewshot.mjs <out.png> <gfx> <px,py,pz> <lx,ly,lz> [w=1280] [h=720]
import { chromium } from '@playwright/test';
const [out, gfx = 'ultra', pos = '0,9,-40', look = '0,1.2,9', w = 1280, h = 720] = process.argv.slice(2);
const b = await chromium.launch({ channel: 'chrome', args: ['--use-angle=d3d11', '--ignore-gpu-blocklist'] });
const p = await b.newPage({ viewport: { width: +w, height: +h } });
await p.goto(`http://127.0.0.1:45173/?gfx=${gfx}&dscale=0`);
await p.waitForFunction(() => window.__arena?.umpires?.length, null, { timeout: 180000 });
await p.evaluate(async () => { await window.__arena.ready; await window.__arena.extrasReady; });
await p.addStyleTag({ content: 'main>*:not(.world){display:none!important}.world-shade{display:none!important}' });
await p.evaluate(([pos, look]) => { window.__arena.debug = { pos, look }; }, [pos.split(',').map(Number), look.split(',').map(Number)]);
await p.evaluate(() => new Promise(r => { let k = 0; const f = () => (++k >= 8 ? r() : requestAnimationFrame(f)); requestAnimationFrame(f); }));
await p.screenshot({ path: out });
await b.close();
