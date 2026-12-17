// Graphics V3 step 10: draw-call budget and frame time per graphics tier, in the broadcast view (debug camera).
// Ultra must stay under ~300 draw calls (whole frame: shadow pass, scene, post passes). Frame time (rAF median over 3 s)
// and the dynamic render scale are logged per tier as annotations; they depend on the machine's GPU, so they are
// recorded, not asserted. Run: npx playwright test tests/e2e/graphics-budget.spec.ts (dev server, see playwright.config).
import { expect, test } from '@playwright/test';

const VIEW = { pos: [0, 7.5, -34], look: [0, 0.8, 9] };
const MAX_CALLS = 300;

test.use({ viewport: { width: 1280, height: 720 }, launchOptions: { args: ['--ignore-gpu-blocklist', '--enable-unsafe-swiftshader'] } });

for (const gfx of ['performance', 'balanced', 'ultra'] as const) {
  test(`graphics budget: ${gfx}`, async ({ page }, testInfo) => {
    test.setTimeout(240_000);
    const errors: string[] = [];
    page.on('pageerror', e => errors.push(String(e)));
    await page.goto(`/?gfx=${gfx}`);
    await page.waitForFunction(() => (window as any).__arena?.umpires?.length, null, { timeout: 180_000 });
    await page.evaluate(async (v) => { const a = (window as any).__arena; await a.ready; a.debug = v; }, VIEW);
    await page.waitForTimeout(1500);
    const sample = await page.evaluate(() => new Promise<{ calls: number; triangles: number; medianMs: number; scale: number }>(resolve => {
      const dts: number[] = []; let last = performance.now(); const end = last + 3000;
      const tick = (now: number) => {
        dts.push(now - last); last = now;
        if (now < end) { requestAnimationFrame(tick); return; }
        dts.sort((a, b) => a - b);
        const a = (window as any).__arena, info = a.renderer.info.render;
        resolve({ calls: info.calls, triangles: info.triangles, medianMs: +dts[Math.floor(dts.length / 2)].toFixed(1), scale: a.renderScale });
      };
      requestAnimationFrame(tick);
    }));
    testInfo.annotations.push({ type: 'gfx', description: `${gfx}: ${sample.calls} calls, ${sample.triangles} triangles, frame ${sample.medianMs} ms, render scale ${sample.scale}` });
    console.log(`[graphics-budget] ${gfx}`, JSON.stringify(sample));
    if (gfx === 'performance') {
      const low = await page.evaluate(() => {
        const a = (window as any).__arena, post = a.ballVisibility.post;
        return { tier: post.tier, composer: !!post.composer, ao: !!post.ao,
          passes: post.replayPasses.length, shadows: a.renderer.shadowMap.enabled, map: !!a.sun.shadow.map };
      });
      expect(low).toEqual({ tier: 'off', composer: false, ao: false, passes: 0, shadows: false, map: false });
    }
    expect(errors).toEqual([]);
    expect(sample.calls).toBeGreaterThan(50);
    expect(sample.calls).toBeLessThan(MAX_CALLS);
  });
}

test.describe('phone display pass', () => {
  test.use({ viewport: { width: 844, height: 390 }, deviceScaleFactor: 3, hasTouch: true, isMobile: true });
  test('ball aids keep the low-tier drawing buffer at the scene resolution', async ({ page }) => {
    await page.goto('/?gfx=performance');
    await page.waitForFunction(() => (window as any).__arena);
    const sizes = await page.evaluate(async () => {
      const a = (window as any).__arena;
      await a.ready;
      a.setDynamicScale(.75);
      return ['natural', 'enhanced', 'high', 'natural'].map(mode => {
        a.setBallVisibility(mode);
        const { width, height } = a.renderer.domElement;
        return [a.renderer.getPixelRatio(), width, height];
      });
    });
    expect(sizes).toEqual(Array(4).fill([.75, 633, 292]));
  });
});
