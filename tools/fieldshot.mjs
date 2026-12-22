// Realism loop round 2: screenshot fielding moments (catch / collect / dive) to check visuals against the new fielding
// statistics. Keyboard play (no camera) to keep memory low. Dev server on :45173. Usage: node tools/fieldshot.mjs [tries=8]
import { chromium } from '@playwright/test';
import fs from 'node:fs';
const tries = +(process.argv[2] ?? 8);
const b = await chromium.launch({ channel: 'chrome', headless: true, args: ['--enable-unsafe-swiftshader'] });
const p = await (await b.newContext({ viewport: { width: 1280, height: 720 } })).newPage();
const errs = []; p.on('pageerror', e => errs.push(e.message));
await p.goto('http://127.0.0.1:45173/?seed=2026');
await p.waitForFunction(() => !document.querySelector('.primary')?.disabled, null, { timeout: 120000 });
await p.click('.primary'); await p.waitForTimeout(300);
await p.click('.primary'); await p.waitForTimeout(1500);
fs.mkdirSync('test-results/shots', { recursive: true });
const shots = [];
for (let k = 0; k < tries && shots.length < 3; k++) {
  await p.keyboard.press(k % 2 ? 'Digit6' : 'Digit2'); // loft / cover
  await p.waitForFunction(() => window.__snap?.phase === 'ready', null, { timeout: 60000 }).catch(() => {});
  await p.keyboard.press('Space');
  await p.waitForFunction(() => { const s = window.__snap; return s?.phase === 'bowling' && s.time > s.contactTime - 0.12; }, null, { timeout: 60000, polling: 'raf' }).catch(() => {});
  await p.keyboard.press('Space');
  const got = await p.waitForFunction(() => { const ev = (window.__events ?? []).find(e => ['catch', 'collect', 'dive', 'drop'].includes(e.type) && e.fielder !== undefined && e.fielder !== 0 && e.fielder !== 1);
    if (ev) { window.__freeze = true; return ev.type + ':' + ev.fielder; } return window.__snap?.phase === 'result' ? 'none' : false; }, null, { timeout: 30000, polling: 'raf' }).then(h => h.jsonValue()).catch(() => 'timeout');
  if (got && got !== 'none' && got !== 'timeout') { await p.waitForTimeout(300); const f = `test-results/shots/field-${shots.length}-${got.replace(':', '-')}.png`; fs.writeFileSync(f, await p.screenshot()); shots.push(f); }
  await p.evaluate(() => { window.__freeze = false; });
  await p.waitForFunction(() => window.__snap?.phase === 'ready' || window.__snap?.phase === 'result', null, { timeout: 60000 }).catch(() => {});
  await p.waitForTimeout(2500);
}
console.log(JSON.stringify({ shots, errors: errs.length ? errs : 'none' }));
await b.close();
