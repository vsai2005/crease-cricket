// Playability V4: swing (Space) when the timing-bar marker reaches the gold zone, as a player would, and record the
// verdict flash and the result for each ball. Keyboard play, dev server on :45173.
// Usage: node tools/goldswing.mjs [balls=6] [difficulty=club] [shotKey=1] [aim=start|centre]
import { chromium } from '@playwright/test';
const balls = +(process.argv[2] ?? 6), diff = process.argv[3] ?? 'club', shotKey = process.argv[4] ?? '1', aim = process.argv[5] ?? 'start';
const b = await chromium.launch({ channel: 'chrome', args: ['--enable-unsafe-swiftshader'] });
const p = await b.newPage({ viewport: { width: 1280, height: 720 } });
const errs = []; p.on('pageerror', e => errs.push(e.message));
await p.goto('http://127.0.0.1:45173/?seed=2026');
await p.waitForFunction(() => !document.querySelector('.primary')?.disabled, null, { timeout: 120000 });
await p.click('.primary'); await p.waitForTimeout(300); await p.selectOption('select >> nth=0', diff); await p.click('.primary');
await p.waitForTimeout(500);
await p.evaluate(([shotKey, aim]) => {
  document.dispatchEvent(new KeyboardEvent('keydown', { code: 'Digit' + shotKey, key: shotKey, bubbles: true }));
  const out = window.__gs = { balls: [] }; let swung = false, last = '', cur = null, seenFlash = '';
  const tick = () => {
    const ph = document.getElementById('game-state')?.dataset.phase, s = window.__snap;
    if (ph === 'bowling' && last !== 'bowling') { swung = false; cur = { flash: null, timing: null, result: null }; out.balls.push(cur); }
    const m = document.querySelector('.timing-track i'), g = document.querySelector('.timing-track .sweetspot');
    if (ph === 'bowling' && !swung && m && g && m.style.opacity === '1') {
      const ml = parseFloat(m.style.left), gl = parseFloat(g.style.left), gw = parseFloat(g.style.width);
      const target = aim === 'centre' ? gl + gw / 2 : gl;
      if (ml >= target) { swung = true; cur.timing = +((s.time - s.contactTime) * 1000).toFixed(0); document.dispatchEvent(new KeyboardEvent('keydown', { code: 'Space', bubbles: true })); }
    }
    const f = document.querySelector('.verdict-flash'); if (f && cur && !cur.flash) cur.flash = f.textContent;
    if (ph === 'result' && last !== 'result' && cur) cur.result = (document.querySelector('.delivery-label h2')?.textContent ?? '') + ' ' + (s?.lastResult?.outcome ?? '');
    last = ph; requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}, [shotKey, aim]);
const t0 = Date.now();
while (Date.now() - t0 < balls * 40000) {
  const n = await p.evaluate(() => window.__gs.balls.filter(x => x.result).length);
  if (n >= balls || await p.locator('.results').isVisible()) break;
  await p.waitForTimeout(200);
}
const gs = await p.evaluate(() => window.__gs.balls);
for (const x of gs) console.log(JSON.stringify(x));
console.log(JSON.stringify({ errors: errs.length ? errs : 'none' }));
await b.close();
