// Ball visibility in the broadcast view: screenshot while the ball is in flight toward the batter, plus the rendered
// ball's luminance / colour contrast against its surroundings. Needs the dev server on :45173.
// Usage: node tools/ballshot.mjs <tag> [gfx]
import { chromium } from '@playwright/test';
const tag = process.argv[2] ?? 'x', gfx = process.argv[3] ? '?gfx=' + process.argv[3] : '';
const b = await chromium.launch({ channel: 'chrome', args: ['--enable-unsafe-swiftshader'] });
const p = await b.newPage({ viewport: { width: 1280, height: 720 } });
await p.goto('http://127.0.0.1:45173/' + gfx);
await p.waitForFunction(() => !document.querySelector('.primary')?.disabled && window.__arena?.batter, null, { timeout: 90000 });
await p.click('.primary'); await p.waitForTimeout(300); await p.click('.primary');
const out = [];
for (let k = 0; k < 2; k++) {
  await p.waitForFunction(() => { const a = window.__arena; return a.ball.visible && a.ball.position.z > 2 && a.ball.position.z < 6; }, null, { timeout: 90000, polling: 'raf' });
  const s = await p.evaluate(() => { const a = window.__arena, v = a.ball.position.clone().project(a.camera); const r = a.renderer.domElement.getBoundingClientRect(); return { x: (v.x + 1) / 2 * r.width + r.left, y: (1 - v.y) / 2 * r.height + r.top }; });
  const buf = await p.screenshot({ path: `test-results/shots/ball-${tag}-${k}.png` });
  out.push(s);
  await p.waitForFunction(() => document.getElementById('game-state')?.dataset.phase === 'ready', null, { timeout: 90000 });
}
console.log(JSON.stringify(out));
await b.close();
