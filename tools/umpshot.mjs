// Graphics V2: the two umpires (bowler's end and square leg), dev debug camera. Dev server on :45173.
import { chromium } from '@playwright/test';
const b = await chromium.launch({ channel: 'chrome', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const p = await b.newPage({ viewport: { width: 480, height: 400 } });
const errors = []; p.on('pageerror', e => errors.push(String(e).slice(0, 200))); p.on('console', m => { if (/umpire/.test(m.text())) errors.push(m.text().slice(0, 300)); });
await p.goto('http://127.0.0.1:45173/?seed=2026');
await p.waitForFunction(() => window.__arena?.umpires?.length === 2, null, { timeout: 120000 });
await p.addStyleTag({ content: 'main>*:not(.world){display:none!important}.world-shade{display:none!important}' });
const n = await p.evaluate(() => window.__arena.umpires?.length ?? 0);
for (const [tag, pos, look] of [['bowlend', [3.5, 1.5, -17], [-0.4, 1.0, -12.2]], ['sqleg', [9.5, 1.5, 5.5], [14, 1.0, 9.2]]]) {
  await p.evaluate(([pos, look]) => { window.__arena.debug = { pos, look }; }, [pos, look]);
  await p.waitForTimeout(1800);
  await p.screenshot({ path: `test-results/shots/ump-${tag}.png` });
}
console.log(JSON.stringify({ umpires: n, errors }));
await b.close();
