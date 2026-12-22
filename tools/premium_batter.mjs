// Fixed match-light views for comparing batter assets on the dev server. BATTER_FILE=<glb> swaps in another batter.
import { mkdir } from 'node:fs/promises';
import { graphicsChrome } from './graphicsChrome.mjs';

const [out = 'test-results/batter', url = 'http://127.0.0.1:45173/'] = process.argv.slice(2);
await mkdir(out, { recursive: true });
const browser = await graphicsChrome();
try {
  const page = await browser.newPage({ viewport: { width: 960, height: 900 } });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  if (process.env.BATTER_FILE) {
    await page.route(/\/assets\/batter(?:_premium)?\.glb(?:\?.*)?$/, route =>
      route.fulfill({path: process.env.BATTER_FILE, contentType: 'model/gltf-binary'}));
  }
  await page.goto(url + '?seed=2026&gfx=ultra&dscale=0');
  await page.waitForFunction(() => window.__arena?.umpires?.length, null, { timeout: 180000 });
  await page.evaluate(async () => {
    const a = window.__arena;
    await a.ready;
    await a.extrasReady;
    a.calmClipTime = () => 0;
  });
  await page.addStyleTag({ content: 'main>*:not(.world){display:none!important}' });
  const shoot = async (name, shot, progress, pos, look) => {
    await page.evaluate(({ name, shot, progress, pos, look }) => {
      const a = window.__arena;
      if (!a.batActions.has(progress ? shot : 'Stance')) throw new Error('Missing pose ' + shot);
      a.debug = { shot, progress, pos, look };
      a.batter.root.traverse(o => {
        if (!o.isMesh) return;
        for (const m of [o.material].flat()) if (/Helmet|Grille|PadStraps|Fittings/.test(m.name)) m.visible = name !== 'face';
      });
    }, { name, shot, progress, pos, look });
    await page.waitForFunction(() => window.__arena.camera.position.distanceTo(
      window.__arena.camera.position.clone().fromArray(window.__arena.debug.pos)) < .001);
    await page.evaluate(() => new Promise(resolve => {
      let n = 0;
      const tick = () => ++n >= 8 ? resolve() : requestAnimationFrame(tick);
      requestAnimationFrame(tick);
    }));
    await page.screenshot({ path: out + '/' + name + '.png' });
  };
  for (const shot of ['stance', 'straight', 'cover', 'pull', 'sweep', 'cut', 'defend', 'loft']) {
    await shoot(shot, shot === 'stance' ? 'straight' : shot, shot === 'stance' ? 0 : .42,
      [2.05, 1.12, 7.18], [-.65, .85, 9.35]);
  }
  await shoot('shirt', 'straight', .19, [.43, 1.36, 9.1], [-.65, 1.26, 9.5]);
  await shoot('face', 'straight', 0, [-.41, 1.44, 8.67], [-.45, 1.445, 9.4]);
  await page.evaluate(() => window.__arena.setHandedness('left'));
  for (const shot of ['straight', 'pull']) await shoot('left-' + shot, shot, .42, [-2.05, 1.12, 7.18], [.65, .85, 9.35]);
  if (errors.length) throw new Error(errors.join('\n'));
} finally {
  await browser.close();
}
