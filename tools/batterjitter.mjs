// Playability V4: how much the DRAWN batter shakes while the player stands still. Camera play (free bat) with a still
// fake camera (makeavatarvideo STILL=1, a rendered avatar, no real person), sampling the drawn batter's pelvis, head
// and right hand every frame; reports the median frame-to-frame movement (mm) and the RMS spread around the
// mean position (mm). Also the pose rate. Dev server on :45173.
// Usage: node tools/batterjitter.mjs <still.y4m> [seconds=12] [query e.g. body=off]
import { chromium } from '@playwright/test';
const [video, secsArg, query = ''] = process.argv.slice(2), secs = +(secsArg ?? 12);
const b = await chromium.launch({ channel: 'chrome', headless: !process.env.HEADED, args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', `--use-file-for-fake-video-capture=${video}`, '--enable-unsafe-swiftshader'] });
const p = await (await b.newContext({ viewport: { width: 1280, height: 720 }, permissions: ['camera'] })).newPage();
const errs = []; p.on('pageerror', e => errs.push(e.message));
await p.goto(`http://127.0.0.1:45173/?seed=2026&${query}`);
await p.waitForFunction(() => !document.querySelector('.primary')?.disabled, null, { timeout: 120000 });
await p.click('.primary'); await p.waitForTimeout(300);
await p.selectOption('select >> nth=2', 'camera'); await p.selectOption('select >> nth=5', 'free');
await p.click('.primary'); await p.waitForTimeout(500); await p.click('text=Enable camera');
await p.waitForFunction(() => !!document.querySelector('.score-hud'), null, { timeout: 180000 });
await p.waitForTimeout(4000); // calibration and settling
const r0 = await p.evaluate(() => window.__motion?.stats?.results ?? 0);
await p.evaluate(() => {
  const a = window.__arena, V = a.ball.position.constructor, rows = window.__jit = [];
  const tick = () => {
    const w = n => a.batter.rig.b(n).getWorldPosition(new V());
    rows.push({ pelvis: w('pelvis'), head: w('Head'), hand: w('hand_r') });
    if (rows.length < 100000) requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
});
await p.waitForTimeout(secs * 1000);
const out = await p.evaluate(() => {
  const rows = window.__jit.splice(0), res = {};
  for (const k of ['pelvis', 'head', 'hand']) {
    const pts = rows.map(r => r[k]).filter(Boolean); if (pts.length < 10) continue;
    const step = []; for (let i = 1; i < pts.length; i++) { const d = pts[i].distanceTo(pts[i - 1]); if (d > 1e-7) step.push(d); }
    step.sort((x, y) => x - y);
    const m = pts.reduce((s, q) => s.add(q), pts[0].clone().multiplyScalar(0)).multiplyScalar(1 / pts.length);
    const rms = Math.sqrt(pts.reduce((s, q) => s + q.distanceToSquared(m), 0) / pts.length);
    res[k] = { stepMedianMm: +(1000 * (step[step.length >> 1] ?? 0)).toFixed(1), stepP95Mm: +(1000 * (step[Math.floor(step.length * .95)] ?? 0)).toFixed(1), spreadRmsMm: +(1000 * rms).toFixed(1) };
  }
  return { frames: rows.length, ...res };
});
const r1 = await p.evaluate(() => window.__motion?.stats?.results ?? 0);
console.log(JSON.stringify({ query, posesPerSec: +((r1 - r0) / secs).toFixed(1), ...out, errors: errs.length }));
await b.close();
