// Motion V3 performance probe: free-bat practice with a fake camera file, body tracking on or off, reading the
// on-screen diagnostics (real MediaPipe inference + real body pipeline on this machine). Headless Chrome, so render
// timing is NOT representative of a real GPU; inference and processing times are real for this laptop.
// Usage: BODY=balanced|off node tools/v3perf.mjs <video.y4m> [samples]   (needs the HTTPS preview on :45174)
import { chromium } from '@playwright/test';
const video = process.argv[2], samples = +(process.argv[3] ?? 6), body = process.env.BODY ?? 'balanced';
const b = await chromium.launch({ channel: 'chrome', args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', `--use-file-for-fake-video-capture=${video}`] });
const p = await (await b.newContext({ viewport: { width: 1280, height: 720 }, permissions: ['camera'], ignoreHTTPSErrors: true })).newPage();
const errs = []; p.on('pageerror', e => errs.push(e.message));
await p.goto(`${process.env.URL || 'https://192.168.29.200:45174/'}?seed=2026&body=${body}`);
await p.waitForFunction(() => !document.querySelector('.primary')?.disabled, null, { timeout: 90000 });
await p.click('.primary'); await p.waitForTimeout(300);
await p.selectOption('select >> nth=2', 'camera'); await p.selectOption('select >> nth=5', 'free');
await p.click('.primary'); await p.waitForTimeout(500); await p.click('text=Enable camera');
await p.waitForFunction(() => !!document.querySelector('.score-hud'), null, { timeout: 120000 });
await p.click('.diag-toggle');
const rows = [];
for (let i = 0; i < samples; i++) {
  await p.waitForTimeout(2500);
  const t = await p.evaluate(() => document.querySelector('.diag-body')?.innerText || '');
  const grab = (re) => { const m = t.match(re); return m ? +m[1] : null; };
  const row = { poses: grab(/poses ([\d.]+)\/s/), inferMs: grab(/Inference (\d+) ms/), inferP95: grab(/p95 (\d+)\)/), camToPose: grab(/Camera→pose (\d+) ms/), fps: grab(/FPS game (\d+)/), bodyMs: grab(/process ([\d.]+) ms/), root: (t.match(/Root \(est\., m, cam x\/up\/away\) ([^·]+)/) || [])[1]?.trim() ?? null, feet: (t.match(/Feet L ([^\n]+)/) || [])[1] ?? null };
  rows.push(row); console.log(JSON.stringify(row));
}
const mem = await p.evaluate(() => performance.memory ? Math.round(performance.memory.usedJSHeapSize / 1048576) : null);
const med = (k) => { const v = rows.map(r => r[k]).filter(x => x !== null).sort((a, c) => a - c); return v.length ? v[Math.floor(v.length / 2)] : null; };
console.log('SUMMARY body=' + body, JSON.stringify({ poses: med('poses'), inferMs: med('inferMs'), inferP95: med('inferP95'), camToPose: med('camToPose'), fps: med('fps'), bodyMs: med('bodyMs'), heapMB: mem, pageErrors: errs.length }));
await b.close();
