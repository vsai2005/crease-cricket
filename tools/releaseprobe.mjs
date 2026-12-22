// Exact-frame release gates for both actions, with optional live-render sampling. For each observed delivery, distance between the bowler's rendered hand and the rendered ball on
// the first frame the real ball is shown (release), plus the hand-ball distance on the frame before. Needs the dev server
// (`npx vite --host 127.0.0.1 --port 45173`). Usage: node tools/releaseprobe.mjs [balls] [difficulty]
import { chromium } from '@playwright/test';
import { checkBowling } from './bowling-checks.mjs';
const balls = +(process.argv[2] ?? 0), diff = process.argv[3] ?? '';
const b = await chromium.launch({ channel: 'chrome', args: ['--enable-unsafe-swiftshader'] });
try {
  const p = await b.newPage({ viewport: { width: 1280, height: 760 } });
  const errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.goto('http://127.0.0.1:45173/?seed=2026');
  await p.waitForFunction(() => window.__arena?.bowler && !document.querySelector('.primary')?.disabled, null, { timeout: 90000 });
  const gates = await checkBowling(p);
  console.log(JSON.stringify(gates, null, 2));
  if (gates.failures.length) process.exitCode = 1;
  if (balls > 0) {
    await p.click('.primary'); await p.waitForTimeout(300);
    if (diff) await p.selectOption('select >> nth=0', diff);
    await p.click('.primary');
    await p.evaluate(() => {
      const a = window.__arena, out = window.__rel = []; let prevHand = null, prevVis = true;
      const tick = () => {
        const n = document.getElementById('game-state');
        // The ball as drawn in the bowler's fingers (HandBall), else the hand bone.
        const hand = new a.ball.position.constructor(); (a.bowler.root.getObjectByName('HandBall') ?? a.bowler.rig.b('hand_r')).getWorldPosition(hand);
        const vis = a.ball.visible, ball = a.ball.position.clone();
        if (vis && !prevVis && n.dataset.phase === 'bowling') out.push({ t: +n.dataset.time, d: hand.distanceTo(ball), dPrev: prevHand ? prevHand.distanceTo(ball) : null, hand: hand.toArray().map(v => +v.toFixed(2)), ball: ball.toArray().map(v => +v.toFixed(2)) });
        prevVis = vis; prevHand = hand; requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    });
    const t0 = Date.now();
    while (Date.now() - t0 < 30000 * balls) { const n = await p.evaluate(() => window.__rel.length); if (n >= balls) break; await p.waitForTimeout(250); }
    const rel = await p.evaluate(() => window.__rel);
    console.log('release fit', JSON.stringify(await p.evaluate(() => window.__arena.releaseFit)));
    for (const r of rel) console.log(`release t=${r.t.toFixed(2)} first shown ball vs hand ${(r.d * 100).toFixed(1)} cm; vs in-hand ball one frame earlier ${(r.dPrev * 100).toFixed(1)} cm hand ${r.hand} ball ${r.ball}`);
    if (rel.length < balls) process.exitCode = 1;
    if (process.env.SHOT) await p.screenshot({ path: process.env.SHOT });
  }
  console.log('page errors:', errs.length ? errs : 'none');
  if (errs.length) process.exitCode = 1;
} finally {
  await b.close();
}
