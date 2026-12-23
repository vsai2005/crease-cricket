// How smoothly finished builds play on a phone-sized page, taken in turns so a busy laptop affects all of them alike.
// Usage: node tools/playprobe.mjs <name>=<url> [<name>=<url> ...]
// SECONDS (10) per run, ROUNDS (2), THROTTLE (4, times slower processor), GFX (performance), DEVICE (phone or desktop).
// Every run plays the same balls (seed 2026) without a swing. Loading is not part of the time measured.
import { graphicsChrome } from './graphicsChrome.mjs';

const builds = process.argv.slice(2).map(a => [a.slice(0, a.indexOf('=')), a.slice(a.indexOf('=') + 1)]);
const { SECONDS = 10, ROUNDS = 2, THROTTLE = 4, GFX = 'performance', DEVICE = 'phone' } = process.env;
const browser = await graphicsChrome();
const at = (list, q) => +[...list].sort((a, b) => a - b)[Math.min(list.length - 1, Math.floor(list.length * q))].toFixed(1);
const results = {};
try {
  for (let round = 0; round < ROUNDS; round++) for (const [name, url] of round % 2 ? [...builds].reverse() : builds) {
    const page = await browser.newPage(DEVICE === 'phone' ? { viewport: { width: 844, height: 390 }, deviceScaleFactor: 3, hasTouch: true, isMobile: true } : { viewport: { width: 1280, height: 720 } });
    page.setDefaultTimeout(120000);
    // Load at full speed; only the play is slowed down.
    await page.goto(`${url}/?probe=1&seed=2026&gfx=${GFX}`);
    await page.getByRole('button', { name: 'Quick match' }).click();
    const start = page.getByRole('button', { name: /Start the (over|match)/ });
    await start.waitFor();
    await page.evaluate(async () => { await window.__arena.ready; await window.__arena.extrasReady; });
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: Number(THROTTLE) });
    await start.click();
    await page.locator('.score-hud').waitFor();
    await page.waitForTimeout(2500);
    const s = await page.evaluate(async seconds => {
      const a = window.__arena, draw = a.draw, gaps = [], work = [];
      let last = 0;
      a.draw = function (...args) { const t = performance.now(); if (last) gaps.push(t - last); last = t; draw.apply(this, args); work.push(performance.now() - t); };
      const from = performance.now();
      await new Promise(r => setTimeout(r, seconds * 1000));
      a.draw = draw;
      const c = a.renderer.domElement;
      return { gaps, work, ms: performance.now() - from, calls: a.renderer.info.render.calls, triangles: a.renderer.info.render.triangles, wide: c.width };
    }, Number(SECONDS));
    await page.close();
    const row = { fps: +(s.work.length * 1000 / s.ms).toFixed(1), gap50: at(s.gaps, .5), gap95: at(s.gaps, .95), gap99: at(s.gaps, .99), work50: at(s.work, .5), work95: at(s.work, .95), calls: s.calls, triangles: s.triangles, wide: s.wide };
    (results[name] ??= []).push(row);
    console.log(name.padEnd(8), JSON.stringify(row));
  }
} finally { await browser.close(); }
