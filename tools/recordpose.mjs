// Record the raw pose frames (real MediaPipe inference) the motion pipeline receives from a fake camera file, plus the
// tracker options, as JSON lines, for offline replay of the body / root pipeline (tests can replay them deterministically).
// Needs the dev server on :45173. Usage: node tools/recordpose.mjs <video.y4m> <seconds> <out.jsonl>
import { chromium } from '@playwright/test';
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
const video = resolve(process.argv[2]), secs = +(process.argv[3] ?? 30), out = process.argv[4];
const b = await chromium.launch({ channel: 'chrome', headless: !process.env.HEADED, args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', `--use-file-for-fake-video-capture=${video}`] });
const p = await (await b.newContext({ viewport: { width: 1280, height: 720 }, permissions: ['camera'] })).newPage();
await p.goto('http://127.0.0.1:45173/?seed=2026&body=balanced');
await p.waitForFunction(() => !document.querySelector('.primary')?.disabled, null, { timeout: 90000 });
await p.click('.primary'); await p.waitForTimeout(300);
await p.selectOption('select >> nth=2', 'camera'); await p.selectOption('select >> nth=5', 'free');
await p.click('.primary'); await p.waitForTimeout(500); await p.click('text=Enable camera');
await p.waitForFunction(() => !!window.__lastPose, null, { timeout: 120000 });
await p.evaluate(() => {
  window.__frames = []; let last = -1;
  setInterval(() => { const f = window.__lastPose?.frame; if (!f || f.timestamp === last) return; last = f.timestamp; window.__frames.push({ timestamp: f.timestamp, aspectRatio: f.aspectRatio, capabilities: f.capabilities, landmarks: Array.from(f.landmarks, v => Math.round(v * 1e5) / 1e5), ...(f.world ? { world: Array.from(f.world, v => Math.round(v * 1e5) / 1e5) } : {}) }); }, 4);
});
await p.waitForTimeout(secs * 1000);
const frames = await p.evaluate(() => window.__frames);
const opts = await p.evaluate(() => { const o = window.__motion?.tracker?.options; return o ? JSON.parse(JSON.stringify(o)) : null; });
writeFileSync(out, [JSON.stringify({ options: opts }), ...frames.map(f => JSON.stringify(f))].join('\n'));
console.log('frames', frames.length, 'in', secs, 's ->', out, '| options', JSON.stringify(opts));
await b.close();
