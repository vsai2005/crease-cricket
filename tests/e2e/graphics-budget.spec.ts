// Graphics V3 step 10: draw-call budget and frame time per graphics tier, in the broadcast view (debug camera).
// Ultra must stay under ~300 draw calls (whole frame: shadow pass, scene, post passes). Frame time (rAF median over 3 s)
// and the dynamic render scale are logged per tier as annotations; they depend on the machine's GPU, so they are
// recorded, not asserted. Run: npx playwright test tests/e2e/graphics-budget.spec.ts (dev server, see playwright.config).
import { expect, test, type Page } from '@playwright/test';

const VIEW = { pos: [0, 7.5, -34], look: [0, 0.8, 9] };
const MAX_CALLS = 300;

/** What the graphics chip refused to draw. It says so in a whisper: the picture only lacks something (the players had no shadows). */
const refusals = (page: Page) => {
  const said: string[] = [];
  page.on('console', m => { if (/GL_INVALID|INVALID_OPERATION|INVALID_VALUE/.test(m.text())) said.push(m.text().slice(0, 200)); });
  return async () => [...said, ...await page.evaluate(() => { const e = (window as any).__arena.renderer.getContext().getError(); return e ? ['gl error ' + e] : []; })];
};

test.use({ viewport: { width: 1280, height: 720 }, launchOptions: { args: ['--ignore-gpu-blocklist', '--enable-unsafe-swiftshader'] } });

for (const gfx of ['performance', 'balanced', 'ultra'] as const) {
  test(`graphics budget: ${gfx}`, async ({ page }, testInfo) => {
    test.setTimeout(240_000);
    const errors: string[] = [], refused = refusals(page);
    page.on('pageerror', e => errors.push(String(e)));
    await page.goto(`/?seed=2026&gfx=${gfx}`);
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
          shadows: a.renderer.shadowMap.enabled, map: !!a.sun.shadow.map };
      });
      expect(low).toEqual({ tier: 'off', composer: false, ao: false, shadows: false, map: false });
    }
    // A shader that does not compile raises no error: whatever it paints is missing from the picture.
    const broken = await page.evaluate(async () => {
      const a = (window as any).__arena; await a.extrasReady; a.debug = undefined;
      await new Promise(done => setTimeout(done, 500));
      const gl = a.renderer.getContext();
      return a.renderer.info.programs.filter((p: any) => !gl.getProgramParameter(p.program, gl.LINK_STATUS)).map((p: any) => `${p.type} ${p.name}`);
    });
    expect(broken).toEqual([]);
    expect(await refused()).toEqual([]);
    expect(errors).toEqual([]);
    expect(sample.calls).toBeGreaterThan(50);
    expect(sample.calls).toBeLessThan(MAX_CALLS);
  });
}

for (const gfx of ['performance', 'balanced'] as const) {
  test(`a night match: every shader works, the roof answers to a six (${gfx})`, async ({ page }) => {
    test.setTimeout(240_000);
    const errors: string[] = [], refused = refusals(page);
    page.on('pageerror', e => errors.push(String(e)));
    await page.goto(`/?seed=2026&gfx=${gfx}&tod=night`);
    await page.waitForFunction(() => (window as any).__arena?.umpires?.length, null, { timeout: 180_000 });
    const night = await page.evaluate(async () => {
      const a = (window as any).__arena; await a.ready; await a.extrasReady;
      const red = a.roofLights.uniforms.roofGlow.value.clone();
      await new Promise(done => setTimeout(done, 1000));
      for (let i = 0; i < 60; i++) a.roofLights.update('SIX', 1 / 60);
      const gold = a.roofLights.uniforms.roofGlow.value.clone(), gl = a.renderer.getContext();
      return { broken: a.renderer.info.programs.filter((p: any) => !gl.getProgramParameter(p.program, gl.LINK_STATUS)).map((p: any) => `${p.type} ${p.name}`),
        made: ['BoardGlow', 'PhoneTorches', 'Ribbon'].filter(n => a.scene.getObjectByName(n)?.visible), turned: gold.g > 4 * red.g };
    });
    expect(night).toEqual({ broken: [], made: ['BoardGlow', 'PhoneTorches', 'Ribbon'], turned: true });
    expect(await refused()).toEqual([]);
    expect(errors).toEqual([]);
  });
}

test.describe('phone display pass', () => {
  test.use({ viewport: { width: 844, height: 390 }, deviceScaleFactor: 3, hasTouch: true, isMobile: true });
  test('ball aids keep the low-tier drawing buffer at the scene resolution', async ({ page }) => {
    await page.goto('/?seed=2026&gfx=performance');
    await page.waitForFunction(() => (window as any).__arena);
    const sizes = await page.evaluate(async () => {
      const a = (window as any).__arena;
      await a.ready;
      a.setDynamicScale(.85);
      return ['natural', 'enhanced', 'high', 'natural'].map(mode => {
        a.setBallVisibility(mode);
        const { width, height } = a.renderer.domElement;
        return [a.renderer.getPixelRatio(), width, height];
      });
    });
    // Deliberate change: phones draw up to 2 pixels per CSS pixel and start at 85 % of that (render/graphics.ts
    // PHONE_DENSITY, PHONE_START_SCALE). It was one pixel, which a phone shows as blocks, then one and a half.
    expect(sizes).toEqual(Array(4).fill([1.7, 1434, 663]));
  });
});
