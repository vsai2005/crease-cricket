// Which way each fielder faces while waiting: cosine between the chest's forward and the direction to the striker
// (1 = facing the batter, -1 = back to the batter). Dev server :45173. Usage: node tools/facing.mjs [query]
import { chromium } from '@playwright/test';
const q = process.argv[2] ?? '';
const b = await chromium.launch({ channel: 'chrome', args: ['--use-angle=d3d11'] });
const p = await b.newPage({ viewport: { width: 844, height: 390 }, deviceScaleFactor: 3, hasTouch: true, isMobile: true });
await p.goto(`http://127.0.0.1:45173/?seed=2026&${q || 'gfx=balanced'}`);
const qm = p.getByRole('button', { name: 'Quick match' }); await qm.waitFor({ timeout: 180000 }); while (!(await qm.isEnabled())) await p.waitForTimeout(200); await qm.tap();
const st = p.getByRole('button', { name: /Start the (over|match)/ }); await st.waitFor({ timeout: 180000 }); while (!(await st.isEnabled())) await p.waitForTimeout(200); await st.tap();
for (let n = 0; n < 40; n++) { await p.waitForTimeout(250);
console.log(q || 'default', JSON.stringify(await p.evaluate(() => {
  const A = window.__arena, V = A.ball.position.constructor, out = [];
  const bat = A.batter.root.getWorldPosition(new V());
  for (const [i, f] of A.fielders.entries()) {
    if (!f.root.visible) continue;
    const l = f.rig.b('upperarm_l').getWorldPosition(new V()), r = f.rig.b('upperarm_r').getWorldPosition(new V());
    const across = r.clone().sub(l); const fwd = new V(0, 1, 0).cross(across).normalize(); // up x (l->r)
    const to = bat.clone().sub(f.root.getWorldPosition(new V())); to.y = 0; to.normalize(); fwd.y = 0; fwd.normalize();
    if (i < 3) out.push(`${i}:${f.poseSource}:${fwd.dot(to).toFixed(2)}`);
  }
  const k = (window.__snap?.fielders ?? []).find(x => x.role === 'keeper');
  return { ph: window.__snap?.phase + '/' + window.__snap?.stage, out, keeper: k && { state: k.state, action: k.action, facing: +k.facing?.toFixed(2), x: +k.x.toFixed(2), z: +k.z.toFixed(2), hasBall: k.hasBall } };
}))); }
await b.close();
