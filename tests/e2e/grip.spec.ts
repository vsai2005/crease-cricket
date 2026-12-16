// Realistic players plan step 3: both hands on the handle every frame. The top hand carries the bat (zero error by
// construction); the bottom hand's grip socket must stay within 2 cm of its handle point through every batting clip.
// Run: npx playwright test tests/e2e/grip.spec.ts (dev server, see playwright.config).
import { expect, test } from '@playwright/test';

test('bottom hand within 2 cm of the handle on every frame of every batting clip', async ({ page }) => {
  test.setTimeout(240_000);
  await page.goto('/?gfx=performance&dscale=0');
  await page.waitForFunction(() => (window as any).__arena?.umpires?.length, null, { timeout: 180_000 });
  await page.evaluate(async () => { await (window as any).__arena.ready; });
  const worst: Record<string, number> = {};
  for (const shot of ['straight', 'cover', 'pull', 'sweep', 'defend', 'loft', 'cut', 'backdefend', 'leave']) {
    let max = 0;
    for (let i = 0; i <= 30; i++) {
      await page.evaluate(([s, k]) => { (window as any).__arena.debug = { pos: [3, 1.5, 7], look: [-0.6, 1, 9.5], leaveT: s === 'leave' ? Number(k)*1.1 : undefined, shot: s, progress: k }; }, [shot, i / 30] as const);
      await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
      max = Math.max(max, await page.evaluate(() => (window as any).__arena.bottomGripError as number));
    }
    worst[shot] = max;
  }
  test.info().annotations.push({ type: 'grip', description: JSON.stringify(worst) });
  for (const [shot, e] of Object.entries(worst)) expect(e, shot).toBeLessThan(0.02);
});
