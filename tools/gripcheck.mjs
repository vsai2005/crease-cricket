// Graphics V2: hand-on-bat check in the drawn stance: distance of each palm socket (Socket_BatGrip / _L) to the drawn
// bat's handle axis, plus which pose path is active. Dev server on :45173.
import { chromium } from '@playwright/test';
const b = await chromium.launch({ channel: 'chrome', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const p = await b.newPage({ viewport: { width: 640, height: 360 } });
await p.goto('http://127.0.0.1:45173/');
await p.waitForFunction(() => window.__arena?.batter, null, { timeout: 120000 });
await p.waitForTimeout(1500);
const out = await p.evaluate(() => {
  const a = window.__arena, root = a.batter.root;
  root.updateMatrixWorld(true);
  const names = []; root.traverse(o => { if (/Socket|hand_|Bat/i.test(o.name)) names.push(o.name); });
  const pos = n => { const o = root.getObjectByName(n); if (!o) return null; const v = o.getWorldPosition(o.position.clone()); return [v.x, v.y, v.z].map(x => +x.toFixed(3)); };
  const pivots = []; a.scene.traverse(o => { if (/bat/i.test(o.name) && o.type !== 'Bone') pivots.push(o.name + ':' + o.type); });
  const bp = a.batPivot; bp.updateMatrixWorld(true); const up = new bp.position.constructor(0, 1, 0).applyQuaternion(bp.getWorldQuaternion(bp.quaternion.clone())); const piv = bp.getWorldPosition(bp.position.clone());
  const dist = n => { const o = root.getObjectByName(n); const v = o.getWorldPosition(o.position.clone()).sub(piv); const along = v.dot(up); return { along: +along.toFixed(3), off: +v.clone().addScaledVector(up, -along).length().toFixed(3) }; };
  const L0 = root.getObjectByName('Socket_BatGrip_L').getWorldPosition(piv.clone()); const want = L0.clone().addScaledVector(up, -0.13); const sh = root.getObjectByName('upperarm_r').getWorldPosition(piv.clone()); const el = root.getObjectByName('lowerarm_r').getWorldPosition(piv.clone()); const wr = root.getObjectByName('hand_r').getWorldPosition(piv.clone());
  const reach = { shToWant: +sh.distanceTo(want).toFixed(3), upper: +sh.distanceTo(el).toFixed(3), lower: +el.distanceTo(wr).toFixed(3), shL: +root.getObjectByName('upperarm_l').getWorldPosition(piv.clone()).distanceTo(L0).toFixed(3) };
  const P = n => { const o = root.getObjectByName(n); return o ? [...o.getWorldPosition(piv.clone()).toArray()].map(x => +x.toFixed(3)) : null; };
  const bones = Object.fromEntries(['upperarm_l','upperarm_r','clavicle_l','clavicle_r','hand_l','hand_r','spine_03','Head','Socket_BatGrip','Socket_BatGrip_L'].map(n => [n, P(n)]));
  return { bones, reach, pivot: [piv.x, piv.y, piv.z].map(x => +x.toFixed(3)), up: [up.x, up.y, up.z].map(x => +x.toFixed(2)), R: dist('Socket_BatGrip'), L: dist('Socket_BatGrip_L'), visible: bp.visible, mode: a.debug?.mode ?? null, sockR: pos('Socket_BatGrip'), sockL: pos('Socket_BatGrip_L'), handL: pos('hand_l'), handR: pos('hand_r'), pivots: pivots.slice(0, 10), keys: Object.keys(a).slice(0, 40) };
});
console.log(JSON.stringify(out));
await b.close();
