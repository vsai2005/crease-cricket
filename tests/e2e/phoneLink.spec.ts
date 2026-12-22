import { expect, test, type Page } from '@playwright/test';

/**
 * The phone as the bat, over the website's direct link (rtc.ts and the link service of api/, both real), with a second page
 * as the phone. Its sensors are simulated: this shows that the parts work together, not how a real phone in a hand plays.
 */
test.use({ viewport: { width: 1280, height: 720 } });

/** Feeds the phone page: held level toward the screen, and a full swing whenever the game says that the ball is there. */
async function simulateSensors(phone: Page) {
  await phone.evaluate(() => {
    // The bat's turn about the batter's shoulder line: 90 = pointing at the screen, 0 = hanging down, -90 = lifted back.
    let from = 90, to = 90, start = 0, ms = 1, last = 90;
    const angle = (t: number) => { const k = Math.max(0, Math.min(1, (t - start) / ms)); return from + (to - from) * k * k * (3 - 2 * k); };
    const go = (next: number, over: number) => { from = angle(performance.now()); to = next; start = performance.now(); ms = over; };
    new BroadcastChannel('sim').onmessage = e => { if (e.data === 'back') go(-90, 450); if (e.data === 'swing') { go(85, 260); setTimeout(() => go(0, 600), 500); } };
    setInterval(() => {
      const a = angle(performance.now()), rate = (a - last) * 60; last = a;
      // The player faces 40 degrees east of north. Beta is the phone's own pitch: 0 level, -90 hanging, -180 pointing back.
      window.dispatchEvent(new DeviceOrientationEvent('deviceorientation', { alpha: -40, beta: a - 90, gamma: 0, absolute: false }));
      window.dispatchEvent(new DeviceMotionEvent('devicemotion', { rotationRate: { alpha: rate, beta: 0, gamma: 0 }, interval: 16 }));
    }, 1000 / 60);
  });
}

test('a phone joins by its code, is calibrated, bats, and joins again after it was lost', async ({ page, context }) => {
  test.setTimeout(240_000);
  const errors: string[] = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.addInitScript(() => {
    localStorage.setItem('crease.ballGap.v2', 'quick');
    localStorage.setItem('crease.matchOvers.v1', '1');
  });
  await page.goto('/?seed=2026&gfx=performance&link=direct');
  await expect(page.getByRole('button', { name: 'Quick match' })).toBeEnabled({ timeout: 120_000 });
  await page.getByRole('button', { name: 'Quick match' }).click();
  await page.getByLabel('Control mode').selectOption('phone');
  await page.getByRole('button', { name: 'Connect the phone' }).click();
  const start = page.getByRole('button', { name: 'Face the first ball' });
  await expect(start).toBeDisabled();
  const address = await page.locator('.phone-steps code').innerText();
  expect(address).toMatch(/\/phone\.html\?room=[2-9A-HJ-NP-Z]{8}$/);

  const phone = await context.newPage();
  phone.on('pageerror', e => errors.push(e.message));
  const join = async () => {
    await phone.goto('/phone.html' + address.split('/phone.html')[1]);
    await phone.getByRole('button', { name: 'Start' }).click();
    await simulateSensors(phone);
  };
  await join();
  await expect(phone.getByRole('button', { name: /Calibrate/ }).first()).toBeEnabled({ timeout: 25_000 });
  await expect(page.getByText('Phone connected.')).toBeVisible();
  await phone.getByRole('button', { name: /Calibrate/ }).first().click();
  await expect(phone.getByRole('button', { name: /Swing to play/ })).toBeVisible();
  await expect(start).toBeEnabled();
  await page.bringToFront();
  await start.click();
  await expect(page.locator('.phone-badge')).toContainText('Phone bat');
  await expect(page.getByRole('group', { name: 'Manual batting controls' })).toHaveCount(0);

  // The player: bat back in the run-up, and down when the ball arrives.
  await page.evaluate(() => {
    const sim = new BroadcastChannel('sim'); let back = false, swung = false;
    setInterval(() => {
      const s = document.getElementById('game-state')!.dataset;
      if (s.stage === 'runup') { swung = false; if (!back) { back = true; sim.postMessage('back'); } }
      if (s.stage === 'delivery' && !swung && Number(s.time) >= Number(s.contact) - .17) { swung = true; back = false; sim.postMessage('swing'); }
    }, 8);
  });
  await expect(page.locator('.verdict-flash')).toHaveText(/Perfect|Good|Early|Late/i, { timeout: 60_000 });
  const swings = await page.evaluate(() => (window as unknown as { __swings?: { shot: unknown }[] }).__swings ?? []);
  expect(swings.some(s => s.shot)).toBe(true);

  // The phone's page is closed in the middle of the match and opened again: the buttons are there meanwhile.
  await phone.goto('about:blank');
  await expect(page.locator('.phone-badge')).toContainText('Phone lost', { timeout: 20_000 });
  await join();
  await expect(phone.getByRole('button', { name: /Calibrate|Swing to play/ }).first()).toBeVisible();
  await expect(phone.locator('#status')).toContainText('Connected', { timeout: 30_000 });
  expect(errors).toEqual([]);
});
