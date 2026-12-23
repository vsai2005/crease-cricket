import { expect, test, type Page } from '@playwright/test';
import type { GameSnapshot } from '../../packages/cricket';
import { MANUAL_WIND_UP_MS } from '../../packages/cricket/timing';

const EVIDENCE = 'test-results/batting-ui';
const timingLabel = /^(Early|Good|Perfect|Late)( · .+)?$/;

async function openMatch(page: Page, style: 'easy' | 'pro' = 'pro') {
  await page.goto('/?seed=2026&gfx=performance');
  await expect(page.getByRole('button', { name: 'Quick match' })).toBeEnabled({ timeout: 60_000 });
  await page.getByRole('button', { name: 'Open settings' }).click();
  // Controls v3 (deliberate): Easy is now the default, Pro keeps the front / back foot buttons.
  await expect(page.getByLabel('Batting style')).toHaveValue('easy');
  await page.getByLabel('Batting style').selectOption(style);
  await page.getByLabel('Automatic next delivery').uncheck();
  await page.getByLabel('Auto Running').uncheck();
  await page.getByLabel('Show timing meter').check();
  await page.getByLabel('Voice commentary').uncheck();
  await page.getByLabel('Replays of boundaries and wickets').uncheck();
  await page.getByRole('button', { name: 'Save settings' }).click();
  await page.getByRole('button', { name: 'Quick match' }).click();
  await page.getByRole('button', { name: /Start the (over|match)/ }).click();
  await expect(page.getByRole('group', { name: 'Manual batting controls' })).toBeVisible();
}

async function waitForShotWindow(page: Page) {
  // Use the live prediction and send a real input with room for browser dispatch.
  await page.waitForFunction(windUp => {
    const snap = (window as Window & { __snap?: GameSnapshot }).__snap;
    const arrival = snap?.manualBatting?.arrival;
    return snap?.stage === 'delivery' && arrival && snap.time >= arrival.contact - (windUp + 32) / 1000;
  }, MANUAL_WIND_UP_MS, { timeout: 15_000 });
}

test.describe('phone batting HUD', () => {
  test.use({ viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true });

  test('thumb targets play a shot and reveal running after contact', async ({ page }) => {
    await openMatch(page);
    const controls = page.getByRole('group', { name: 'Manual batting controls' });
    const front = controls.getByRole('button', { name: 'Front Foot' });
    for (const name of [/Direction joystick/, 'Front Foot', 'Back Foot', 'Advance', 'Leave', 'Loft']) {
      const button = controls.getByRole('button', { name });
      await expect(button).toBeVisible();
      const box = await button.boundingBox();
      expect(box!.width).toBeGreaterThanOrEqual(56);
      expect(box!.height).toBeGreaterThanOrEqual(56);
    }
    await expect(controls.getByRole('button', { name: 'Run', exact: true })).toHaveCount(0);
    await page.screenshot({ path: `${EVIDENCE}/phone.png` });
    await page.getByRole('button', { name: 'Play a shot (tap, or swipe in its direction) or start delivery' }).tap({ position: { x: 422, y: 60 } });
    const box = (await front.boundingBox())!;
    await waitForShotWindow(page);
    await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
    await expect(page.locator('.verdict-flash')).toHaveText(timingLabel, { timeout: 5000 });
    await expect(controls.getByRole('button', { name: 'Run', exact: true })).toBeVisible();
    await expect(controls.getByRole('button', { name: 'Stop', exact: true })).toBeVisible();
    await expect(front).toHaveCount(0);
    await expect(page.getByRole('img', { name: /shot marked/ })).toBeVisible();
    await page.screenshot({ path: `${EVIDENCE}/phone-contact.png` });
  });

  test('easy controls: Hit plays on touch-down, before the finger lifts', async ({ page }) => {
    await openMatch(page, 'easy');
    const controls = page.getByRole('group', { name: 'Manual batting controls' });
    for (const name of ['Hit', 'Defend', 'Advance', 'Loft']) {
      const box = await controls.getByRole('button', { name }).boundingBox();
      expect(Math.min(box!.width, box!.height)).toBeGreaterThanOrEqual(56);
    }
    await expect(controls.getByRole('button', { name: /Front Foot|Back Foot|Leave/ })).toHaveCount(0);
    await page.getByRole('button', { name: 'Play a shot (tap, or swipe in its direction) or start delivery' }).tap({ position: { x: 422, y: 60 } });
    const box = (await controls.getByRole('button', { name: 'Hit' }).boundingBox())!;
    const touch = await page.context().newCDPSession(page);
    await waitForShotWindow(page);
    await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: box.x + box.width / 2, y: box.y + box.height / 2 }] });
    await expect(page.locator('.verdict-flash')).toHaveText(timingLabel, { timeout: 5000 });
    await expect(controls.getByRole('button', { name: 'Run', exact: true })).toBeVisible();
    await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await page.screenshot({ path: `${EVIDENCE}/phone-easy.png` });
  });

  test('Move: held, it takes the batter across; the finger may slide to the other side; let go, he stays', async ({ page }) => {
    await openMatch(page, 'easy');
    const controls = page.getByRole('group', { name: 'Manual batting controls' }), move = controls.getByRole('group', { name: /Move the batter/ });
    const box = (await move.boundingBox())!, stick = (await controls.getByRole('button', { name: /Direction joystick/ }).boundingBox())!;
    expect(Math.min(box.width / 2, box.height)).toBeGreaterThanOrEqual(56);
    expect(box.y + box.height).toBeLessThan(stick.y);
    await page.getByRole('button', { name: 'Play a shot (tap, or swipe in its direction) or start delivery' }).tap({ position: { x: 422, y: 60 } });
    const at = (test: string) => page.waitForFunction(t => {
      const s = (window as Window & { __snap?: GameSnapshot }).__snap, x = s?.manualBatting?.shift ?? 0;
      return s?.phase === 'bowling' && !s.manualBatting?.timing && (t === 'left' ? x < -.2 : x > .2);
    }, test, { timeout: 15_000 });
    const touch = await page.context().newCDPSession(page), y = box.y + box.height / 2;
    await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: box.x + 24, y }] });
    await at('left');
    await touch.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: box.x + box.width - 24, y }] });
    await at('right');
    await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await expect(move).not.toHaveAttribute('data-way');
    await page.screenshot({ path: `${EVIDENCE}/phone-move.png` });
  });
});

