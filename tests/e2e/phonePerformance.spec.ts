import { expect, test } from '@playwright/test';
import type { Stadium } from '../../apps/web/src/stadium';

test.use({ viewport: { width: 844, height: 390 }, deviceScaleFactor: 3, hasTouch: true, isMobile: true });

test('landscape touch controls, rendering budget and memory under 4x CPU throttling', async ({ page }) => {
  test.setTimeout(240_000);
  const errors: string[] = [];
  page.on('pageerror', e => errors.push(e.message));
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
  await page.goto('/?seed=2026');
  const quick = page.getByRole('button', { name: 'Quick match' });
  await expect(quick).toBeEnabled({ timeout: 150_000 });
  const snapshot = async (stage: string) => {
    await cdp.send('HeapProfiler.collectGarbage');
    const heap = await cdp.send('Runtime.getHeapUsage');
    const stats = await page.evaluate(() => {
      const a = (window as unknown as { __arena: Stadium }).__arena;
      const { width, height } = a.renderer.domElement;
      return { width, height, scale: a.renderScale, ...a.renderer.info.memory,
        overflow: document.documentElement.scrollWidth - innerWidth };
    });
    console.log('[phone]', JSON.stringify({ stage, ...heap, ...stats }));
    // Deliberate change: up to 2 pixels per CSS pixel (PHONE_DENSITY; it was 1, which a phone shows as blocks), and never
    // more, although this screen has 3. In play it starts at three quarters of that.
    const density = stage === 'lobby' || stage === 'setup' ? 2 : 1.5;
    expect(stats.width).toBeLessThanOrEqual(844 * density);
    expect(stats.height).toBeLessThanOrEqual(390 * density);
    expect(stats.overflow).toBeLessThanOrEqual(0);
    await page.screenshot({ path: 'test-results/hq/pass7/phone-' + stage + '.png', scale: 'css' });
  };
  await snapshot('lobby');
  await page.getByRole('button', { name: 'Open settings' }).tap();
  await expect(page.getByLabel('Graphics').locator('option:checked')).toHaveText('Auto \u00b7 smooth and sharp');
  await page.getByLabel('Battery saver').check();
  await page.getByLabel('Automatic next delivery').uncheck();
  await page.getByLabel('Voice commentary').uncheck();
  await page.getByRole('button', { name: 'Save settings' }).tap();
  await quick.tap();
  await expect(page.getByLabel('Control mode')).toBeInViewport();
  await snapshot('setup');
  await page.getByRole('button', { name: /Start the (over|match)/ }).tap();
  const controls = page.getByRole('group', { name: 'Manual batting controls' });
  await expect(controls).toBeVisible({ timeout: 45_000 });
  // Controls v3 (deliberate): Easy is the default style, so a new player sees Hit and Defend.
  for (const name of [/Direction joystick/, 'Hit', 'Defend', 'Advance', 'Loft']) {
    const button = controls.getByRole('button', { name });
    await expect(button).toBeInViewport({ ratio: 1 });
    expect(await button.evaluate(b => {
      const r = b.getBoundingClientRect();
      return Math.min(r.width, r.height) >= 56 && b.contains(document.elementFromPoint(r.x+r.width/2, r.y+r.height/2));
    })).toBe(true);
  }
  const stick = controls.getByRole('button', { name: /Direction joystick/ });
  const initial = await stick.getAttribute('aria-label');
  await stick.tap({ position: { x: 20, y: 40 } });
  await expect(stick).not.toHaveAttribute('aria-label', initial!);
  const loft = controls.getByRole('button', { name: 'Loft' });
  await loft.tap();
  await expect(loft).toHaveAttribute('aria-pressed', 'true');
  // No batting meters by default (timing bar off, confidence meter removed): nothing covers the batter.
  expect(await page.locator('.bat-meters').count()).toBe(0);
  await snapshot('ready');
  await page.getByRole('button', { name: 'Play a shot (tap, or swipe in its direction) or start delivery' }).tap({ position: { x: 422, y: 60 } });
  await expect(page.locator('#game-state')).toHaveAttribute('data-phase', 'bowling', { timeout: 10_000 });
  const sample = await page.evaluate(async () => {
    const a = (window as unknown as { __arena: Stadium }).__arena;
    const draw = a.draw;
    const frames: number[] = [];
    let maxCalls = 0;
    const start = performance.now();
    a.draw = (...args) => {
      draw.apply(a, args);
      frames.push(performance.now() - start);
      maxCalls = Math.max(maxCalls, a.renderer.info.render.calls);
    };
    try {
      await new Promise(resolve => setTimeout(resolve, 4000));
      const elapsed = performance.now() - start;
      const windows = Array.from({ length: 4 }, (_, i) =>
        frames.filter(ms => ms >= i * 1000 && ms < (i + 1) * 1000).length);
      return { fps: frames.length * 1000 / elapsed, windows, maxCalls, phone: a.phonePerformance };
    } finally { a.draw = draw; }
  });
  console.log('[phone] speed', JSON.stringify(sample));
  expect(sample.phone).toBe(true);
  expect(sample.maxCalls).toBeGreaterThan(0);
  expect(sample.maxCalls).toBeLessThan(60); // was 80: players are one call each now
  // Wall-clock fps floors flake on a loaded laptop: set PHONE_FPS_FLOOR for a
  // tripwire, PHONE_ACCEPTANCE=1 for the 30 fps / 20 fps-minimum target.
  expect(sample.fps).toBeLessThanOrEqual(31);
  if (process.env.PHONE_FPS_FLOOR) expect(sample.fps).toBeGreaterThanOrEqual(Number(process.env.PHONE_FPS_FLOOR));
  if (process.env.PHONE_ACCEPTANCE === '1') {
    expect(Math.min(...sample.windows)).toBeGreaterThanOrEqual(20);
    expect(sample.fps).toBeGreaterThanOrEqual(29.5);
  }
  await snapshot('play');
  const hiddenDraws = await page.evaluate(async () => {
    const a = (window as unknown as { __arena: Stadium }).__arena;
    const draw = a.draw;
    let count = 0;
    a.draw = (...args) => { count++; draw.apply(a, args); };
    Object.defineProperty(document, 'hidden', { configurable: true, value: true });
    document.dispatchEvent(new Event('visibilitychange'));
    await new Promise(resolve => setTimeout(resolve, 500));
    a.draw = draw;
    Reflect.deleteProperty(document, 'hidden');
    document.dispatchEvent(new Event('visibilitychange'));
    return count;
  });
  expect(hiddenDraws).toBe(0);
  await expect(page.getByRole('button', { name: 'Resume innings' })).toBeVisible();
  await page.getByRole('button', { name: 'Resume innings' }).tap();
  await expect(page.locator('#game-state')).not.toHaveAttribute('data-phase', 'paused');
  expect(errors).toEqual([]);
});
