// Realistic players plan step 2: body proportions of each character in the bind / idle pose: standing height, head
// height (crown to chin, from the head mesh's vertices above the neck bone), height in heads, wrist width.
// Dev server on :45173. Usage: node tools/proportions.mjs
import { chromium } from '@playwright/test';
const b = await chromium.launch({ channel: 'chrome', args: ['--ignore-gpu-blocklist'] });
const p = await b.newPage();
await p.goto('http://127.0.0.1:45173/?seed=2026&gfx=performance&dscale=0');
await p.waitForFunction(() => window.__arena?.umpires?.length, null, { timeout: 180000 });
await p.evaluate(async () => { await window.__arena.ready; });
console.log(JSON.stringify(await p.evaluate(() => {
  const A = window.__arena, V = A.camera.position.constructor, out = {};
  const measure = (name, actor) => {
    const v = new V(), pts = [];
    // Rest pose: every rig bone back to its rest local transform (measured, then the live pose is restored next frame).
    for (const { bone, restLocalQ, restLocalP } of actor.rig.bones.values()) { bone.quaternion.copy(restLocalQ); bone.position.copy(restLocalP); }
    actor.root.updateMatrixWorld(true);
    actor.root.traverse(o => { if (!o.isSkinnedMesh || o.name === 'ShadowProxy') return; const pos = o.geometry.attributes.position;
      for (let i = 0; i < pos.count; i += 3) { o.getVertexPosition(i, v); v.applyMatrix4(o.matrixWorld); pts.push([v.x, v.y, v.z]); } });
    const base = actor.root.position.y, top = Math.max(...pts.map(q => q[1]));
    const neck = actor.rig.b('neck_01').getWorldPosition(new V()), head = actor.rig.b('Head').getWorldPosition(new V());
    // Chin ~ a little below the head joint (mannequin Head bone sits at the skull base / top of the neck).
    const chin = head.y - 0.04, heads = (top - base) / (top - chin);
    // Wrist: vertices in a 2 cm slab across the forearm, 3 cm above the wrist joint; width = widest extent across the slab.
    const wrist = s => { const hp = actor.rig.b('hand_' + s).getWorldPosition(new V()), ep = actor.rig.b('lowerarm_' + s).getWorldPosition(new V());
      const ax = hp.clone().sub(ep).normalize(), c = hp.clone().addScaledVector(ax, -0.03);
      const slab = pts.filter(q => { const d = new V(q[0] - c.x, q[1] - c.y, q[2] - c.z), along = d.dot(ax); return Math.abs(along) < 0.01 && d.length() < 0.07; });
      let w = 0; for (const a of slab) for (const q of slab) w = Math.max(w, Math.hypot(a[0] - q[0], a[1] - q[1], a[2] - q[2]));
      return w; };
    out[name] = { height: +(top - base).toFixed(3), head: +(top - chin).toFixed(3), heads: +heads.toFixed(2), wristL_cm: +(wrist('l') * 100).toFixed(1), wristR_cm: +(wrist('r') * 100).toFixed(1), neckY: +neck.y.toFixed(3) };
  };
  measure('batter', A.batter); measure('bowler', A.bowler); measure('keeper', A.fielders[0]); measure('fielder', A.fielders[1]); measure('umpire', A.umpires[0]);
  return out;
}), null, 1));
await b.close();
