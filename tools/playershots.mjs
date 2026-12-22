// Realistic players plan step 1: fixed side-on and behind-the-bowler frames at key moments, with joint angles
// (apps/web/src/render/boneAngles.ts) for each subject. Dev server on :45173.
// Usage: node tools/playershots.mjs [tag=players] [gfx=balanced]
// Writes test-results/players/<tag>-<moment>-<view>.png and test-results/players/<tag>-angles.json.
import { mkdir, writeFile } from 'node:fs/promises';
import { chromium } from '@playwright/test';

const [tag = 'players', gfx = 'balanced'] = process.argv.slice(2);
const OUT = 'test-results/players';
await mkdir(OUT, { recursive: true });
const b = await chromium.launch({ channel: 'chrome', args: ['--ignore-gpu-blocklist'] });
const p = await b.newPage({ viewport: { width: 960, height: 720 } });
const errors = []; p.on('pageerror', e => errors.push(String(e).slice(0, 200)));
await p.goto(`http://127.0.0.1:45173/?seed=2026&gfx=${gfx}&dscale=0`);
await p.waitForFunction(() => window.__arena?.umpires?.length, null, { timeout: 180000 });
await p.evaluate(async () => { await window.__arena.ready; window.__angles = await import('/apps/web/src/render/boneAngles.ts'); });
await p.addStyleTag({ content: 'main>*:not(.world){display:none!important}.world-shade{display:none!important}' });

/** Pose the scene (debug fields), aim a camera at the subject, return the subject's root position and limb angles. */
const pose = async (debug, subject) => p.evaluate(([debug, subject]) => {
  const A = window.__arena, THREE = A.camera.constructor;
  A.debug = { pos: [0, 2, 0], look: [0, 1, 1], ...debug };
  const actor = subject === 'batter' ? A.batter : subject === 'bowler' ? A.bowler : subject === 'keeper' ? A.fielders[0]
    : A.fielders.slice(1).filter(f => f.root.visible).sort((a, b2) => Math.hypot(a.root.position.x - 2, a.root.position.z - 14) - Math.hypot(b2.root.position.x - 2, b2.root.position.z - 14))[0];
  return { root: actor.root.position.toArray().map(v => +v.toFixed(2)), subject };
}, [debug, subject]);
const angles = async subject => p.evaluate(subject => {
  const A = window.__arena, v = A.camera.position.clone();
  const actor = subject === 'batter' ? A.batter : subject === 'bowler' ? A.bowler : subject === 'keeper' ? A.fielders[0]
    : A.fielders.slice(1).filter(f => f.root.visible).sort((a, b2) => Math.hypot(a.root.position.x - 2, a.root.position.z - 14) - Math.hypot(b2.root.position.x - 2, b2.root.position.z - 14))[0];
  return window.__angles.limbAngles(n => actor.rig.b(n), v);
}, subject);
const frame = () => p.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));

// Backlift peak: the straight drive's progress where the bat's toe is highest (sampled before contact).
await pose({ shot: 'straight', progress: 0 }, 'batter');
let peak = { k: 0.2, y: -Infinity };
for (let k = 0; k <= 0.42; k += 0.02) {
  await p.evaluate(k => { window.__arena.debug.progress = k; }, k); await frame();
  const y = await p.evaluate(() => { const A = window.__arena, b2 = A.scene.getObjectByName('Bat_1') ?? A.batter.rig.b('hand_r'); const v = A.camera.position.clone(); b2.getWorldPosition(v); return v.y; });
  if (y > peak.y) peak = { k: +k.toFixed(2), y };
}
const { BATTING_CONTACT_PROGRESS = 0.42 } = {};
const R = { pace: { bfc: 10 / 30, ffc: 19 / 30, release: 22 / 30 } };
const moments = [
  { name: 'stance', subject: 'batter', debug: { shot: 'straight', progress: 0 } },
  { name: 'backlift', subject: 'batter', debug: { shot: 'straight', progress: peak.k } },
  { name: 'contact', subject: 'batter', debug: { shot: 'straight', progress: BATTING_CONTACT_PROGRESS } },
  { name: 'bowler-bfc', subject: 'bowler', debug: { bowlT: R.pace.bfc, bowlStyle: 'pace' } },
  { name: 'bowler-ffc', subject: 'bowler', debug: { bowlT: R.pace.ffc, bowlStyle: 'pace' } },
  { name: 'bowler-release', subject: 'bowler', debug: { bowlT: R.pace.release, bowlStyle: 'pace' } },
  { name: 'keeper-crouch', subject: 'keeper', debug: { mode: 'keep-crouch' } },
  { name: 'slip-crouch', subject: 'slip', debug: {} },
];
const report = { tag, backliftPeakProgress: peak.k, moments: {} };
for (const m of moments) {
  const { root } = await pose(m.debug, m.subject);
  await frame();
  const [x, , z] = root;
  // Side-on: 4.5 m to the subject's off side (+x), level with the hips. Behind the bowler: 7 m behind along the pitch.
  const towardBatter = m.subject === 'bowler' ? 1 : -1;
  const views = { 'side-on': { pos: [x + 4.5, 1.1, z], look: [x, 0.95, z] }, 'behind-bowler': { pos: [x, 1.8, z - 7 * (m.subject === 'bowler' ? 1 : -towardBatter) * (m.subject === 'bowler' ? 1 : 1)], look: [x, 1.0, z] } };
  if (m.subject !== 'bowler') views['behind-bowler'].pos = [x - 0.3, 1.8, z - 7];
  for (const [view, cam] of Object.entries(views)) {
    await p.evaluate(([cam, debug]) => { window.__arena.debug = { ...window.__arena.debug, ...debug, pos: cam.pos, look: cam.look }; }, [cam, m.debug]);
    await frame(); await frame();
    await p.screenshot({ path: `${OUT}/${tag}-${m.name}-${view}.png` });
  }
  report.moments[m.name] = { subject: m.subject, root, angles: await angles(m.subject) };
}
report.errors = errors;
await writeFile(`${OUT}/${tag}-angles.json`, JSON.stringify(report, null, 2) + '\n');
console.log(JSON.stringify(report.moments, null, 0));
console.log('backlift peak at progress', peak.k, 'errors', errors.length);
await b.close();
