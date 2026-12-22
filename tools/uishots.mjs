// UI review: screenshots of the lobby, the match setup card, the play HUD and the results screen (keyboard play, no
// swings, so the innings ends quickly). Dev server on :45173. Usage: node tools/uishots.mjs <tag> [width] [height]
import { chromium } from '@playwright/test';
const [tag = 'ui', w = '1280', h = '720'] = process.argv.slice(2);
const b = await chromium.launch({ channel: 'chrome', args: ['--ignore-gpu-blocklist'] });
const p = await b.newPage({ viewport: { width: +w, height: +h } });
const errs = []; p.on('pageerror', e => errs.push(e.message));
const shot = async name => p.screenshot({ path: `test-results/shots/${tag}-${name}.png` });
await p.goto('http://127.0.0.1:45173/?seed=2026&gfx=balanced');
await p.waitForFunction(() => !document.querySelector('.primary')?.disabled, null, { timeout: 120000 });
await p.waitForTimeout(1500); await shot('lobby');
await p.click('.primary'); await p.waitForTimeout(700); await shot('setup');
await p.click('.primary'); await p.waitForTimeout(6000); await shot('play');
// Fast-forward: no swings; the 1-over innings ends after six balls.
await p.waitForFunction(() => document.querySelector('.result-score'), null, { timeout: 240000 }).catch(() => {});
await p.waitForTimeout(1500); await shot('results');
console.log(JSON.stringify({ errs }));
await b.close();
