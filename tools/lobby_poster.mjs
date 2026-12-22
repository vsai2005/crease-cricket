import { writeFile } from 'node:fs/promises';
import { graphicsChrome } from './graphicsChrome.mjs';
// The lobby picture shown while the 3D files load, taken from the game itself: node tools/lobby_poster.mjs [url]
// Rebuild it when the lobby camera, stadium or light changes, then update its size and hash in assets/manifest.json.
const url = process.argv[2] ?? 'http://127.0.0.1:45173/';
const browser = await graphicsChrome();
try {
  const page = await browser.newPage({ viewport: { width: 1920, height: 900 } });
  await page.goto(`${url}?seed=2026&gfx=balanced&dscale=0&probe=1`);
  await page.waitForFunction(() => window.__arena);
  await page.evaluate(async () => { await window.__arena.extrasReady; });
  await page.waitForTimeout(1500);
  await page.addStyleTag({ content: 'main>*:not(.world){display:none!important}' });
  const png = (await page.screenshot()).toString('base64');
  const webp = await page.evaluate(async data => {
    const image = new Image(); image.src = `data:image/png;base64,${data}`; await image.decode();
    const canvas = Object.assign(document.createElement('canvas'), { width: 1600, height: 750 });
    canvas.getContext('2d').drawImage(image, 0, 0, 1600, 750);
    return canvas.toDataURL('image/webp', .72).split(',')[1];
  }, png);
  const bytes = Buffer.from(webp, 'base64');
  await writeFile('public/assets/textures/lobby_poster.webp', bytes);
  console.log(`lobby_poster.webp ${bytes.length} bytes`);
} finally { await browser.close(); }
