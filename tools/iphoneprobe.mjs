// Free-Style: the REAL phone page (phone.html) in an iPhone-like browser (iOS user agent -> HTTPS fallback transport)
// paired with the game page through the dev server. Motion events are synthetic (headless browsers have no sensors).
// Usage: node tools/iphoneprobe.mjs   (dev server on :45173)
import { chromium, devices } from '@playwright/test';
const b = await chromium.launch({ channel: 'chrome', headless: !process.env.HEADED });
const errs = [];
const game = await (await b.newContext({ viewport: { width: 1280, height: 720 } })).newPage(); game.on('pageerror', e => errs.push('game: ' + e.message));
await game.goto('http://127.0.0.1:45173/');
await game.waitForFunction(() => !document.querySelector('.primary')?.disabled, null, { timeout: 120000 });
await game.click('.primary'); await game.waitForTimeout(300);
await game.selectOption('select >> nth=2', 'camera');
await game.click('.primary'); await game.waitForTimeout(500);
await game.click('text=Use phone as bat (beta)');
const room = await game.evaluate(() => /room (\d{4})/.exec(document.querySelector('.phone-pair')?.textContent ?? '')?.[1]);
const phone = await (await b.newContext({ ...devices['iPhone 13'] })).newPage(); phone.on('pageerror', e => errs.push('phone: ' + e.message));
await phone.goto(`http://127.0.0.1:45173/phone.html?room=${room}`);
await phone.click('#start');
// Synthetic sensors at ~60 Hz: level, pointing ahead (beta 0), gentle rotation rate.
await phone.evaluate(() => { let t = 0; setInterval(() => { t++;
  window.dispatchEvent(new DeviceOrientationEvent('deviceorientation', { alpha: 15, beta: window.__beta ?? 0, gamma: 0 }));
  window.dispatchEvent(new DeviceMotionEvent('devicemotion', { rotationRate: { alpha: 5 + (t % 7), beta: 0, gamma: 0 }, interval: 16 })); }, 16); });
await phone.waitForFunction(() => /Connected/.test(document.getElementById('status')?.textContent ?? ''), null, { timeout: 15000 });
const phoneStatus = await phone.evaluate(() => document.getElementById('status')?.textContent);
await game.waitForFunction(() => /phone connected/.test(document.querySelector('.phone-pair')?.textContent ?? ''), null, { timeout: 10000 });
await phone.click('#cal');
await game.waitForFunction(() => /calibrated/.test(document.querySelector('.phone-pair')?.textContent ?? ''), null, { timeout: 10000 });
await phone.waitForFunction(() => /Calibrated/.test(document.getElementById('status')?.textContent ?? ''), null, { timeout: 10000 });
await game.waitForTimeout(1500);
{ const fs = await import('node:fs'); fs.mkdirSync('test-results/shots', { recursive: true }); const el = await game.$('.phone-pair'); if (el) fs.writeFileSync('test-results/shots/pairing.png', await el.screenshot()); }
const gameCard = await game.evaluate(() => document.querySelector('.phone-pair')?.textContent);
const phoneStats = await phone.evaluate(() => document.getElementById('stats')?.textContent);
console.log(JSON.stringify({ room, phoneStatus, phoneAfterCal: await phone.evaluate(() => document.getElementById('status')?.textContent), phoneStats, gameCard: /Status:[^R]*/.exec(gameCard ?? '')?.[0], errors: errs.length ? errs : 'none' }));
await b.close();
