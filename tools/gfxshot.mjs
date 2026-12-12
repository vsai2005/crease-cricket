// Graphics V3: screenshot one debug camera view. Usage: node tools/gfxshot.mjs <out.png> <gfx> <tod> <px,py,pz> <lx,ly,lz>
// Dev server on :45173. Prints renderer.info for the frame.
import { chromium } from '@playwright/test';
const [out, gfx = 'ultra', tod = 'day', pos = '0,7.5,-34', look = '0,0.8,9'] = process.argv.slice(2);
const b = await chromium.launch({ channel: 'chrome', args: ['--ignore-gpu-blocklist'] });
const p = await b.newPage({ viewport: { width: 1280, height: 720 } });
const errors = []; p.on('pageerror', e => errors.push(String(e).slice(0, 300))); p.on('console', m => { if (m.type() === 'error') errors.push(m.text().slice(0, 300)); });
await p.goto(`http://127.0.0.1:45173/?gfx=${gfx}&tod=${tod}&dscale=0`);
await p.waitForFunction(() => window.__arena?.umpires?.length, null, { timeout: 180000 });
await p.evaluate(async () => { await window.__arena.ready; });
await p.addStyleTag({ content: 'main>*:not(.world){display:none!important}.world-shade{display:none!important}' });
await p.evaluate(v => { window.__arena.debug = v; }, { pos: pos.split(',').map(Number), look: look.split(',').map(Number) });
await p.waitForTimeout(2500);
await p.screenshot({ path: out });
console.log(JSON.stringify({ out, info: await p.evaluate(() => { const i = window.__arena.renderer.info.render; return [i.calls, i.triangles]; }), errors }));
await b.close();
