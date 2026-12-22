// Physics V3: check that Jolt loads in the browser game and the wicket bodies drive the stumps. Dev server on :45173.
import { chromium } from '@playwright/test';
const b = await chromium.launch({ channel: 'chrome', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const p = await b.newPage({ viewport: { width: 640, height: 360 } });
const errors = [];
p.on('pageerror', e => errors.push(String(e).slice(0, 300)));
p.on('console', m => { if (m.type() === 'error') errors.push(m.text().slice(0, 300)); });
await p.goto('http://127.0.0.1:45173/?seed=2026');
await p.waitForFunction(() => window.__arena?.batter, null, { timeout: 180000 });
await p.waitForTimeout(3000);
const info = await p.evaluate(() => {
  const s = window.__snap;
  const keys = s ? Object.keys(s).filter(k => /stump|bail|wicket|physics/i.test(k)) : [];
  return { keys, sample: s ? JSON.stringify(Object.fromEntries(keys.map(k => [k, s[k]]))).slice(0, 400) : null };
});
await p.screenshot({ path: 'test-results/shots/jolt-check.png' });
console.log(JSON.stringify({ info, errors }));
await b.close();
