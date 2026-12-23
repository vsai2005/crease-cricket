// The drawn bat meets the drawn ball (render/meetBall.ts): every stroke, against real deliveries, right- and left-handed.
import { expect, test } from '@playwright/test';

/* eslint-disable @typescript-eslint/no-explicit-any */
for (const hand of ['right', 'left'] as const) test(`the bat is at the ball in every stroke of a ${hand}-hander`, async ({ page }) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 320, height: 240 });
  await page.goto('/?probe=1&seed=11&dscale=0&gfx=performance&tod=day');
  await page.waitForFunction(() => (window as any).__arena?.umpires?.length, null, { timeout: 60_000 });
  await page.evaluate(async () => { await (window as any).__arena.ready; });
  const rows = await page.evaluate(async h => {
    const { CricketGame } = await import(/* @vite-ignore */ '/packages/cricket/index.ts' as string), { meetsAt } = await import(/* @vite-ignore */ '/apps/web/src/render/meetBall.ts' as string), a = (window as any).__arena, draw = a.draw, V = a.batPivot.position.constructor, rows: { clip: string; gap: number; grip: number }[] = [];
    a.draw = () => {}; a.setHandedness(h); const seen = (s: unknown, dt: number) => draw.call(a, s, dt, false, 1000 * dt);
    let seed = 1;
    for (const [shot, clip, angle] of [['straight', 'straight', 0], ['cover', 'cover', 40], ['cover', 'cut', 75], ['pull', 'pull', -80], ['sweep', 'sweep', -60], ['loft', 'loft', 0], ['defend', 'defend', 0], ['defend', 'backdefend', 0]] as const) for (let tries = 0, found = 0; tries < 8 && found < 2; tries++) {
      const g = new CricketGame({ seed: seed++, difficulty: 'club', handedness: h, batControl: 'classic', manualBatting: { inputOffsetMs: 0 } }); let c = 0, hit = false;
      for (let i = 0; i < 8; i++) seen(g.getSnapshot(), 1 / 30); g.start();
      for (let i = 0; i < 900; i++) {
        g.update(1 / 120); const s = g.getSnapshot(), arr = s.manualBatting?.arrival; if (arr) c = arr.contact;
        if (c && !hit && s.time >= c - .11) hit = g.swingManual(shot, clip, angle, c - .09, 1);
        const near = c > 0 && s.time > c - .5; if (near || i % 10 === 0) seen(s, near ? 1 / 120 : 1 / 12);
        const st = s.stroke; if (!st) continue; if (st.quality === 'miss' || !st.meet.reach) break;
        if (s.time < meetsAt(st) - 1 / 240) continue;
        a.batPivot.updateMatrixWorld(true); const top = new V(0, -.13, 0).applyMatrix4(a.batPivot.matrixWorld), blade = new V(0, -.78, 0).applyMatrix4(a.batPivot.matrixWorld).sub(top), ball = a.ball.position.clone(), k = Math.max(0, Math.min(1, ball.clone().sub(top).dot(blade) / blade.lengthSq()));
        rows.push({ clip, gap: ball.distanceTo(top.addScaledVector(blade, k)), grip: a.bottomGripError }); found++; break;
      }
    }
    return rows;
  }, hand);
  console.log(hand, rows.map(r => `${r.clip} ${(r.gap * 100).toFixed(0)}/${(r.grip * 100).toFixed(0)}`).join(' '));
  expect(rows.length).toBeGreaterThan(12);
  // It was about a metre before. One ball in a while is out of the arms' reach, or low for a pull.
  expect(rows.reduce((s, r) => s + r.gap, 0) / rows.length).toBeLessThan(.07);
  for (const r of rows) expect(r.gap, r.clip).toBeLessThan(.2);
});
