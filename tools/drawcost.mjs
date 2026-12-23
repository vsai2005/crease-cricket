// What drawing one frame costs the processor, for two or more finished builds, on exactly the same frames.
// A real spell of play is recorded once from the first build; every build then draws those same frames, in turns, and
// each frame keeps its best time of all passes, so that whatever else the computer is doing falls out of the result.
// Usage: node tools/drawcost.mjs before=http://127.0.0.1:4180 now=http://127.0.0.1:4182
// FRAMES (300), PASSES (4), GFX (performance), DEVICE (phone|desktop).
// WAIT=1 also waits for the graphics chip to finish each frame, so the time is the whole cost of a frame, not only the
// processor's part of it.
import { graphicsChrome } from './graphicsChrome.mjs';

const builds = process.argv.slice(2).map(a => [a.slice(0, a.indexOf('=')), a.slice(a.indexOf('=') + 1)]);
const { FRAMES = '300', PASSES = '4', GFX = 'performance', DEVICE = 'phone', WAIT = '0' } = process.env;
const browser = await graphicsChrome();
const phone = DEVICE === 'phone';
async function open(url) {
  const context = await browser.newContext(phone ? { viewport: { width: 844, height: 390 }, deviceScaleFactor: 3, hasTouch: true, isMobile: true } : { viewport: { width: 1280, height: 720 } });
  const page = await context.newPage();
  page.setDefaultTimeout(90000);
  await page.goto(`${url}/?probe=1&seed=2026&dscale=0&gfx=${GFX}`);
  await page.getByRole('button', { name: 'Quick match' }).click();
  const start = page.getByRole('button', { name: /Start the (over|match)/ });
  await start.waitFor();
  await page.evaluate(async () => { await window.__arena.ready; await window.__arena.extrasReady; });
  await start.click();
  return page;
}
/** Keep the page's own loop from drawing; the frames come from the recording. */
const hold = page => page.evaluate(() => { const a = window.__arena; if (!a.__draw) a.__draw = a.draw; a.draw = () => {}; });
try {
  const pages = [];
  for (const [name, url] of builds) {
    const page = await open(url);
    if (!pages.length) {
      const spell = await page.evaluate(count => new Promise(done => {
        const a = window.__arena, draw = a.draw, kept = [];
        a.draw = function (s, ...rest) { if (kept.length < count) kept.push(JSON.stringify([s, ...rest])); else done(kept); return draw.call(this, s, ...rest); };
      }), Number(FRAMES));
      pages.spell = spell;
    }
    await hold(page);
    pages.push([name, page]);
  }
  const best = new Map();
  for (let pass = 0; pass < Number(PASSES); pass++) for (const [name, page] of pass % 2 ? [...pages].reverse() : pages) {
    await page.bringToFront();
    const ms = await page.evaluate(async ([spell, wait]) => {
      const gl = wait && window.__arena.renderer.getContext(), pixel = new Uint8Array(4);
      const a = window.__arena, frames = window.__spell ??= spell.map(f => JSON.parse(f)), out = [], channel = new MessageChannel();
      const rest = () => new Promise(r => { channel.port1.onmessage = r; channel.port2.postMessage(0); });
      for (let i = 0; i < frames.length; i++) {
        const [s, dt, lobby] = frames[i], t = performance.now();
        a.__draw(s, dt, lobby, 16.7);
        if (gl) gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
        out.push(performance.now() - t);
        if (i % 3 === 2) await new Promise(r => requestAnimationFrame(r)); else await rest();
      }
      return out;
    }, [pass ? [] : pages.spell, WAIT === '1']);
    const kept = best.get(name) ?? ms.slice();
    best.set(name, kept.map((v, i) => Math.min(v, ms[i])));
  }
  for (const [name, ms] of best) {
    const sorted = [...ms].sort((a, b) => a - b), at = p => +sorted[Math.floor(sorted.length * p)].toFixed(2);
    console.log(name.padEnd(8), JSON.stringify({ frames: ms.length, mean: +(ms.reduce((a, b) => a + b) / ms.length).toFixed(2), median: at(.5), p95: at(.95), worst: at(.995) }));
  }
} finally { await browser.close(); }
