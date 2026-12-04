// Plays one Quick match over with keyboard swings timed from the game's own data attributes, takes screenshots at
// key moments and prints the authoritative results. Needs `npx vite --host 127.0.0.1 --port 45173`.
// Usage: node tools/playv2.mjs [query]   (e.g. "?physdiag=1")
import { chromium } from '@playwright/test';
const q = process.argv[2] ?? '';
const b = await chromium.launch({ channel: 'chrome', args: ['--enable-unsafe-swiftshader'] });
const p = await b.newPage({ viewport: { width: 1280, height: 760 } });
const errs = []; p.on('pageerror', e => errs.push(e.message)); p.on('console', m => { if (m.type() === 'error') errs.push(m.text()); });
await p.goto('http://127.0.0.1:45173/' + q);
await p.waitForFunction(() => !document.querySelector('.primary')?.disabled, null, { timeout: 90000 });
await p.click('.primary'); await p.waitForTimeout(300); await p.click('.primary'); await p.waitForTimeout(800);
const shots = ['loft', 'cover', 'straight', 'pull', 'defend', 'sweep', 'loft', 'cover'];
const state = () => p.evaluate(() => { const n = document.getElementById('game-state'); return { phase: n.dataset.phase, time: +n.dataset.time, contact: +n.dataset.contact }; });
for (let ball = 0; ball < 8; ball++) {
  let s = await state();
  if (s.phase === 'complete') break;
  await p.selectOption('#shot', shots[ball]).catch(() => {});
  for (let i = 0; i < 80 && s.phase !== 'bowling'; i++) { await p.waitForTimeout(100); s = await state(); }
  // Swing on the contact time.
  for (let i = 0; i < 400; i++) { s = await state(); if (s.phase !== 'bowling' || s.time >= s.contact - 0.05) break; await p.waitForTimeout(8); }
  if (ball % 4 !== 3) await p.keyboard.press('Space');
  await p.waitForTimeout(350); await p.screenshot({ path: `test-results/shots/v2-${ball}-a.png` });
  await p.waitForTimeout(1100); await p.screenshot({ path: `test-results/shots/v2-${ball}-b.png` });
  for (let i = 0; i < 200; i++) { s = await state(); if (s.phase === 'result' || s.phase === 'ready' || s.phase === 'complete') break; await p.waitForTimeout(100); }
  await p.screenshot({ path: `test-results/shots/v2-${ball}-c.png` });
  const label = await p.evaluate(() => document.querySelector('.delivery-label')?.textContent ?? '');
  console.log('ball', ball, s.phase, '|', label.replace(/\s+/g, ' ').slice(0, 120));
  for (let i = 0; i < 160; i++) { s = await state(); if (s.phase === 'ready' || s.phase === 'complete') break; await p.waitForTimeout(100); }
}
const fps = await p.evaluate(() => document.querySelector('.tracking-chip span')?.textContent);
console.log('fps', fps, 'errors:', JSON.stringify(errs.slice(0, 5)));
await b.close();
