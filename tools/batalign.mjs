// Visible bat vs physics bat collider in CAMERA play, using the privacy-safe synthetic clip (tools/makeavatarvideo.mjs).
// Every frame: centre distance and axis angle between the drawn bat mesh and the collider drawn from the engine's latest
// bat sample (the same batToWorld transform; the drawn bat is at render time, the collider at the last pose's time).
// Needs the dev server on :45173. Usage: node tools/batalign.mjs <video.y4m> [seconds]
import { chromium } from '@playwright/test';
const video = (await import('node:path')).resolve(process.argv[2]), secs = +(process.argv[3] ?? 25);
const b = await chromium.launch({ channel: 'chrome', args: ['--enable-unsafe-swiftshader', '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', `--use-file-for-fake-video-capture=${video}`] });
const ctx = await b.newContext({ viewport: { width: 1280, height: 720 }, permissions: ['camera'] });
const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message));
await p.goto('http://127.0.0.1:45173/?seed=2026&physdiag=1' + (process.env.Q ? '&' + process.env.Q : ''));
await p.waitForFunction(() => !document.querySelector('.primary')?.disabled, null, { timeout: 90000 });
await p.click('.primary'); await p.waitForTimeout(300);
await p.selectOption('select >> nth=2', 'camera');
await p.click('.primary'); await p.waitForTimeout(500); await p.click('text=Enable camera');
await p.waitForFunction(() => !!document.querySelector('.score-hud'), null, { timeout: 120000 }).catch(async e => { await p.screenshot({ path: 'test-results/shots/bat-align-fail.png' }); console.log(await p.evaluate(() => document.querySelector('[role=status]')?.textContent)); throw e; });
await p.evaluate(() => {
  const a = window.__arena; a.setColliderDebug(true); const V = a.ball.position.constructor, out = window.__align = [];
  const tick = () => {
    const bat = a.batPivot.getObjectByName('Bat'), d = a.diag;
    if (bat && d?.blade.visible && a.batPivot.visible !== false) {
      a.scene.updateMatrixWorld(true);
      // Drawn bat: blade axis = pivot -Y; collider: blade box +Y is "toward the grip" (setFromUnitVectors(Y, -dir)).
      const axisDrawn = new V(0, -1, 0).applyQuaternion(a.batPivot.getWorldQuaternion(new a.batPivot.quaternion.constructor())).normalize();
      // Reference: the authoritative playout bat (the physics samples interpolated as the collision sweep does), when
      // present; else the newest physics sample drawn by the collider overlay.
      const pb = window.__playoutBat;
      const axisCol = pb ? new V(pb.tip.x - pb.grip.x, pb.tip.y - pb.grip.y, pb.tip.z - pb.grip.z).normalize() : new V(0, -1, 0).applyQuaternion(d.blade.quaternion).normalize();
      // Project every drawn-bat vertex onto the collider's axis (from the collider's grip point): along-axis extent
      // should match BAT_GEOMETRY (handleTop -0.12 .. toe 0.84 m) and the perpendicular centroid offset should be ~0.
      const grip = pb ? new V(pb.grip.x, pb.grip.y, pb.grip.z) : d.handle.position.clone().addScaledVector(axisCol, -(0.19 - 0.12) / 2);
      // Smoothness: did the drawn bat's toe move since the previous probe frame?
      const toe = grip.clone().addScaledVector(axisCol, 0.84); const moved = window.__lastToe ? toe.distanceTo(window.__lastToe) : 0; window.__lastToe = toe.clone();
      let amin = Infinity, amax = -Infinity, perp = new V(), cnt = 0; const v = new V();
      bat.traverse(o => { if (!o.isMesh) return; const pos = o.geometry.attributes.position; for (let i = 0; i < pos.count; i += 3) { v.fromBufferAttribute(pos, i).applyMatrix4(o.matrixWorld).sub(grip); const al = v.dot(axisCol); amin = Math.min(amin, al); amax = Math.max(amax, al); perp.add(v.addScaledVector(axisCol, -al)); cnt++; } });
      perp.multiplyScalar(1 / Math.max(1, cnt));
      const n2 = document.getElementById('game-state');
      // Class: what the drawn bat is (replay of a recorded ball, the tracked live bat, or an animated bat in hand).
      const cls = a.replaying ? 'replay' : a.wasLive ? (pb && pb.inferredMs > 0 ? 'inferred' : 'measured') : 'animated';
      out.push({ cls, moved, phase: n2.dataset.phase, dist: perp.length(), amin, amax, ang: Math.acos(Math.min(1, Math.abs(axisDrawn.dot(axisCol)))) * 180 / Math.PI });
    }
    // Contact alignment: per frame the drawn ball and the drawn blade segment (grip -> toe); every engine bat contact
    // (authoritative point, measured bat) is matched afterwards to the frame where the drawn ball was nearest to it.
    if (bat) {
      const ax = new V(0, -1, 0).applyQuaternion(a.batPivot.getWorldQuaternion(new a.batPivot.quaternion.constructor())).normalize();
      const g = a.batPivot.position.clone().addScaledVector(ax, -0.06);
      (window.__frames ??= []).push({ t: performance.now(), ball: a.ball.position.clone(), g, ax });
      if (window.__frames.length > 600) window.__frames.shift();
    }
    for (const e of window.__events ?? []) if (e.type === 'bat' && !(window.__seenBat ??= new Set()).has(e)) {
      window.__seenBat.add(e); const P = new V(e.x, e.y, e.z), now = performance.now();
      let best = null; for (const f of window.__frames ?? []) { if (now - f.t > 700) continue; const db = f.ball.distanceTo(P); if (!best || db < best.db) best = { db, f }; }
      if (best) { const f = best.f, along = Math.max(-0.12, Math.min(0.84, P.clone().sub(f.g).dot(f.ax))), seg = f.g.clone().addScaledVector(f.ax, along).distanceTo(P);
        (window.__contacts ??= []).push({ ballGap: best.db, batGap: seg, lagMs: now - f.t }); }
    }
    // Batting verdicts shown in camera play, and the result line (which names tracking loss and the rejected samples).
    const fl = document.querySelector('.verdict-flash')?.textContent, ph = document.getElementById('game-state').dataset.phase;
    const v = window.__verdicts ??= { flashes: [], results: [], last: '', lastPh: '' };
    if (fl && fl !== v.last) v.flashes.push(fl); v.last = fl ?? '';
    if (ph === 'result' && v.lastPh !== 'result') setTimeout(() => v.results.push(document.querySelector('.delivery-label p')?.textContent ?? ''), 300);
    v.lastPh = ph;
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
});
await p.waitForTimeout(secs * 1000);
const r = await p.evaluate(() => window.__align);
const q = (a, k) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[Math.min(s.length - 1, Math.floor(s.length * k))] : NaN; };
for (const ph of ['ready', 'bowling', 'flight', 'result'].flatMap(p => ['measured', 'inferred', 'live', 'replay', 'animated'].map(c => p + '/' + c))) {
  const x = r.filter(o => o.phase + '/' + o.cls === ph); if (!x.length) continue;
  console.log(`${ph}: drawn bat along collider axis ${q(x.map(o => o.amin), .5).toFixed(3)}..${q(x.map(o => o.amax), .5).toFixed(3)} m (collider -0.120..0.840)`);
  const mv = x.filter(o => o.moved > 0.002).length; console.log(`${ph}: drawn bat moved on ${(mv / x.length * 100).toFixed(0)}% of probe frames`);
  console.log(`${ph}: n=${x.length} perpendicular offset median ${(q(x.map(o => o.dist), .5) * 100).toFixed(1)} cm p95 ${(q(x.map(o => o.dist), .95) * 100).toFixed(1)} cm | axis median ${q(x.map(o => o.ang), .5).toFixed(1)}° p95 ${q(x.map(o => o.ang), .95).toFixed(1)}°`);
}
const cs = await p.evaluate(() => window.__contacts ?? []);
console.log(`contacts: ${cs.length}` + (cs.length ? ` | drawn blade axis to the engine contact point (frame where the drawn ball was nearest): median ${(q(cs.map(c => c.batGap), .5) * 100).toFixed(1)} cm max ${(Math.max(...cs.map(c => c.batGap)) * 100).toFixed(1)} cm | drawn ball there ${(q(cs.map(c => c.ballGap), .5) * 100).toFixed(1)} cm | contact shown ${q(cs.map(c => c.lagMs), .5).toFixed(0)} ms after that frame` : ''));
console.log('contact rows:', JSON.stringify(cs.map(c => [+(c.batGap * 100).toFixed(1), +(c.ballGap * 100).toFixed(1), Math.round(c.lagMs)])));
const vv = await p.evaluate(() => window.__verdicts);
console.log('verdict flashes:', JSON.stringify(vv?.flashes));
console.log('result lines:', JSON.stringify(vv?.results));
await p.screenshot({ path: 'test-results/shots/bat-align.png' });
console.log('page errors:', errs.length ? errs : 'none');
await b.close();
