// Free-Style phases 1-2 end-to-end probe: camera play (fake camera clip) + a SIMULATED phone (this script) streaming
// orientation and gyro through the dev server's relay. Pairs, calibrates, then for each delivery swings the phone as
// the ball arrives. Reports link state, sample rate, the bat direction the engine received, swing outcomes, verdicts.
// A simulated phone is not a real phone: this proves the pipeline, not the feel. Usage:
//   node tools/phoneprobe.mjs <avatar.y4m> [deliveries=2]   (dev server on :45173)
import { chromium } from '@playwright/test';
import { eulerToQuat } from '../packages/phone-link/protocol.ts';
const [video, nArg] = process.argv.slice(2), N = +(nArg ?? 2);
const b = await chromium.launch({ channel: 'chrome', headless: !process.env.HEADED, args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', `--use-file-for-fake-video-capture=${video}`, '--enable-unsafe-swiftshader'] });
const p = await (await b.newContext({ viewport: { width: 1280, height: 720 }, permissions: ['camera'] })).newPage();
const errs = []; p.on('pageerror', e => errs.push(e.message));
await p.goto('http://127.0.0.1:45173/');
await p.waitForFunction(() => !document.querySelector('.primary')?.disabled, null, { timeout: 120000 });
await p.click('.primary'); await p.waitForTimeout(300);
await p.selectOption('select >> nth=2', 'camera'); await p.selectOption('select >> nth=5', 'match');
await p.click('.primary'); await p.waitForTimeout(500);
await p.click('text=Use phone as bat (beta)');
const room = await p.evaluate(() => /room (\d{4})/.exec(document.querySelector('.phone-pair')?.textContent ?? '')?.[1]);
// --- simulated phone ---
const phoneOffset = 54321; let beta = 0, rate = 0, seq = 0;
const ws = new WebSocket(`ws://127.0.0.1:45173/phone-link?room=${room}&role=phone`);
await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
ws.onmessage = e => { const m = JSON.parse(String(e.data)); if (m.t === 'ping') ws.send(JSON.stringify({ t: 'pong', a: m.a, b: performance.now() + phoneOffset })); };
const timer = setInterval(() => ws.send(JSON.stringify({ t: 's', seq: seq++, ts: performance.now() + phoneOffset, q: eulerToQuat(20, beta, 0), r: [rate, 0, 0] })), 16);
await new Promise(r => setTimeout(r, 800));
ws.send(JSON.stringify({ t: 'cal' })); // level, pointing at the screen
await p.waitForFunction(() => /calibrated/.test(document.querySelector('.phone-pair')?.textContent ?? ''), null, { timeout: 10000 });
const pairText = await p.evaluate(() => document.querySelector('.phone-pair')?.textContent);
beta = -70; // stance: bat hanging down
await p.click('text=Enable camera');
await p.waitForFunction(() => !!document.querySelector('.score-hud'), null, { timeout: 180000 });
const out = [];
for (let k = 0; k < N; k++) {
  await p.waitForFunction(() => { const s = window.__snap; return s?.phase === 'bowling' && s.releaseTime !== undefined && s.time > s.contactTime - 0.12; }, null, { timeout: 180000, polling: 'raf' });
  const dirBefore = await p.evaluate(() => { const b = window.__snap?.debug?.bat?.at(-1); if (!b) return null; const d = [b.tip.x - b.grip.x, b.tip.y - b.grip.y, b.tip.z - b.grip.z], n = Math.hypot(...d); return d.map(v => +(v / n).toFixed(2)); });
  for (const [r, bt] of [[450, -50], [900, -20], [1300, 0], [800, 15], [260, 25], [40, 25]]) { rate = r; beta = bt; await new Promise(res => setTimeout(res, 16)); }
  rate = 0;
  const verdict = await p.waitForFunction(() => window.__snap?.phase !== 'bowling' && (window.__snap?.verdict?.kind ?? null), null, { timeout: 120000, polling: 100 }).then(h => h.jsonValue()).catch(() => null);
  out.push({ dirBefore, verdict });
  beta = -70;
  await p.waitForFunction(() => window.__snap?.phase !== 'bowling', null, { timeout: 120000 });
}
const swings = await p.evaluate(() => (window.__swings ?? []).filter(s => s.src === 'phone'));
clearInterval(timer); ws.close();
console.log(JSON.stringify({ room, pairText, deliveries: out, phoneSwings: swings, errors: errs.length ? errs : 'none' }));
await b.close();
