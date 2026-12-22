// Graphics V3: screenshot one debug camera view. Usage: node tools/gfxshot.mjs <out.png> <gfx> <tod> <px,py,pz> <lx,ly,lz>
// Additional views can follow as <out.png> <px,py,pz> <lx,ly,lz> triples for the same tier and time.
// Add --batter <tag> last for the four batter shots in the same session. Dev server on :45173.
import { chromium } from '@playwright/test';
import { captureBatterShots } from './battershots.mjs';
const [out, tier = 'ultra', tod = 'day', pos = '0,7.5,-34', look = '0,0.8,9', ...extraViews] = process.argv.slice(2);
const batterIndex = extraViews.indexOf('--batter');
let batterTag;
if (batterIndex !== -1) {
  if (batterIndex !== extraViews.length - 2) throw new Error('--batter <tag> must be last');
  [, batterTag] = extraViews.splice(batterIndex, 2);
}
if (extraViews.length % 3) throw new Error('Each additional view needs an output path, eye and target');
const gfx = tier === 'high' ? 'balanced' : tier;
const views = [[out, pos, look]];
for (let i = 0; i < extraViews.length; i += 3) views.push(extraViews.slice(i, i + 3));
const b = await chromium.launch({ channel: 'chrome', args: ['--ignore-gpu-blocklist'] });
try {
  const p = await b.newPage({ viewport: { width: 1280, height: 720 } });
  const errors = []; p.on('pageerror', e => errors.push(String(e).slice(0, 300))); p.on('console', m => { if (m.type() === 'error') errors.push(m.text().slice(0, 300)); });
  await p.goto(`http://127.0.0.1:45173/?seed=2026&gfx=${gfx}&tod=${tod}&dscale=0`, { waitUntil: 'domcontentloaded', timeout: 120_000 });
  await p.waitForFunction(() => window.__arena?.umpires?.length, null, { timeout: 180000 });
  await p.evaluate(async () => { await window.__arena.ready; });
  await p.addStyleTag({ content: 'main>*:not(.world){display:none!important}.world-shade{display:none!important}' });
  for (const [path, eye, target] of views) {
    await p.evaluate(v => { window.__arena.debug = v; }, { pos: eye.split(',').map(Number), look: target.split(',').map(Number) });
    await p.waitForTimeout(2500);
    await p.screenshot({ path });
    console.log(JSON.stringify({ out: path, info: await p.evaluate(() => { const i = window.__arena.renderer.info.render; return [i.calls, i.triangles]; }), errors }));
  }
  if (batterTag) await captureBatterShots(p, batterTag);
} finally {
  await b.close();
}
