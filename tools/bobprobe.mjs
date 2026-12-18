// Vertical motion of each player while standing: hips and root world y, sampled every frame for SECONDS in the
// 'ready' phase. Dev server :45173. Usage: node tools/bobprobe.mjs [gfx=performance] [view=phone|desk] [seconds=4]
import { chromium } from '@playwright/test';
const [gfx = 'performance', view = 'phone', secs = '4'] = process.argv.slice(2);
const b = await chromium.launch({ channel: 'chrome', args: ['--use-angle=d3d11', '--ignore-gpu-blocklist'] });
const p = await b.newPage(view === 'phone' ? { viewport: { width: 844, height: 390 }, deviceScaleFactor: 3, hasTouch: true, isMobile: true } : { viewport: { width: 1280, height: 720 } });
await p.goto(`http://127.0.0.1:45173/?gfx=${gfx}`);
const go = l => view === 'phone' ? l.tap() : l.click();
const qm = p.getByRole('button', { name: 'Quick match' }); await qm.waitFor({ timeout: 180000 }); while (!(await qm.isEnabled())) await p.waitForTimeout(200);
await go(qm);
const st = p.getByRole('button', { name: 'Start the over' }); await st.waitFor({ timeout: 180000 }); while (!(await st.isEnabled())) await p.waitForTimeout(200);
await go(st); await p.locator('.score-hud').waitFor({ timeout: 180000 });
await p.waitForTimeout(1500);
const r = await p.evaluate(secs => new Promise(done => {
  const A = window.__arena, V = new A.ball.position.constructor();
  const actors = [['batter', A.batter], ['bowler', A.bowler], ...A.fielders.map((f, i) => [i ? `fielder${i}` : 'keeper', f]), ...(A.umpires ?? []).map((u, i) => [`umpire${i}`, u])];
  const track = actors.map(([name, a]) => { let hips; a.root.traverse(o => { if (!hips && /hips|pelvis/i.test(o.name)) hips = o; }); return { name, a, hips, hy: [], ry: [], fy: [] }; });
  let foot = {}; for (const t of track) t.a.root.traverse(o => { if (!t.foot && /foot_l|leftfoot|foot\.l/i.test(o.name)) t.foot = o; });
  const t0 = performance.now(), phases = new Set(), ph = [];
  const step = () => {
    phases.add(window.__snap?.phase); ph.push(window.__snap?.phase);
    for (const t of track) { t.ry.push(t.a.root.position.y); if (t.hips) { t.hips.getWorldPosition(V); t.hy.push(V.y); } if (t.foot) { t.foot.getWorldPosition(V); t.fy.push(V.y); } }
    if (performance.now() - t0 < secs * 1000) requestAnimationFrame(step);
    else { const rng = a => a.length ? +((Math.max(...a) - Math.min(...a)) * 100).toFixed(1) : null;
      done({ phases: [...phases], frames: track[0].ry.length, rows: track.map(t => { const by = k => t.hy.filter((_, i) => ph[i] === k), r = by('ready'), w = by('bowling');
        // bobs: direction changes of the hips (> 3 mm) per second while ready
        let turns = 0, dir = 0, ref = r[0]; for (const y of r) { const d = y - ref; if (Math.abs(d) > .003) { const s = Math.sign(d); if (dir && s !== dir) turns++; dir = s; ref = y; } }
        return { name: t.name, readyHipsCm: rng(r), bowlingHipsCm: rng(w), readyTurnsPerS: +(turns / (r.length / 60)).toFixed(1), footCm: rng(t.fy), visible: t.a.root.visible }; }) }); }
  };
  requestAnimationFrame(step);
}), +secs);
console.log(JSON.stringify(r.phases), r.frames); for (const x of r.rows) console.log(JSON.stringify(x));
await b.close();
