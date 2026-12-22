// Free-Style phases 1-2 end-to-end probe: camera play (fake camera clip) + a SIMULATED phone (this script) streaming
// orientation and gyro through the dev server's relay. Pairs, calibrates, then for each delivery swings the phone as
// the ball arrives. Reports link state, sample rate, the bat direction the engine received, swing outcomes, verdicts.
// A simulated phone is not a real phone: this proves the pipeline, not the feel. Usage:
//   node tools/phoneprobe.mjs <avatar.y4m> [deliveries=2]   (dev server on :45173)
import { chromium } from '@playwright/test';
import { eulerToQuat } from '../packages/phone-link/protocol.ts';
const [video, nArg, query = ''] = process.argv.slice(2), N = +(nArg ?? 2);
const b = await chromium.launch({ channel: 'chrome', headless: !process.env.HEADED, args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', `--use-file-for-fake-video-capture=${video}`, '--enable-unsafe-swiftshader'] });
const p = await (await b.newContext({ viewport: { width: 1280, height: 720 }, permissions: ['camera'] })).newPage();
const errs = []; p.on('pageerror', e => errs.push(e.message));
await p.goto(`http://127.0.0.1:45173/?seed=2026&${query}`);
await p.waitForFunction(() => !document.querySelector('.primary')?.disabled, null, { timeout: 120000 });
await p.click('.primary'); await p.waitForTimeout(300);
await p.selectOption('select >> nth=2', 'camera'); await p.selectOption('select >> nth=5', 'match');
await p.click('.primary'); await p.waitForTimeout(500);
await p.click('text=Use phone as bat (beta)');
const room = await p.evaluate(() => /room (\d{4})/.exec(document.querySelector('.phone-pair')?.textContent ?? '')?.[1]);
// --- simulated phone ---
const phoneOffset = 54321; let beta = 0, rate = 0, seq = 0, swingAt = -1;
// A continuous swing (a real phone never jumps): over 220 ms the bat sweeps from -70 to +25 deg, gyro peaking ~1300 deg/s.
const pose = (now) => { if (swingAt < 0) return [beta, rate]; const k = (now - swingAt) / 220; if (k >= 1) { swingAt = -1; beta = 25; return [25, 0]; }
  const sm = k * k * (3 - 2 * k); return [-70 + 95 * sm, 1300 * Math.exp(-(((k - 0.5) / 0.22) ** 2))]; };
const ws = new WebSocket(`ws://127.0.0.1:45173/phone-link?room=${room}&role=phone`);
await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
ws.onmessage = e => { const m = JSON.parse(String(e.data)); if (m.t === 'ping') ws.send(JSON.stringify({ t: 'pong', a: m.a, b: performance.now() + phoneOffset })); };
const timer = setInterval(() => { const now = performance.now(), [bt, rt] = pose(now); ws.send(JSON.stringify({ t: 's', seq: seq++, ts: now + phoneOffset, q: eulerToQuat(20, bt, 0), r: [rt, 0, 0] })); }, 16);
await new Promise(r => setTimeout(r, 800));
ws.send(JSON.stringify({ t: 'cal' })); // level, pointing at the screen
await p.waitForFunction(() => /calibrated/.test(document.querySelector('.phone-pair')?.textContent ?? ''), null, { timeout: 10000 });
const pairText = await p.evaluate(() => document.querySelector('.phone-pair')?.textContent);
beta = -70; // stance: bat hanging down
await p.click('text=Enable camera');
await p.waitForFunction(() => !!document.querySelector('.score-hud'), null, { timeout: 180000 });
const out = [];
await p.evaluate(() => { window.__rejLog = []; let last = null; setInterval(() => { const s = window.__snap; const r = s?.debug?.rejects; if (!r) return; const key = `${r.implausible}|${r['out-of-order']}`; if (key !== last) { window.__rejLog.push({ phase: s.phase, stage: s.stage, t: +s.time.toFixed(2), contact: +s.contactTime.toFixed(2), imp: r.implausible, ooo: r['out-of-order'] }); last = key; } }, 50); });
for (let k = 0; k < N; k++) {
  await p.waitForFunction(() => { const s = window.__snap; return s?.phase === 'bowling' && s.releaseTime !== undefined && s.time > s.contactTime - 0.12; }, null, { timeout: 180000, polling: 'raf' });
  const dirBefore = await p.evaluate(() => { const b = window.__snap?.debug?.bat?.at(-1); if (!b) return null; const d = [b.tip.x - b.grip.x, b.tip.y - b.grip.y, b.tip.z - b.grip.z], n = Math.hypot(...d); return d.map(v => +(v / n).toFixed(2)); });
  await p.evaluate(() => { window.__minDist = null; const until = performance.now() + 1500; const tick = () => { const a = window.__arena, s = window.__snap;
    const lb = a?.liveBat; if (lb && s?.ball) { const k = 0.66 / 0.86, sw = { x: lb.grip.x + (lb.tip.x - lb.grip.x) * k, y: lb.grip.y + (lb.tip.y - lb.grip.y) * k, z: lb.grip.z + (lb.tip.z - lb.grip.z) * k };
      const d = Math.hypot(sw.x - s.ball.x, sw.y - s.ball.y, sw.z - s.ball.z); if (window.__minDist === null || d < window.__minDist) window.__minDist = +d.toFixed(3); }
    if (performance.now() < until) requestAnimationFrame(tick); }; requestAnimationFrame(tick); });
  swingAt = performance.now(); await new Promise(res => setTimeout(res, 260));
  const verdict = await p.waitForFunction(() => window.__snap?.phase !== 'bowling' && (window.__snap?.verdict?.kind ?? null), null, { timeout: 120000, polling: 100 }).then(h => h.jsonValue()).catch(() => null);
  const minDist = await p.evaluate(() => window.__minDist ?? null);
  const rejects = await p.evaluate(() => window.__snap?.debug?.rejects ?? null);
  const untrusted = await p.evaluate(() => { const b = window.__snap?.debug?.bat ?? []; return `${b.filter(x => !x.trusted).length}/${b.length}`; });
  out.push({ dirBefore, verdict, minBatToBallM: minDist, untrusted });
  beta = -70;
  await p.waitForFunction(() => window.__snap?.phase !== 'bowling', null, { timeout: 120000 });
}
const rejLog = await p.evaluate(() => window.__rejLog);
console.log(JSON.stringify(rejLog.filter((e, i, a) => i === 0 || e.imp !== a[i - 1].imp).slice(0, 40)));
const swings = await p.evaluate(() => (window.__swings ?? []).filter(s => s.src === 'phone'));
clearInterval(timer); ws.close();
console.log(JSON.stringify({ room, pairText, deliveries: out, phoneSwings: swings, errors: errs.length ? errs : 'none' }));
await b.close();
