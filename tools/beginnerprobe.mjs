// Playability V4 Beginner probe: camera match play (default Beginner) with a fake camera. Per delivery: the game-time
// rate near the bat (slow motion should give ~0.5 game s per wall s), the swing-now ring's opacity and size there, a
// screenshot, and the verdict text. Needs the dev server on :45173. Usage: node tools/beginnerprobe.mjs <avatar.y4m> [deliveries=2]
import { chromium } from '@playwright/test';
import fs from 'node:fs';
const [video, nArg] = process.argv.slice(2), N = +(nArg ?? 2);
const b = await chromium.launch({ channel: 'chrome', headless: !process.env.HEADED, args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', `--use-file-for-fake-video-capture=${video}`, '--enable-unsafe-swiftshader'] });
const p = await (await b.newContext({ viewport: { width: 1280, height: 720 }, permissions: ['camera'] })).newPage();
const errs = []; p.on('pageerror', e => errs.push(e.message));
await p.goto('http://127.0.0.1:45173/?seed=2026');
await p.waitForFunction(() => !document.querySelector('.primary')?.disabled, null, { timeout: 120000 });
await p.click('.primary'); await p.waitForTimeout(300);
await p.selectOption('select >> nth=2', 'camera'); await p.selectOption('select >> nth=5', 'match');
const control = await p.evaluate(() => [...document.querySelectorAll('select')].map(s => s.value).join(','));
await p.click('.primary'); await p.waitForTimeout(500); await p.click('text=Enable camera');
await p.waitForFunction(() => !!document.querySelector('.score-hud'), null, { timeout: 180000 });
const out = [];
for (let k = 0; k < N; k++) {
  await p.waitForFunction(() => { const s = window.__snap; return s?.phase === 'bowling' && s.releaseTime !== undefined && s.time > s.contactTime - 0.3 && s.time < s.contactTime - 0.1; }, null, { timeout: 180000, polling: 'raf' });
  const r = await p.evaluate(async () => {
    const t0 = window.__snap.time, w0 = performance.now();
    await new Promise(res => setTimeout(res, 120));
    const rate = (window.__snap.time - t0) / ((performance.now() - w0) / 1000);
    const ring = document.querySelector('.swing-ring'), cs = ring ? getComputedStyle(ring) : null;
    return { rate: +rate.toFixed(2), ringOpacity: cs ? +(+cs.opacity).toFixed(2) : null, ringPx: cs ? Math.round(parseFloat(cs.width)) : null, speedKmh: Math.round(window.__snap.deliverySpeed * 3.6) };
  });
  if (r.rate > 0.2 && !fs.existsSync('test-results/shots/beginner-ring.png')) { fs.mkdirSync('test-results/shots', { recursive: true }); fs.writeFileSync('test-results/shots/beginner-ring.png', await p.screenshot()); }
  r.verdict = await p.waitForFunction(() => document.querySelector('.verdict-flash')?.textContent || (window.__snap?.phase !== 'bowling' && window.__snap?.verdict?.kind) || null, null, { timeout: 120000, polling: 100 }).then(h => h.jsonValue()).catch(() => null);
  await p.waitForFunction(() => window.__snap?.phase !== 'bowling', null, { timeout: 120000 });
  out.push(r);
}
const swings = await p.evaluate(() => window.__swings ?? []);
console.log(JSON.stringify({ control, deliveries: out, swings, errors: errs.length ? errs : 'none' }));
await b.close();
