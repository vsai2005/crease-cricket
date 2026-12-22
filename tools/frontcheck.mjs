// Which way does each character's body point for a given root rotation? Toe vector (foot -> ball bone) at the current
// pose, world space, plus root rotation. Dev server on :45173.
import { chromium } from '@playwright/test';
const b = await chromium.launch({ channel: 'chrome', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const p = await b.newPage({ viewport: { width: 320, height: 200 } });
await p.goto('http://127.0.0.1:45173/?seed=2026');
await p.waitForFunction(() => window.__arena?.bowler, null, { timeout: 120000 });
await p.waitForTimeout(1500);
console.log(await p.evaluate(() => {
  const a = window.__arena, out = {};
  for (const [n, act] of [['bowler', a.bowler], ['batter', a.batter], ['f1', a.fielders[1]]]) {
    act.root.updateMatrixWorld(true);
    const bones = []; act.root.traverse(o => { if (/foot|ball_/.test(o.name)) bones.push(o.name + ':' + o.type); });
    const f = act.root.getObjectByName('foot_l'), bl = act.root.getObjectByName('ball_l');
    const v = f && bl ? bl.getWorldPosition(f.position.clone()).sub(f.getWorldPosition(f.position.clone())) : null;
    out[n] = { ry: +act.root.rotation.y.toFixed(2), toe: v && [+v.x.toFixed(2), +v.z.toFixed(2)], bones: bones.slice(0, 6) };
  }
  return JSON.stringify(out);
}));
await b.close();
