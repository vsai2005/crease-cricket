// Players fix: does the bat pass through the batter's legs / pads? For the stance (60 idle samples) and every frame of
// each stroke clip, the minimum clearance (m) between the blade (bat shoulder -> toe, 3 cm half thickness) and the leg
// segments (thigh 8 cm, shin + pad 9.5 cm radius). Negative = inside the leg. Dev server :45173.
// Usage: node tools/batclearance.mjs [--json]. Exit 1 if any frame is inside.
import { chromium } from '@playwright/test';
const b = await chromium.launch({ channel: 'chrome', args: ['--ignore-gpu-blocklist'] });
const p = await b.newPage({ viewport: { width: 640, height: 360 } });
await p.goto('http://127.0.0.1:45173/?seed=2026&gfx=performance&dscale=0');
await p.waitForFunction(() => window.__arena?.umpires?.length, null, { timeout: 180000 });
await p.evaluate(async () => { await window.__arena.ready; });
const measure = () => p.evaluate(() => {
  const A = window.__arena, V = A.camera.position.constructor, rig = A.batter.rig, piv = A.batPivot;
  piv.updateMatrixWorld(true);
  const toW = y => piv.localToWorld(new V(0, y, 0));
  const blade = [toW(-0.13), toW(-0.78)], bone = n => rig.b(n).getWorldPosition(new V());
  const seg = (a1, a2, b1, b2) => { // closest distance between two segments (sampled)
    let m = Infinity; for (let i = 0; i <= 24; i++) { const pnt = a1.clone().lerp(a2, i / 24), d = b2.clone().sub(b1), t = Math.max(0, Math.min(1, pnt.clone().sub(b1).dot(d) / d.lengthSq())); m = Math.min(m, pnt.distanceTo(b1.clone().addScaledVector(d, t))); } return m; };
  let worst = { c: Infinity, part: '' };
  for (const s of ['l', 'r']) for (const [a, c, r, part] of [['thigh_' + s, 'calf_' + s, 0.08, 'thigh_' + s], ['calf_' + s, 'foot_' + s, 0.095, 'shin_' + s]]) {
    const c2 = seg(blade[0], blade[1], bone(a), bone(c)) - r - 0.03; if (c2 < worst.c) worst = { c: c2, part };
  }
  return worst;
});
const frame = () => p.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
const out = {};
for (const shot of ['stance', 'straight', 'cover', 'pull', 'sweep', 'defend', 'loft']) {
  let worst = { c: Infinity, part: '', k: 0 };
  for (let i = 0; i <= 40; i++) {
    const k = shot === 'stance' ? 0 : i / 40;
    await p.evaluate(([s, k, i]) => { const A = window.__arena; A.debug = { pos: [3, 1.5, 7], look: [-0.6, 1, 9.5], shot: s === 'stance' ? 'straight' : s, progress: k }; if (s === 'stance') A.idleClock = i * 0.05; }, [shot, k, i]);
    await frame();
    const m = await measure(); if (m.c < worst.c) worst = { ...m, k: +k.toFixed(3) };
  }
  out[shot] = { clearanceCm: +(worst.c * 100).toFixed(1), part: worst.part, atProgress: worst.k };
}
console.log(JSON.stringify(out));
await b.close();
process.exit(Object.values(out).some(v => v.clearanceCm < 0) ? 1 : 0);
