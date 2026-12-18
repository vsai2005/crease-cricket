// Lists every texture slot in the running scene whose colour space is wrong for its role (dev server :45173):
// colour maps (map, emissiveMap, sheenColorMap, specularColorMap) must be sRGB; data maps must not be.
import { chromium } from '@playwright/test';
const b = await chromium.launch({ channel: 'chrome', args: ['--use-angle=d3d11'] });
const p = await b.newPage({ viewport: { width: 1280, height: 720 } });
await p.goto(`http://127.0.0.1:45173/?gfx=${process.argv[2] ?? 'ultra'}`);
await p.waitForFunction(() => window.__arena?.umpires?.length && window.__arena?.fielders?.length > 9, null, { timeout: 180000 });
await p.waitForTimeout(3000);
console.log(JSON.stringify(await p.evaluate(() => {
  const colour = ['map', 'emissiveMap', 'sheenColorMap', 'specularColorMap'], data = ['normalMap', 'roughnessMap', 'metalnessMap', 'aoMap', 'bumpMap', 'displacementMap', 'alphaMap', 'clearcoatNormalMap', 'lightMap'];
  const bad = [], seen = new Set(); let checked = 0;
  window.__arena.scene.traverse(o => {
    for (const m of [o.material].flat().filter(Boolean)) {
      if (seen.has(m)) continue; seen.add(m);
      for (const k of [...colour, ...data]) {
        const t = m[k]; if (!t) continue; checked++;
        const want = colour.includes(k) ? 'srgb' : '';
        if (t.colorSpace !== want && !(k === 'lightMap')) bad.push(`${m.name || m.type}.${k}: ${t.colorSpace || 'none'} (want ${want || 'none'})`);
      }
    }
  });
  const bg = window.__arena.scene.background;
  return { checked, bad, background: bg?.isTexture ? bg.colorSpace : bg?.getHexString?.() };
}), null, 1));
await b.close();
