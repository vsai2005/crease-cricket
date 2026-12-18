// Webcam-mode play frames with a fake camera video (tools/makeavatarvideo.mjs). Dev server :45173.
// Usage: node tools/camplayshots.mjs <video.y4m> <tag> [count=16] [out] [query]
import { chromium } from '@playwright/test';
import { mkdirSync } from 'node:fs';
const [video, tag = 'cam', n = '16', out = 'test-results/camplay', query = ''] = process.argv.slice(2);
mkdirSync(out, { recursive: true });
const b = await chromium.launch({ channel: 'chrome', args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', `--use-file-for-fake-video-capture=${video}`] });
const p = await (await b.newContext({ viewport: { width: 1280, height: 720 }, permissions: ['camera'] })).newPage();
const errs = []; p.on('pageerror', e => errs.push(String(e).slice(0, 300))); p.on('console', m => { if (m.type() === 'error') errs.push(m.text().slice(0, 300)); });
await p.goto(`http://127.0.0.1:45173/${query}`);
await p.waitForFunction(() => !document.querySelector('.primary')?.disabled, null, { timeout: 180000 });
await p.click('.primary'); await p.waitForTimeout(300);
await p.selectOption('select >> nth=2', 'camera'); await p.selectOption('select >> nth=5', 'match');
await p.click('.primary'); await p.waitForTimeout(500);
await p.screenshot({ path: `${out}/${tag}-00-setup.png` });
await p.click('text=Enable camera');
await p.waitForFunction(() => !!document.querySelector('.score-hud'), null, { timeout: 180000 });
for (let i = 1; i <= +n; i++) {
  await p.waitForTimeout(+(process.env.STEP ?? 1200));
  const s = await p.evaluate(() => { const s = window.__snap, a = window.__arena; return `${s?.phase}-${s?.stage ?? ''}|q=${a?.quality}|pr=${a?.renderer?.getPixelRatio?.().toFixed(2)}`; });
  console.log(i, s);
  await p.screenshot({ path: `${out}/${tag}-${String(i).padStart(2, '0')}-${s.split('|')[0]}.png` });
}
console.log(JSON.stringify({ errs: errs.slice(0, 20) }));
await b.close();
