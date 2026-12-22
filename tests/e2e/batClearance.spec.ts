// Players fix (Sai): the bat never passes through the batter's legs or pads, on any frame of the stance or the strokes.
// Blade (bat shoulder -> toe, 3 cm half thickness) vs thigh (8 cm) and shin + pad (9.5 cm) capsules.
import { expect, test } from '@playwright/test';

test('bat clear of the legs and pads on every stance and stroke frame', async ({ page }) => {
  test.setTimeout(300_000);
  await page.goto('/?seed=2026&gfx=performance&dscale=0');
  await page.waitForFunction(() => (window as any).__arena?.umpires?.length, null, { timeout: 180_000 });
  await page.evaluate(async () => { await (window as any).__arena.ready; });
  const worst: Record<string, number> = {};
  for (const hand of ['right','left'] as const) {
    await page.evaluate(h=>(window as any).__arena.setHandedness(h),hand);
    for (const shot of ['stance', 'straight', 'cover', 'pull', 'sweep', 'defend', 'loft', 'cut', 'backdefend', 'leave']) {
      let min = Infinity;
      for (let i = 0; i <= 30; i++) {
        await page.evaluate(([s, i]) => { const A = (window as any).__arena; A.debug = { pos: [3, 1.5, 7], look: [-0.6, 1, 9.5], leaveT: s === 'leave' ? Number(i)*1.1/30 : undefined, shot: s === 'stance' ? 'straight' : s, progress: s === 'stance' ? 0 : (i as number) / 30 }; if (s === 'stance') A.idleClock = (i as number) * 0.06; }, [shot, i] as const);
        await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
        min = Math.min(min, await page.evaluate(() => {
          const A = (window as any).__arena, V = A.camera.position.constructor, rig = A.batter.rig, piv = A.batPivot;
          piv.updateMatrixWorld(true);
          const toW = (y: number) => piv.localToWorld(new V(0, y, 0)), blade = [toW(-0.13), toW(-0.78)], bone = (n: string) => rig.b(n).getWorldPosition(new V());
          const seg = (a1: any, a2: any, b1: any, b2: any) => { let m = Infinity; for (let k = 0; k <= 30; k++) { const p = a1.clone().lerp(a2, k / 30), d = b2.clone().sub(b1), t = Math.max(0, Math.min(1, p.clone().sub(b1).dot(d) / d.lengthSq())); m = Math.min(m, p.distanceTo(b1.clone().addScaledVector(d, t))); } return m; };
          let c = Infinity;
          for (const s of ['l', 'r']) {
            c = Math.min(c, seg(blade[0], blade[1], bone('thigh_' + s), bone('calf_' + s)) - 0.08 - 0.03);
            c = Math.min(c, seg(blade[0], blade[1], bone('calf_' + s), bone('foot_' + s)) - 0.095 - 0.03);
          }
          return c;
        }));
      }
      worst[hand+' '+shot] = min;
    }
  }
  console.log(worst);
  test.info().annotations.push({ type: 'bat clearance (m)', description: JSON.stringify(worst) });
  for (const [shot, c] of Object.entries(worst)) expect(c, shot).toBeGreaterThan(-0.005); // 5 mm sampling tolerance
});
