// Batter close-ups in the real game stance (ready phase, no debug pose): from the bowler's end, side-on, and the
// broadcast batting view. Dev server on :45173. Usage: node tools/battershots.mjs <tag>
import { chromium } from '@playwright/test';
const tag = process.argv[2] ?? 'batter';
const b = await chromium.launch({ channel: 'chrome', args: ['--ignore-gpu-blocklist'] });
const p = await b.newPage({ viewport: { width: 1280, height: 720 } });
await p.goto('http://127.0.0.1:45173/?gfx=ultra&dscale=0');
await p.waitForFunction(() => window.__arena?.umpires?.length, null, { timeout: 180000 });
await p.evaluate(async () => { await window.__arena.ready; });
await p.addStyleTag({ content: 'main>*:not(.world){display:none!important}.world-shade{display:none!important}' });
const views = { bowlerEnd: { pos: [-0.4, 1.5, 3.5], look: [-0.6, 1.0, 9.6] }, side: { pos: [3.2, 1.2, 9.4], look: [-0.6, 0.9, 9.5] }, offSide: { pos: [-4.0, 1.3, 8.6], look: [-0.6, 0.9, 9.6] }, wide: { pos: [-0.3, 2.6, -2], look: [-0.3, 0.9, 11] } };
for (const [k, v] of Object.entries(views)) {
  await p.evaluate(v => { window.__arena.debug = { ...v, shot: 'straight', progress: 0 }; }, v);
  await p.waitForTimeout(900);
  await p.screenshot({ path: `test-results/shots/${tag}-${k}.png` });
}
await b.close();
