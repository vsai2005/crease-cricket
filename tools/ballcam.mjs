// Phase 1 (playability): ball readability in CAMERA play, the mode players actually use. A fake camera (privacy-safe
// avatar clip) drives real camera play with deliveries; the adaptive render tier settles as it does for a player.
// For each delivery, screenshots at release, mid-flight and near the bat; in each, the projected ball and the pixels
// that actually show it: "ball pixels" = clearly red pixels (the ball's colour) within 3x the projected radius, as an
// equivalent diameter in CSS px, and the luminance contrast of those pixels against a ring around them.
// Needs the dev server on :45173. Usage: node tools/ballcam.mjs <avatar.y4m> [deliveries=3] [query] [tag]
import { chromium } from '@playwright/test';
const [video, nArg, query = '', tag = 'x'] = process.argv.slice(2), N = +(nArg ?? 3);
const b = await chromium.launch({ channel: 'chrome', headless: !process.env.HEADED, args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', `--use-file-for-fake-video-capture=${video}`, '--enable-unsafe-swiftshader'] });
const p = await (await b.newContext({ viewport: { width: 1280, height: 720 }, permissions: ['camera'] })).newPage();
const errs = []; p.on('pageerror', e => errs.push(e.message));
await p.goto(`http://127.0.0.1:45173/?seed=2026&${query}`);
await p.waitForFunction(() => !document.querySelector('.primary')?.disabled, null, { timeout: 120000 });
await p.click('.primary'); await p.waitForTimeout(300);
await p.selectOption('select >> nth=2', 'camera'); await p.selectOption('select >> nth=5', 'match');
await p.click('.primary'); await p.waitForTimeout(500); await p.click('text=Enable camera');
await p.waitForFunction(() => !!document.querySelector('.score-hud'), null, { timeout: 180000 });
await p.waitForTimeout(Number(process.env.SETTLE ?? 20000)); // let the adaptive tier settle as it does in play
const where = () => p.evaluate(() => {
  const a = window.__arena, s = window.__snap, c = a.camera, r = a.renderer.domElement.getBoundingClientRect();
  const v = a.ball.position.clone().project(c), d = a.ball.position.distanceTo(c.position);
  const radiusPx = 0.036 / (d * Math.tan(c.fov * Math.PI / 360)) * (r.height / 2);
  return { x: (v.x + 1) / 2 * r.width + r.left, y: (1 - v.y) / 2 * r.height + r.top, z: a.ball.position.z, radiusPx, visible: a.ball.visible, stage: s?.stage, phase: s?.phase,
    tier: window.__adaptive?.tier?.name, scale: window.__adaptive?.tier?.scale, stadiumScale: a.renderKnobs?.scale, fps: a.fps };
});
async function measure(label) {
  const w = await where(); const shot = await p.screenshot();
  const m = await p.evaluate(async ({ b64, w }) => {
    const img = await createImageBitmap(await (await fetch('data:image/png;base64,' + b64)).blob());
    const cv = new OffscreenCanvas(img.width, img.height), g = cv.getContext('2d'); g.drawImage(img, 0, 0);
    const R = Math.max(6, Math.ceil(w.radiusPx * 3)), x0 = Math.round(w.x) - R, y0 = Math.round(w.y) - R, S = 2 * R + 1;
    const d = g.getImageData(x0, y0, S, S).data; let n = 0, lb = 0; const ring = [];
    const lum = (i) => 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2];
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
      const i = (y * S + x) * 4, rr = d[i], gg = d[i + 1], bb = d[i + 2], dist = Math.hypot(x - R, y - R);
      if (dist <= R && rr > 110 && rr > 1.7 * gg && rr > 1.7 * bb) { n++; lb += lum(i); }
      else if (dist > R * 0.8 && dist <= R) ring.push(lum(i));
    }
    const lr = ring.reduce((a, c) => a + c, 0) / Math.max(1, ring.length);
    return { ballPx: n, eqDiameterPx: +(2 * Math.sqrt(n / Math.PI)).toFixed(1), ballLum: n ? Math.round(lb / n) : null, bgLum: Math.round(lr) };
  }, { b64: shot.toString('base64'), w });
  return { label, z: +w.z.toFixed(1), projectedDiameterPx: +(2 * w.radiusPx).toFixed(1), ...m, tier: w.tier, scale: w.scale, stadiumScale: w.stadiumScale, fps: w.fps, png: shot };
}
const out = [];
// Freeze game time in-page the frame the ball enters each zone (dev-only __freeze; frames keep drawing), then measure.
for (let k = 0; k < N; k++) {
  for (const [label, lo, hi] of [['release', -9, -6], ['mid', -1, 1.5], ['bat', 6, 8.5]]) {
    await p.evaluate(([lo, hi]) => { window.__hit = false; const tick = () => { const a = window.__arena, z = a.ball.position.z;
      if (a.ball.visible && window.__snap?.stage === 'delivery' && z > lo && z < hi) { window.__freeze = true; window.__hit = true; return; } requestAnimationFrame(tick); }; requestAnimationFrame(tick); }, [lo, hi]);
    await p.waitForFunction(() => window.__hit, null, { timeout: 120000 });
    await p.waitForTimeout(400); // two drawn frames at the frozen time
    const r = await measure(label); out.push(r);
    if (k === 0) { const fs = await import('node:fs'); fs.mkdirSync('test-results/shots', { recursive: true }); fs.writeFileSync(`test-results/shots/ballcam-${tag}-${label}.png`, r.png); }
    delete r.png;
    await p.evaluate(() => { window.__freeze = false; });
  }
  await p.waitForFunction(() => window.__snap?.phase !== 'bowling', null, { timeout: 120000 });
}
for (const r of out) console.log(JSON.stringify(r));
console.log(JSON.stringify({ errors: errs.length ? errs : 'none' }));
await b.close();
