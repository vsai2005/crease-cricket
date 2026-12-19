// Free-Style: the REAL phone page (phone.html) in an iPhone-like browser (iOS user agent -> HTTPS fallback transport)
// paired with the game page through the dev server. Motion events are synthetic (headless browsers have no sensors).
// Usage: node tools/iphoneprobe.mjs   (dev server on :45173)
import { chromium, devices } from '@playwright/test';
const base = process.env.CRICKET_E2E_URL ?? 'http://127.0.0.1:45173';
const b = await chromium.launch({ channel: 'chrome', headless: !process.env.HEADED });
try {
const errs = [];
const game = await (await b.newContext({ viewport: { width: 1280, height: 720 } })).newPage(); game.on('pageerror', e => errs.push('game: ' + e.message));
await game.goto(base);
await game.getByRole('button', {name:/Quick match/}).click();
await game.getByLabel('Control mode').selectOption('camera');
await game.getByRole('button', {name:/Set up camera/}).click({timeout:120000});
await game.click('text=Use phone as bat (beta)');
const room = await game.evaluate(() => /room (\d{4})/.exec(document.querySelector('.phone-pair')?.textContent ?? '')?.[1]);
const phone = await (await b.newContext({ ...devices['iPhone 13'] })).newPage(); phone.on('pageerror', e => errs.push('phone: ' + e.message));
await phone.goto(`${base}/phone.html?room=${room}`);
for (let pass=0;pass<2;pass++) {
if(pass) await phone.reload();
await phone.click('#start');
// Synthetic sensors at ~60 Hz: level, pointing ahead (beta 0), gentle rotation rate.
await phone.evaluate(() => { let t = 0; setInterval(() => { t++;
  window.dispatchEvent(new DeviceOrientationEvent('deviceorientation', { alpha: 15, beta: window.__beta ?? 0, gamma: 0 }));
  window.dispatchEvent(new DeviceMotionEvent('devicemotion', { rotationRate: { alpha: 5 + (t % 7), beta: 0, gamma: 0 }, interval: 16 })); }, 16); });
await phone.waitForFunction(() => /Connected/.test(document.getElementById('status')?.textContent ?? ''), null, { timeout: 15000 });
await game.waitForFunction(() => /phone connected/.test(document.querySelector('.phone-pair')?.textContent ?? ''), null, { timeout: 10000 });
if (!/Connected/.test(await phone.locator('#status').innerText())) throw Error('Unexpected calibration before tap');
await phone.click('#cal');
await game.waitForFunction(() => /calibrated ·/.test(document.querySelector('.phone-pair')?.textContent ?? ''), null, { timeout: 10000 });
await phone.waitForFunction(() => /Calibrated/.test(document.getElementById('status')?.textContent ?? ''), null, { timeout: 10000 });
console.log(pass ? 'Controller reload and recalibration passed' : 'Initial pairing passed');
}
if (errs.length) throw Error(errs.join('\n'));
} finally { await b.close(); }
