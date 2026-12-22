// Motion V3 trace (dev server): per-pose root / feet / ankle visibility from a fake camera file, for diagnosing the
// body pipeline on real MediaPipe output. Usage: node tools/v3trace.mjs <video.y4m> [seconds] > trace.jsonl
import { chromium } from '@playwright/test';
const video = process.argv[2], secs = +(process.argv[3] ?? 14);
const b = await chromium.launch({ channel: 'chrome', args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', `--use-file-for-fake-video-capture=${video}`] });
const p = await (await b.newContext({ viewport: { width: 1280, height: 720 }, permissions: ['camera'] })).newPage();
await p.goto('http://127.0.0.1:45173/?seed=2026&body=balanced');
await p.waitForFunction(() => !document.querySelector('.primary')?.disabled, null, { timeout: 90000 });
await p.click('.primary'); await p.waitForTimeout(300);
await p.selectOption('select >> nth=2', 'camera'); await p.selectOption('select >> nth=5', 'free');
await p.click('.primary'); await p.waitForTimeout(500); await p.click('text=Enable camera');
await p.waitForFunction(() => !!document.querySelector('.score-hud'), null, { timeout: 120000 });
await p.evaluate(() => {
  window.__trace = []; let last = -1;
  setInterval(() => {
    const m = window.__motion, s = m?.body, f = window.__lastPose?.frame;
    if (!s || !f || s.t === last) return; last = s.t;
    const v = (i) => +f.landmarks[i * 4 + 3]?.toFixed(2);
    const r3 = (q) => q ? [+q.x.toFixed(3), +q.y.toFixed(3), +q.z.toFixed(3)] : null;
    const bp = m.tracker.bat.latest, gz = m.tracker.fullBody.root.pz, rs = m.tracker.fullBody.root.shape;
    window.__trace.push({ t: Math.round(s.t), id: s.identity.state, acc: s.identity.accept, why: s.identity.reason ?? null, gate: { br: m.tracker.fullBody.root.depthBranch, mv: gz.moving, sig: +gz.sigma.toFixed(3), set: gz.settledShape && [+gz.settledShape.lean.toFixed(3), +gz.settledShape.ratio.toFixed(3)], cur: rs && [+rs.lean.toFixed(3), +rs.ratio.toFixed(3)], hold: Math.round(s.t - gz.lastPoseChange) }, batRoot: r3(bp?.root), batT: bp ? Math.round(bp.timestamp) : null, grip: r3(bp?.grip), dir: r3(bp?.dir), trusted: bp?.trusted ?? null, root: r3(s.root?.pelvis), cue: s.root?.cue, dist: s.root ? +s.root.distance.toFixed(2) : null,
      fL: s.feet[0] && { p: r3(s.feet[0].tracked), pl: s.feet[0].planted, lift: +s.feet[0].lift.toFixed(3), sp: +s.feet[0].speed.toFixed(2), st: s.feet[0].state },
      fR: s.feet[1] && { p: r3(s.feet[1].tracked), pl: s.feet[1].planted, lift: +s.feet[1].lift.toFixed(3), sp: +s.feet[1].speed.toFixed(2), st: s.feet[1].state },
      vis: { la: v(27), ra: v(28), lh: v(23), rh: v(24) } });
  }, 10);
});
await p.waitForTimeout(secs * 1000);
for (const row of await p.evaluate(() => window.__trace)) console.log(JSON.stringify(row));
await b.close();
