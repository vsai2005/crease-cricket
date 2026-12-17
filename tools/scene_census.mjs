// node tools/scene_census.mjs <url> : phone emulation, start a match, report scene-graph and per-frame texture-upload counts.
import { chromium } from '@playwright/test';
const browser = await chromium.launch({ channel: 'chrome', args: ['--use-angle=d3d11', '--ignore-gpu-blocklist'] });
try {
  const page = await browser.newPage({ viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true, deviceScaleFactor: 3 });
  await page.goto(process.argv[2]);
  await page.getByRole('button', { name: 'Quick match' }).tap({ timeout: 150000 });
  const start = page.getByRole('button', { name: 'Start the over' });
  await start.waitFor({ state: 'visible', timeout: 150000 });
  while (!(await start.isEnabled())) await page.waitForTimeout(100);
  await start.tap();
  await page.locator('.score-hud').waitFor({ timeout: 150000 });
  await page.waitForTimeout(1500);
  console.log(JSON.stringify(await page.evaluate(async () => {
    const a = window.__arena, gl = a.renderer.getContext();
    let objects = 0, auto = 0, autoStatic = 0, bones = 0, skinned = 0, visibleSkinned = 0, meshes = 0;
    const byTop = {};
    a.scene.traverse(o => {
      objects++; if (o.matrixAutoUpdate) auto++; if (o.isBone) bones++;
      if (o.isSkinnedMesh) { skinned++; if (o.visible) visibleSkinned++; }
      if (o.isMesh) meshes++;
    });
    for (const c of a.scene.children) { let n = 0; c.traverse(() => n++); byTop[(c.name || c.type) + '#' + a.scene.children.indexOf(c)] = n; }
    const uploads = {}; const sub = gl.texSubImage2D.bind(gl), img = gl.texImage2D.bind(gl);
    const tag = (k, args) => { const w = args.find(x => x && x.width) ; const key = k + ' ' + (w ? (w.constructor.name + ' ' + w.width + 'x' + w.height) : args.slice(3,5).join('x')); uploads[key] = (uploads[key] || 0) + 1; };
    gl.texSubImage2D = (...args) => { tag('sub', args); return sub(...args); };
    gl.texImage2D = (...args) => { tag('img', args); return img(...args); };
    await new Promise(r => setTimeout(r, 3000));
    gl.texSubImage2D = sub; gl.texImage2D = img;
    const top = Object.entries(byTop).sort((x, y) => y[1] - x[1]).slice(0, 12);
    return { quality: a.quality, objects, matrixAutoUpdate: auto, bones, meshes, skinned, visibleSkinned, top, uploadsIn3s: uploads };
  }), null, 1));
} finally { await browser.close(); }
