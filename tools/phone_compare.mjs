// Same unmodified batting camera at the start of a delivery on each quality.
// Usage: node tools/phone_compare.mjs <output directory> <server URL> [gfx list]
// `ultra` uses a desktop window. BATTER_FILE=<glb> swaps in another full-detail batter for a before/after pair.
import { mkdir } from 'node:fs/promises';
import { graphicsChrome } from './graphicsChrome.mjs';
const [out, location = 'http://127.0.0.1:45173/', choices = 'performance,balanced,phone-high'] = process.argv.slice(2);
await mkdir(out, { recursive: true });
const browser = await graphicsChrome();
try {
  for (const gfx of choices.split(',')) {
    const page = await browser.newPage(gfx === 'ultra' ? { viewport: { width: 1280, height: 720 } } :
      { viewport: { width: 844, height: 390 }, deviceScaleFactor: 3, hasTouch: true, isMobile: true });
    if (process.env.BATTER_FILE) await page.route(/\/assets\/batter_premium\.glb/, route =>
      route.fulfill({ path: process.env.BATTER_FILE, contentType: 'model/gltf-binary' }));
    page.setDefaultTimeout(150000);
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.goto(location + '?seed=2026&probe=1&gfx=' + gfx + '&dscale=0');
    await page.getByRole('button', {name:'Quick match'}).click();
    const start = page.getByRole('button', {name: /Start the (over|match)/});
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
    await start.click();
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
    const batter = await page.evaluate(() => performance.getEntriesByType('resource')
      .flatMap(r => r.name.match(/batter\w*\.glb/) ?? []));
    console.log(JSON.stringify({gfx, ...summary, flight, batter, errors}));
    await page.close();
  }
} finally {await browser.close();}
