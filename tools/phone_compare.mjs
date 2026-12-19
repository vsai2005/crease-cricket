// Same unmodified batting camera at the start of a delivery on each quality.
// Usage: node tools/phone_compare.mjs <output directory> <server URL> [gfx list]
import { mkdir } from 'node:fs/promises';
import { graphicsChrome } from './graphicsChrome.mjs';
const [out, location = 'http://127.0.0.1:45173/', choices = 'performance,balanced,phone-high'] = process.argv.slice(2);
await mkdir(out, { recursive: true });
const browser = await graphicsChrome();
try {
  for (const gfx of choices.split(',')) {
    const page = await browser.newPage({ viewport: { width: 844, height: 390 }, deviceScaleFactor: 3, hasTouch: true, isMobile: true });
    page.setDefaultTimeout(150000);
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.goto(location + '?probe=1&gfx=' + gfx + '&dscale=0');
    await page.getByRole('button', {name:'Quick match'}).tap();
    const start = page.getByRole('button', {name: 'Start the over'});
    await start.waitFor();
    await page.evaluate(async () => {
      const a = window.__arena;
      await a.ready;
      await a.extrasReady;
      const draw = a.draw;
      a.draw = function(s,...args) {
        if (this.captured) return;
        draw.call(this,s,...args);
        if (!args[1] && s.phase === 'bowling' && s.time >= .35) this.captured = true;
      };
    });
    await start.tap();
    await page.waitForFunction(() => window.__arena.captured);
    await page.screenshot({path: out + '/' + gfx + '.png'});
    const summary = await page.evaluate(() => {
      const a = window.__arena;
      const info = a.renderer.info;
      const sample = { tier: a.quality, ratio: a.renderer.getPixelRatio(), calls: info.render.calls,
        triangles: info.render.triangles, textures:info.memory.textures };
      a.captured = false;
      a.draw = Object.getPrototypeOf(a).draw;
      return sample;
    });
    await page.waitForFunction(() => window.__arena.ball.visible && window.__arena.ball.position.z > 0, null, {polling: 10, timeout: 60000});
    const flight = await page.evaluate(() => window.__arena.renderer.info.render.calls);
    console.log(JSON.stringify({gfx, ...summary, flight, errors}));
    await page.close();
  }
} finally {await browser.close();}
