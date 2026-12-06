// Graphics V2: the bowling action at its key phases (dev debug camera, side-on), one strip of frames.
// Usage: node tools/bowlaction.mjs <tag>. Dev server on :45173.
import { chromium } from '@playwright/test';
const tag = process.argv[2] ?? 'bowl';
const b = await chromium.launch({ channel: 'chrome', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const p = await b.newPage({ viewport: { width: 420, height: 420 } });
await p.goto('http://127.0.0.1:45173/');
await p.waitForFunction(() => window.__arena?.bowler, null, { timeout: 120000 });
await p.addStyleTag({ content: 'main>*:not(.world){display:none!important}.world-shade{display:none!important}' });
for (const t of [0, 0.3, 0.55, 0.7333, 1.0, 1.4]) {
  await p.evaluate((t) => { const bw = window.__arena.bowler.root.position; window.__arena.debug = { pos: [bw.x - 6, 1.3, bw.z + 0.4], look: [bw.x, 1.05, bw.z + 0.4], bowlT: t }; }, t);
  await p.waitForTimeout(1800);
  await p.screenshot({ path: `test-results/shots/${tag}-${String(t).replace('.', '_')}.png` });
}
await b.close();
