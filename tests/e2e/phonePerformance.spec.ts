import { expect, test } from '@playwright/test';
import type { Stadium } from '../../apps/web/src/stadium';

test.use({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, hasTouch: true, isMobile: true });

test('portrait touch controls, rendering budget and memory under 4x CPU throttling', async ({ page }) => {
  test.setTimeout(240_000);
  const errors: string[] = [];
  page.on('pageerror', e => errors.push(e.message));
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
  await page.goto('/');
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
    expect(stats.width).toBeLessThanOrEqual(390);
    expect(stats.height).toBeLessThanOrEqual(844);
    expect(stats.overflow).toBeLessThanOrEqual(0);
    await page.screenshot({ path: 'test-results/hq/pass7/phone-' + stage + '.png', scale: 'css' });
  };
  await snapshot('lobby');
  await page.getByRole('button', { name: 'Open settings' }).tap();
  await expect(page.getByLabel('Graphics').locator('option:checked')).toContainText('Performance');
  await page.getByLabel('Battery saver').check();
  await page.getByLabel('Automatic next delivery').uncheck();
  await page.getByLabel('Voice commentary').uncheck();
  await page.getByRole('button', { name: 'Save settings' }).tap();
  await quick.tap();
  await expect(page.getByLabel('Control mode')).toBeInViewport();
  await snapshot('setup');
  await page.getByRole('button', { name: 'Start the over' }).tap();
  const controls = page.getByRole('group', { name: 'Manual batting controls' });
  await expect(controls).toBeVisible({ timeout: 45_000 });
  for (const name of [/Direction joystick/, 'Front Foot', 'Back Foot', 'Advance', 'Leave', 'Loft']) {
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
  expect(await page.evaluate(() => {
    const label = document.querySelector('.delivery-label')!.getBoundingClientRect();
    const meters = document.querySelector('.bat-meters')!.getBoundingClientRect();
    return label.bottom <= meters.top;
  })).toBe(true);
  await snapshot('ready');
  await page.getByRole('button', { name: 'Play front-foot shot or start delivery' }).tap({ position: { x: 190, y: 100 } });
  await expect(page.locator('#game-state')).toHaveAttribute('data-phase', 'bowling', { timeout: 10_000 });
  const rate = await page.evaluate(async () => {
    const a = (window as unknown as { __arena: Stadium }).__arena;
    let count = 0;
    const draw = a.draw;
    a.draw = (...args) => { count++; draw.apply(a, args); };
    const start = performance.now();
    await new Promise(resolve => setTimeout(resolve, 4000));
    a.draw = draw;
    return count * 1000 / (performance.now() - start);
  });
  console.log('[phone] draws/s', rate);
  expect(rate).toBeGreaterThan(0);
  expect(rate).toBeLessThanOrEqual(31);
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
