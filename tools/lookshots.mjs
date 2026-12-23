// The match as a player sees it, frozen at the same moments: ready, ball halfway, ball at the bat, running, field.
// Usage: node tools/lookshots.mjs <output directory> [gfx=performance] [phone|desktop] [day|night] [server URL]
// SHOTS=2,3 takes only those moments. The same seed and the same moments each time, so two runs can be laid side by side. Dev server on :45173.
import { mkdir } from 'node:fs/promises';
import { graphicsChrome } from './graphicsChrome.mjs';

const [out, gfx = 'performance', device = 'phone', tod = 'day', server = 'http://127.0.0.1:45173/'] = process.argv.slice(2);
await mkdir(out, { recursive: true });
const phone = device === 'phone', wanted = new Set((process.env.SHOTS ?? '1,2,3,4,5').split(','));
const browser = await graphicsChrome();
try {
  const page = await browser.newPage(phone ? { viewport: { width: 844, height: 390 }, deviceScaleFactor: 3, hasTouch: true, isMobile: true }
    : { viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
  page.setDefaultTimeout(180000);
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  // The page's own animation frames can be held, so the picture and the buttons over it stay on one moment.
  await page.addInitScript(() => {
    const raf = window.requestAnimationFrame.bind(window), held = [];
    window.__frozen = false;
    window.requestAnimationFrame = f => window.__frozen ? (held.push(f), 0) : raf(t => { if (window.__frozen) held.push(f); else f(t); });
    window.__release = () => { window.__frozen = false; for (const f of held.splice(0)) raf(f); };
  });
  await page.goto(`${server}?seed=2026&gfx=${gfx}&tod=${tod}&dscale=0`);
  await page.getByRole('button', { name: 'Quick match' }).click();
  const start = page.getByRole('button', { name: /Start the (over|match)/ });
  await start.waitFor();
  await page.evaluate(async () => { await window.__arena.ready; await window.__arena.extrasReady; });
  await page.evaluate(() => {
    const a = window.__arena, draw = a.draw;
    a.draw = function (s, ...args) { draw.call(this, s, ...args); if (!args[1] && window.__want?.(s, this)) { window.__want = null; window.__frozen = true; } };
  });
  await start.click();
  const shot = async (name, want) => {
    if (!wanted.has(name[0])) return;
    await page.evaluate(code => { window.__want = (0, eval)(code); }, want);
    await page.waitForFunction(() => window.__frozen, null, { polling: 30, timeout: 90000 });
    await page.screenshot({ path: `${out}/${name}.png` });
    await page.evaluate(() => window.__release());
  };
  await shot('1-ready', '(s,a)=>s.phase==="ready"&&(a.__n=(a.__n||0)+1)>25');
  await shot('2-ball-halfway', '(s,a)=>s.stage==="delivery"&&a.ball.visible&&a.ball.position.z>-3');
  await shot('3-ball-at-bat', '(s,a)=>s.stage==="delivery"&&a.ball.visible&&a.ball.position.z>5.5');
  if (wanted.has('4') || wanted.has('5')) {
  // A well-timed hit: pressed by the page itself at the moment the timing meter calls perfect.
  await page.waitForFunction(() => document.getElementById('game-state')?.dataset.phase === 'ready');
  await page.evaluate(() => {
    const tick = () => {
      const d = document.getElementById('game-state').dataset, contact = Number(d.contact), time = Number(d.time);
      if (d.stage === 'delivery' && contact > 0 && contact - time < .2) {
        document.querySelector('[data-control="front"]')?.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0, pointerId: 7, pointerType: 'touch' }));
        return;
      }
      setTimeout(tick, 4);
    };
    tick();
  });
  await shot('4-running', '(s,a)=>s.stage==="in-play"&&(a.__m=(a.__m||0)+1)>14');
  await shot('5-in-the-field', '(s,a)=>s.stage==="in-play"&&(a.__k=(a.__k||0)+1)>30').catch(() => {});
  }
  const info = await page.evaluate(() => { const r = window.__arena.renderer; return { quality: window.__arena.quality, ratio: r.getPixelRatio(), calls: r.info.render.calls, triangles: r.info.render.triangles }; });
  console.log(JSON.stringify({ out, gfx, device, tod, ...info, errors }));
} finally { await browser.close(); }