test('desktop shows key hints and a W press plays Front Foot', async ({ page }) => {
  await openMatch(page);
  const controls = page.getByRole('group', { name: 'Manual batting controls' });
  for (const [name, hint] of [['Front Foot', 'W'], ['Back Foot', 'S'], ['Advance', 'A'], ['Leave', 'L'], ['Loft', 'Shift']]) {
    await expect(controls.getByRole('button', { name }).locator('kbd')).toHaveText(hint);
  }
  // The batter-confidence meter was removed (it covered the batter on a phone); nothing sits over the batter now.
  await expect(page.getByRole('meter', { name: 'Batter 1 confidence' })).toHaveCount(0);
  await page.screenshot({ path: `${EVIDENCE}/desktop.png` });
  const loft = controls.getByRole('button', { name: 'Loft' });
  await loft.focus();
  await page.keyboard.press('Enter');
  await expect(loft).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('Enter');
  await expect(loft).toHaveAttribute('aria-pressed', 'false');
  await loft.blur();
  await page.keyboard.press('Space');
  await waitForShotWindow(page);
  await page.keyboard.press('w');
  await expect(page.locator('.verdict-flash')).toHaveText(timingLabel, { timeout: 5000 });
  await expect(page.getByRole('img', { name: /shot marked/ })).toBeVisible();
  await page.screenshot({ path: `${EVIDENCE}/desktop-contact.png` });

  await page.getByRole('button', { name: 'Open settings' }).click();
  await page.getByText('Keyboard bindings', { exact: true }).click();
  await page.getByRole('button', { name: 'Rebind Front Foot, current key W' }).click();
  await page.keyboard.press('f');
  await expect(page.getByRole('button', { name: 'Rebind Front Foot, current key F' })).toBeVisible();
  await page.getByRole('button', { name: 'Edit batting layout' }).click();
  const editor = page.getByRole('dialog', { name: 'Edit batting layout' });
  const moveFront = editor.getByRole('button', { name: 'Move Front Foot' });
  const start = (await moveFront.boundingBox())!;
  await page.mouse.move(start.x + start.width / 2, start.y + start.height / 2);
  await page.mouse.down();
  await page.mouse.move(start.x + start.width / 2 - 120, start.y + start.height / 2 - 32, { steps: 3 });
  await page.mouse.up();
  await expect.poll(async () => (await moveFront.boundingBox())!.x).toBeLessThan(start.x - 100);
  await editor.getByRole('slider', { name: 'Front Foot size' }).press('End');
  await expect.poll(async () => (await moveFront.boundingBox())!.width).toBe(128);
  await editor.getByRole('button', { name: 'Finish editing batting layout' }).click();
  await page.getByRole('button', { name: 'Save settings' }).click();
  await page.getByRole('button', { name: 'Resume innings' }).click();
  const front = controls.getByRole('button', { name: 'Front Foot' });
  await expect(front.locator('kbd')).toHaveText('F');
  expect((await front.boundingBox())!.width).toBe(128);
});
