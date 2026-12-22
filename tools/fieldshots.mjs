// Graphics V2: fielder catch and throw at stages (dev debug modes 'catch' for the keeper (fielder 0), 'throw' for
// fielder 1), side view. Usage: node tools/fieldshots.mjs <tag>. Dev server on :45173.
import { chromium } from '@playwright/test';
const tag = process.argv[2] ?? 'field';
const b = await chromium.launch({ channel: 'chrome', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const p = await b.newPage({ viewport: { width: 320, height: 360 } });
await p.goto('http://127.0.0.1:45173/?seed=2026' + (process.env.SHOT_QUERY ? '&' + process.env.SHOT_QUERY : ''));
await p.waitForFunction(() => window.__arena?.fielders?.length, null, { timeout: 120000 });
await p.addStyleTag({ content: 'main>*:not(.world){display:none!important}.world-shade{display:none!important}' });
let n = 0;
for (const [mode, idx, k] of [['throw', 1, 0.2], ['throw', 1, 0.48], ['throw', 1, 0.62], ['throw', 1, 0.9], ['catch', 0, 0], ['catch', 0, 0.6]]) {
  await p.evaluate(([mode, idx, k]) => { const f = window.__arena.fielders[idx].root.position; window.__arena.debug = { pos: [f.x + 4.5, 1.1, f.z + 0.5], look: [f.x, 0.95, f.z], mode, k }; }, [mode, idx, k]);
  await p.waitForTimeout(1600);
  await p.screenshot({ path: `test-results/shots/${tag}-${n++}.png` });
}
await b.close();
