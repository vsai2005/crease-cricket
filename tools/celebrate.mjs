// Stage 8A: boundary celebration shot in keyboard play. Lofts each ball (key 6) with a well-timed swing until a four
// or six, then screenshots the camera director's 'celebrate' shot at its cut and 1.6 s later. Dev server on :45173.
// Usage: node tools/celebrate.mjs [maxBalls=12]
import { chromium } from '@playwright/test';
const maxBalls = +(process.argv[2] ?? 12);
const b = await chromium.launch({ channel: 'chrome', args: ['--enable-unsafe-swiftshader'] });
const p = await b.newPage({ viewport: { width: 1280, height: 720 } });
const errs = []; p.on('pageerror', e => errs.push(e.message));
await p.goto('http://127.0.0.1:45173/?seed=2026');
await p.waitForFunction(() => !document.querySelector('.primary')?.disabled && window.__arena?.batter, null, { timeout: 120000 });
await p.click('.primary'); await p.waitForTimeout(300); await p.click('.primary'); await p.waitForTimeout(500);
await p.evaluate(() => {
  const out = window.__cel = { states: [], balls: 0, cutAt: 0 }; let swung = false, last = '';
  // Through document, not the focused button (the game ignores keys aimed at buttons).
  document.dispatchEvent(new KeyboardEvent('keydown', { code: 'Digit6', key: '6', bubbles: true }));
  const tick = () => {
    const n = document.getElementById('game-state'), ph = n.dataset.phase, t = +n.dataset.time, c = +n.dataset.contact;
    if (ph === 'bowling' && last !== 'bowling') { out.balls++; swung = false; }
    if (ph === 'bowling' && !swung && t >= c - 0.064) { swung = true; document.dispatchEvent(new KeyboardEvent('keydown', { code: 'Space', bubbles: true })); }
    const st = window.__arena.director.state;
    if (out.states.at(-1) !== st) out.states.push(st);
    if (st === 'celebrate' && !out.cutAt) out.cutAt = performance.now();
    if (st === 'replay' && window.__dbgReplay) { const a = window.__arena, sn = window.__snap; (out.rep ??= []).push([a.director.replayShot, a.camera.position.toArray().map(v => +v.toFixed(1)), a.ball.position.toArray().map(v => +v.toFixed(1)), a.ball.visible, +a.camera.fov.toFixed(0)]); }
    last = ph; requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
});
const t0 = Date.now(); let shots = 0, replaySide = false, replayFollow = false;
const st = () => p.evaluate(() => ({ cam: window.__arena.director.state, rs: window.__arena.director.replayShot, bz: window.__arena.ball.position.z, cut: window.__cel.cutAt, balls: window.__cel.balls, done: !!document.querySelector('.results') }));
while (Date.now() - t0 < maxBalls * 25000) {
  const s = await st();
  if (s.cam === 'replay' && s.rs === 'side' && s.bz > 5 && !replaySide) { replaySide = true; await p.screenshot({ path: 'test-results/shots/8a-replay-side.png' }); continue; }
  if (s.cam === 'replay' && s.rs === 'follow' && !replayFollow) { replayFollow = true; await p.waitForTimeout(500); await p.screenshot({ path: 'test-results/shots/8a-replay-follow.png' });
    // Skip the rest of the replay (K): the live result phase continues with the celebration shot.
    await p.evaluate(() => document.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyK', key: 'k', bubbles: true }))); continue; }
  if (s.cut && shots === 0) { await p.waitForTimeout(150); await p.screenshot({ path: 'test-results/shots/8a-celebrate-0.png' }); shots++; await p.waitForTimeout(1500); await p.screenshot({ path: 'test-results/shots/8a-celebrate-1.png' }); shots++; break; }
  if (s.balls > maxBalls || s.done) break;
  await p.waitForTimeout(50);
}
console.log('replay side', replaySide, 'follow', replayFollow);
console.log(JSON.stringify(await p.evaluate(() => window.__cel)), 'shots', shots, 'errors', errs.length ? errs : 'none');
await b.close();
