// Graphics V3: one fixed set of review views (debug camera) so every round is compared on the same frames.
// Usage: node tools/lookset.mjs <tag> [gfx=ultra] [day|night] [w=1280] [h=720]. Dev server on :45173.
import { mkdir } from 'node:fs/promises';
import { chromium } from '@playwright/test';

const [tag = 'look', gfx = 'ultra', tod = 'day', w = '1280', h = '720'] = process.argv.slice(2);
const VIEWS = [
  ['broadcast', [0, 7.5, -34], [0, 0.8, 9]],       // behind the bowler, TV angle
  ['batter', [-2.6, 1.55, 6.4], [-0.6, 1.0, 9.6]],  // batter close-up, front-on
  ['bowler', [3.2, 1.6, -8.5], [0.6, 1.0, -12]],     // bowler + umpire at the bowler's end
  ['pitch', [2.5, 1.2, -4], [0, 0, 6]],              // pitch surface, crease, stumps
  ['umpire', [9.5, 1.5, 5.5], [14, 1.0, 9.2]],        // square-leg umpire
  ['stadium', [0, 22, 40], [0, 8, -30]],             // wide: stands, roof, floodlights, pavilion
  ['stands', [-20, 4, 0], [-62, 12, 10]],            // stands and crowd close
];
await mkdir('test-results/shots', { recursive: true });
const b = await chromium.launch({ channel: 'chrome', args: ['--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const p = await b.newPage({ viewport: { width: +w, height: +h } });
const errors = [];
p.on('pageerror', e => errors.push(String(e).slice(0, 300)));
p.on('console', m => { if (m.type() === 'error') errors.push(m.text().slice(0, 300)); });
await p.goto(`http://127.0.0.1:45173/?seed=2026&gfx=${gfx}&tod=${tod}`);
await p.waitForFunction(() => window.__arena?.batter && window.__arena?.umpires?.length, null, { timeout: 180000 });
await p.evaluate(async () => { await window.__arena.ready; });
await p.addStyleTag({ content: 'main>*:not(.world){display:none!important}.world-shade{display:none!important}' });
const only = process.env.VIEWS?.split(',');
for (const [name, pos, look] of VIEWS) {
  if (only && !only.includes(name)) continue;
  await p.evaluate(([pos, look]) => { window.__arena.debug = { pos, look }; }, [pos, look]);
  await p.waitForTimeout(2500);
  await p.screenshot({ path: `test-results/shots/${tag}-${name}.png` });
}
const info = await p.evaluate(() => { const r = window.__arena.renderer?.info; return r ? { calls: r.render.calls, triangles: r.render.triangles, textures: r.memory.textures } : null; });
console.log(JSON.stringify({ tag, gfx, tod, info, errors }));
await b.close();
