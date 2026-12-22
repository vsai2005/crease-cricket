// Controlled reference movement for the live batter (bat-only mode): a straight-drive arc fed as the tracked bat.
// Measures palm-socket error against the held bat frame, elbow
// angles and pelvis / shoulder turn through the swing. Synthetic: verifies the retargeting, not human accuracy.
// Needs the dev server on :45173. Usage: node tools/ikprobe.mjs [hand]
import { chromium } from '@playwright/test';
const hand = process.argv[2] ?? 'right';
const b = await chromium.launch({ channel: 'chrome', args: ['--enable-unsafe-swiftshader'] });
const p = await b.newPage({ viewport: { width: 900, height: 600 } });
await p.goto('http://127.0.0.1:45173/?seed=2026');
await p.waitForFunction(() => !document.querySelector('.primary')?.disabled && window.__arena?.batter, null, { timeout: 90000 });
const out = await p.evaluate(async (hand) => {
  const { gripFrame } = await import('/apps/web/src/battingGrip.ts');
  const a = window.__arena, V = a.ball.position.constructor, h = hand === 'left' ? -1 : 1;
  a.setHandedness?.(hand);
  // The app clears the live bat every frame outside camera play: hold the reference bat for this probe.
  a.setLiveBat = () => {};
  const rows = [];
  // Reference movements. drive: backlift behind the shoulder, downswing along the pitch, high finish. pull: horizontal
  // bat swept from off to leg across the body (lateral grip movement). Each pose measured after 2 frames (dynamic, the
  // batter's root still following) and after 24 frames (static hold).
  const N = 20, refs = [];
  for (const shot of ['drive', 'pull']) for (let i = 0; i <= N; i++) {
    const k = i / N;
    if (shot === 'drive') { const ang = (-150 + 300 * k) * Math.PI / 180; refs.push({ shot, k, grip: new V(-0.25 * h, 1.05 - 0.15 * Math.sin(k * Math.PI), 9.2 - 0.25 * Math.sin(ang)), dir: new V(0.12 * h, -Math.cos(ang), -Math.sin(ang)).normalize() }); }
    else { const az = (80 - 160 * k) * Math.PI / 180; refs.push({ shot, k, grip: new V((0.1 - 0.6 * k) * h, 1.2, 9.05), dir: new V(Math.sin(az) * h, -0.15, -Math.cos(az)).normalize() }); }
  }
  for (const ref of refs) for (const hold of [2, 24]) {
    const { grip, dir, k, shot } = ref;
    if (hold === 2) { /* dynamic: continue from the previous pose */ }
    const tip = grip.clone().addScaledVector(dir, 0.84);
    a.liveBat = { grip: { x: grip.x, y: grip.y, z: grip.z }, tip: { x: tip.x, y: tip.y, z: tip.z } };
    for (let f = 0; f < hold; f++) await new Promise(r => requestAnimationFrame(r));
    const r = a.batter.rig, w = n => r.b(n).getWorldPosition(new V());
    a.batter.root.updateMatrixWorld(true);
    const topSide = h === 1 ? 'l' : 'r', botSide = h === 1 ? 'r' : 'l';
    const frame = a.batPivot.getWorldQuaternion(a.batPivot.quaternion.clone());
    const origin = a.batPivot.getWorldPosition(new V());
    const error = (side, top) => w(side === 'l' ? 'Socket_BatGrip_L' : 'Socket_BatGrip')
      .distanceTo(origin.clone().add(gripFrame(frame, topSide, top).offset));
    const elbow = s => { const u = w(`upperarm_${s}`), l = w(`lowerarm_${s}`), hd = w(`hand_${s}`); return Math.acos(Math.max(-1, Math.min(1, u.clone().sub(l).normalize().dot(hd.clone().sub(l).normalize())))) * 180 / Math.PI; };
    const yawOf = n => { const q = r.b(n).getWorldQuaternion(new a.batPivot.quaternion.constructor()); const f = new V(0, 0, 1).applyQuaternion(q); return Math.atan2(f.x, f.z) * 180 / Math.PI; };
    rows.push({ shot, hold, k, top: error(topSide, true), bot: error(botSide, false), elbowTop: elbow(topSide), elbowBot: elbow(botSide), pelvis: yawOf('pelvis'), spine: yawOf('spine_03') });
  }
  return rows;
}, hand);
const q = (a, f) => { const x = [...a].sort((u, v) => u - v); return x[Math.floor(x.length * f)]; };
for (const shot of ['drive', 'pull']) for (const hold of [2, 24]) {
  const o = out.filter(r => r.shot === shot && r.hold === hold), top = o.map(r => r.top), bot = o.map(r => r.bot), rng = f => (Math.max(...o.map(f)) - Math.min(...o.map(f))).toFixed(0);
  console.log(`${hand} ${shot} ${hold === 2 ? 'dynamic' : 'static '}: hand error top median ${(q(top, .5) * 100).toFixed(1)} max ${(Math.max(...top) * 100).toFixed(1)} cm, bottom median ${(q(bot, .5) * 100).toFixed(1)} max ${(Math.max(...bot) * 100).toFixed(1)} cm, frames > 1 cm ${o.filter(r => r.top > 0.01 || r.bot > 0.01).length}/${o.length} | elbows top ${Math.min(...o.map(r => r.elbowTop)).toFixed(0)}-${Math.max(...o.map(r => r.elbowTop)).toFixed(0)}° bottom ${Math.min(...o.map(r => r.elbowBot)).toFixed(0)}-${Math.max(...o.map(r => r.elbowBot)).toFixed(0)}° | pelvis turn range ${rng(r => r.pelvis)}° spine ${rng(r => r.spine)}°`);
}
await b.close();
if (out.some(row => Math.max(row.top, row.bot) > .01)) process.exitCode = 1;
