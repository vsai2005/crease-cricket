// Realistic players plan step 3: every frame of every batting clip (stance and the six strokes, 60 per second of
// clip), the bottom hand's grip socket distance from its handle point after the CCD solve (the top hand carries the
// bat). Dev server on :45173. Usage: node tools/gripframes.mjs. Exit code 1 if any frame is over 2 cm.
import { chromium } from '@playwright/test';
const b = await chromium.launch({ channel: 'chrome', args: ['--ignore-gpu-blocklist'] });
const p = await b.newPage({ viewport: { width: 640, height: 360 } });
await p.goto('http://127.0.0.1:45173/?seed=2026&gfx=performance&dscale=0');
await p.waitForFunction(() => window.__arena?.umpires?.length, null, { timeout: 180000 });
await p.evaluate(async () => { await window.__arena.ready; });
const frame = () => p.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
const out = {};
for (const shot of ['straight', 'cover', 'pull', 'sweep', 'defend', 'loft']) {
  const errs = [], toe = [];
  for (let i = 0; i <= 60; i++) {
    await p.evaluate(([shot, k]) => { window.__arena.debug = { pos: [3, 1.5, 7], look: [-0.6, 1, 9.5], shot, progress: k }; }, [shot, i / 60]);
    await frame();
    const r = await p.evaluate(() => { const A = window.__arena, V = A.camera.position.constructor, t = new V(); (A.scene.getObjectByName('Bat_1') ?? A.batPivot).getWorldPosition(t); return { e: A.bottomGripError, toe: t.y }; });
    errs.push(r.e); toe.push(r.toe);
  }
  out[shot] = { maxCm: +(Math.max(...errs) * 100).toFixed(2), medianCm: +([...errs].sort((a, c) => a - c)[30] * 100).toFixed(2), toeRangeCm: +((Math.max(...toe) - Math.min(...toe)) * 100).toFixed(1) };
}
console.log(JSON.stringify(out));
const worst = Math.max(...Object.values(out).map(v => v.maxCm));
console.log('worst bottom-hand error', worst, 'cm');
await b.close();
process.exit(worst > 2 ? 1 : 0);
