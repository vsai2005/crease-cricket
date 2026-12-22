// Frames of the bowler during the walk-back to the mark (ready phase), from a side camera that follows him
// (overrides the director's camera after each render). Dev server on :45173.
import { chromium } from '@playwright/test';
const b = await chromium.launch({ channel: 'chrome', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const p = await b.newPage({ viewport: { width: 640, height: 400 } });
await p.goto('http://127.0.0.1:45173/?seed=2026');
await p.waitForFunction(() => !document.querySelector('.primary')?.disabled, null, { timeout: 90000 });
await p.click('.primary'); await p.waitForTimeout(300); await p.click('.primary'); await p.waitForTimeout(800);
await p.addStyleTag({ content: 'main>*:not(.world){display:none!important}.world-shade{display:none!important}' });
await p.evaluate(() => {
  const a = window.__arena, r = a.renderer, orig = r.render.bind(r);
  r.render = (scene, cam) => { const bw = a.bowler.root.position; cam.position.set(bw.x + 5.5, 1.4, bw.z); cam.lookAt(bw.x, 1.0, bw.z); cam.updateMatrixWorld(); orig(scene, cam); };
});
await p.keyboard.press('Space'); await p.waitForTimeout(1600); await p.keyboard.press('Space');
const tag = process.argv[2] ?? 'walk';
for (let i = 0; i < 26; i++) {
  await p.waitForTimeout(450);
  if (i >= 8 && i % 2 === 0) await p.screenshot({ path: `test-results/shots/${tag}-${i}.png` });
}
await b.close();
