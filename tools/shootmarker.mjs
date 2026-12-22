// Pitch indicator visual check (no camera needed): plays Quick-match deliveries with keyboard input, screenshots the
// predicted-bounce ring after release and after the bounce, and prints the engine's predicted vs actual first bounce
// and whether any marker was visible after pitching. Needs `npx vite --host 127.0.0.1 --port 45173` (dev: __arena).
// Usage: node tools/shootmarker.mjs [balls]
import { chromium } from '@playwright/test';
const balls = +(process.argv[2] ?? 4);
const b = await chromium.launch({ channel: 'chrome', args: ['--enable-unsafe-swiftshader'] });
const p = await b.newPage({ viewport: { width: 1280, height: 760 } });
const errs = []; p.on('pageerror', e => errs.push(e.message));
await p.goto('http://127.0.0.1:45173/?seed=2026');
await p.waitForFunction(() => !document.querySelector('.primary')?.disabled, null, { timeout: 90000 });
await p.click('.primary'); await p.waitForTimeout(300); await p.click('.primary'); await p.waitForTimeout(800);
const st = () => p.evaluate(() => { const a = window.__arena, g = a?.scene.getObjectByName('PitchMarker'), n = document.getElementById('game-state'); return { phase: n.dataset.phase, ring: !!g?.visible, ringAt: g ? [+g.position.x.toFixed(3), +g.position.z.toFixed(3)] : null }; });
for (let i = 0; i < balls; i++) {
  let s = await st();
  for (let k = 0; k < 200 && s.phase !== 'bowling'; k++) { await p.waitForTimeout(50); s = await st(); }
  let seenRing = null, afterBounceRing = false, shotA = false;
  for (let k = 0; k < 400; k++) {
    s = await st();
    if (s.ring && !seenRing) { seenRing = s.ringAt; await p.screenshot({ path: `test-results/shots/marker-${i}-release.png` }); shotA = true; }
    if (s.phase === 'result' || s.phase === 'ready' || s.phase === 'complete') break;
    await p.waitForTimeout(15);
  }
  await p.screenshot({ path: `test-results/shots/marker-${i}-after.png` });
  afterBounceRing = (await st()).ring;
  console.log('ball', i, 'ring seen at', JSON.stringify(seenRing), '| ring visible at result:', afterBounceRing, shotA ? '' : '(no ring: full toss or disabled)');
  for (let k = 0; k < 200; k++) { s = await st(); if (s.phase === 'ready' || s.phase === 'complete') break; await p.waitForTimeout(50); }
  if (s.phase === 'ready') await p.keyboard.press('Space');
}
console.log('page errors:', errs.length ? errs : 'none');
await b.close();
