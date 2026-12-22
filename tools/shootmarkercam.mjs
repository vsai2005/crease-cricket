// Pitch marker in CAMERA play (0.7 render scale, 30 fps cap) on desktop and a small landscape phone viewport, using a
// privacy-safe fake camera (tools/makeavatarvideo.mjs). Screenshots right after release with the marker visible.
// Needs the dev server on :45173. Usage: node tools/shootmarkercam.mjs <video.y4m>
import { chromium, devices } from '@playwright/test';
const video = process.argv[2];
for (const [name, ctxOpts] of [['desktop', { viewport: { width: 1280, height: 720 } }], ['phone', { ...devices['Pixel 7 landscape'] }]]) {
  const b = await chromium.launch({ channel: 'chrome', args: ['--enable-unsafe-swiftshader', '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', `--use-file-for-fake-video-capture=${video}`] });
  const ctx = await b.newContext({ ...ctxOpts, permissions: ['camera'] });
  const p = await ctx.newPage();
  await p.goto('http://127.0.0.1:45173/?seed=2026');
  await p.waitForFunction(() => !document.querySelector('.primary')?.disabled, null, { timeout: 90000 });
  await p.click('.primary'); await p.waitForTimeout(300);
  await p.selectOption('select >> nth=2', 'camera');
  await p.click('.primary'); await p.waitForTimeout(500); await p.click('text=Enable camera');
  await p.waitForFunction(() => !!document.querySelector('.score-hud'), null, { timeout: 120000 });
  let shot = false;
  for (let i = 0; i < 1200 && !shot; i++) {
    const on = await p.evaluate(() => { const g = window.__arena?.scene.getObjectByName('PitchMarker'); return !!g?.visible; });
    if (on) { await p.waitForTimeout(60); await p.screenshot({ path: `test-results/shots/marker-camera-${name}.png` }); shot = true; }
    else await p.waitForTimeout(20);
  }
  const scale = await p.evaluate(() => window.__arena?.renderer?.getPixelRatio?.());
  console.log(name, shot ? 'marker captured' : 'marker NOT seen', '| render pixel ratio', scale);
  await b.close();
}
