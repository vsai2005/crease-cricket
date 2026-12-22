// Graphics V2: a batting shot at backlift / contact / follow-through / finish (dev debug: shot + progress), side-on
// from the off side, saved as one strip. Usage: node tools/shotstrip.mjs <shot> <tag>. Dev server on :45173.
import { chromium } from '@playwright/test';
import { writeFileSync } from 'node:fs';
const [shot = 'straight', tag = 'shot'] = process.argv.slice(2);
const b = await chromium.launch({ channel: 'chrome', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const p = await b.newPage({ viewport: { width: 360, height: 420 } });
await p.goto('http://127.0.0.1:45173/?seed=2026');
await p.waitForFunction(() => window.__arena?.batter, null, { timeout: 120000 });
await p.addStyleTag({ content: 'main>*:not(.world){display:none!important}.world-shade{display:none!important}' });
const frames = [];
for (const pr of [0.17, 0.42, 0.6, 0.72]) {
  await p.evaluate(([shot, pr]) => { const r = window.__arena.batter.root.position; window.__arena.debug = { pos: [r.x - 5.2, 1.0, r.z - 0.5], look: [r.x, 0.8, r.z - 0.5], shot, progress: pr }; }, [shot, pr]);
  await p.waitForTimeout(1700);
  frames.push(await p.screenshot());
}
for (let i = 0; i < frames.length; i++) writeFileSync(`test-results/shots/${tag}-${i}.png`, frames[i]);
await b.close();
