// Same flow as the e2e "six-ball over completes and resets" test, with a longer budget and per-ball timing, for slow
// software-rendered machines. Dev server on :45173. Usage: node tools/overcheck.mjs [budgetSeconds=360]
import { chromium } from '@playwright/test';
const budget = +(process.argv[2] ?? 360) * 1000;
const b = await chromium.launch({ channel: 'chrome', args: ['--enable-unsafe-swiftshader'] });
const p = await b.newPage({ viewport: { width: 1280, height: 720 } });
const errs = []; p.on('pageerror', e => errs.push(e.message));
await p.goto('http://127.0.0.1:45173/?seed=2026');
await p.getByRole('button', { name: 'Quick match' }).waitFor({ state: 'visible', timeout: 120000 });
await p.waitForFunction(() => !document.querySelector('.primary')?.disabled, null, { timeout: 120000 });
await p.getByRole('button', { name: 'Quick match' }).click();
await p.getByLabel('Match length').selectOption('1');
await p.getByRole('button', { name: 'Start the over' }).click();
await p.keyboard.press('Digit6');
const t0 = Date.now();
await p.evaluate(() => {
  window.__ov = { balls: [], fps: [] }; let last = '';
  const timer = setInterval(() => {
    const n = document.getElementById('game-state'); if (!n) return;
    const ph = n.dataset.phase;
    if (ph === 'bowling' && last !== 'bowling') window.__ov.balls.push(performance.now());
    window.__ov.fps.push(window.__arena?.fps ?? 0);
    if (ph === 'complete') { clearInterval(timer); return; }
    if (ph === 'bowling' && Number(n.dataset.time) >= Number(n.dataset.contact) - .04) document.dispatchEvent(new KeyboardEvent('keydown', { code: 'Space', bubbles: true }));
    last = ph;
  }, 15);
});
await p.locator('.results').waitFor({ state: 'visible', timeout: budget });
const secs = (Date.now() - t0) / 1000;
const deliveries = await p.locator('.result-balls>span').count();
const score = await p.locator('.result-score').innerText();
await p.getByRole('button', { name: 'Play another over' }).click();
await p.locator('.score').filter({ hasText: /^0\s*\/\s*0$/ }).waitFor({ timeout: 30000 }); // score bar renders 0/0
const ov = await p.evaluate(() => { const b = window.__ov.balls, f = window.__ov.fps.filter(x => x > 0).sort((a, c) => a - c); return { gaps: b.slice(1).map((t, i) => +((t - b[i]) / 1000).toFixed(1)), fpsMedian: f[f.length >> 1] }; });
console.log(JSON.stringify({ secs: +secs.toFixed(0), deliveries, score: score.replace(/\s+/g, ' '), ...ov, reset: true, errors: errs }));
await b.close();
