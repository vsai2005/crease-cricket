// Graphics V2: frames of the bowler's run-up into the delivery from a side camera that follows him (overrides the
// director camera at render). Usage: node tools/runupshots.mjs <tag>. Dev server on :45173.
import { chromium } from '@playwright/test';
const tag = process.argv[2] ?? 'runup';
const b = await chromium.launch({ channel: 'chrome', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const p = await b.newPage({ viewport: { width: 360, height: 360 } });
await p.goto('http://127.0.0.1:45173/?seed=2026');
await p.waitForFunction(() => !document.querySelector('.primary')?.disabled, null, { timeout: 90000 });
await p.click('.primary'); await p.waitForTimeout(300); await p.click('.primary'); await p.waitForTimeout(1500);
await p.addStyleTag({ content: 'main>*:not(.world){display:none!important}.world-shade{display:none!important}' });
await p.evaluate(() => {
  const a = window.__arena, r = a.renderer, orig = r.render.bind(r); window.__frames = [];
  r.render = (scene, cam) => { const bw = a.bowler.root.position; cam.position.set(bw.x - 6, 1.2, bw.z); cam.lookAt(bw.x, 1.0, bw.z); cam.updateMatrixWorld(); orig(scene, cam); };
  window.__freezeAt = null;
});
await p.keyboard.press('Space');
for (let i = 0; i < 9; i++) { await p.waitForTimeout(330); await p.screenshot({ path: `test-results/shots/${tag}-${i}.png` }); }
await b.close();
