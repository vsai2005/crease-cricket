// Stage 6 sustained (soak) test: camera free-bat play with a fake camera for N minutes, one JSON line per minute with
// that minute's pose rate, inference / sample-age percentiles, long gaps, render fps and JS heap. Automated only (not a
// human session). Usage: HEADED=1 node tools/soak.mjs <video.y4m> [minutes] > soak.jsonl
import { chromium } from '@playwright/test';
const [video, minArg] = process.argv.slice(2), minutes = +(minArg ?? 30);
const b = await chromium.launch({ channel: 'chrome', headless: !process.env.HEADED, args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', `--use-file-for-fake-video-capture=${video}`, '--enable-precise-memory-info', ...(process.env.HEADED ? ['--window-position=-2400,0'] : [])] });
const p = await (await b.newContext({ viewport: { width: 1280, height: 720 }, permissions: ['camera'] })).newPage();
let errors = 0; p.on('pageerror', () => errors++);
await p.goto('http://127.0.0.1:45173/?seed=2026');
await p.waitForFunction(() => !document.querySelector('.primary')?.disabled, null, { timeout: 120000 });
await p.click('.primary'); await p.waitForTimeout(300);
await p.selectOption('select >> nth=2', 'camera'); await p.selectOption('select >> nth=5', 'free');
await p.click('.primary'); await p.waitForTimeout(500); await p.click('text=Enable camera');
await p.waitForFunction(() => !!document.querySelector('.score-hud'), null, { timeout: 180000 });
await p.evaluate(() => { window.__soak = { res: window.__motion.stats.results, t: performance.now(), gi: window.__motion.stats.gaps.length }; });
for (let m = 1; m <= minutes; m++) {
  await p.waitForTimeout(60000);
  const row = await p.evaluate(() => {
    const s = window.__motion.stats, k = window.__soak, now = performance.now();
    const pct = (v, q) => { const x = [...v].sort((a, b) => a - b); return x.length ? +x[Math.min(x.length - 1, Math.floor(x.length * q))].toFixed(1) : null; };
    const tail = (a) => a.slice(-600), gaps = tail(s.gaps);
    const r = { posesPerSec: +((s.results - k.res) * 1000 / (now - k.t)).toFixed(1), inferP50: pct(tail(s.infer), .5), inferP95: pct(tail(s.infer), .95), ageP50: pct(tail(s.ages), .5), ageP95: pct(tail(s.ages), .95), gapMax: pct(gaps, 1), gapOver300: gaps.filter(g => g > 300).length, droppedAfter: s.droppedAfter, renderFps: window.__arena?.fps ?? null, heapMB: performance.memory ? +(performance.memory.usedJSHeapSize / 1048576).toFixed(1) : null, state: document.querySelector('.tracking-chip')?.textContent?.slice(0, 20) };
    window.__soak = { res: s.results, t: now };
    return r;
  });
  console.log(JSON.stringify({ minute: m, ...row, pageErrors: errors }));
}
await b.close();
