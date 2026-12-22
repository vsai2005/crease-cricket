// The drawn batter's feet against the turf (y = 0): ankle (foot_*) and toe (ball_*) bone heights and the pelvis height,
// sampled every frame. Camera play (free bat) with a fake camera, or keyboard play with "keyboard".
// Dev server on :45173. Usage: node tools/batterfeet.mjs <video.y4m|keyboard> [seconds=10] [query]
import { chromium } from '@playwright/test';
const [video, secsArg, query = ''] = process.argv.slice(2), secs = +(secsArg ?? 10), keyboard = video === 'keyboard';
const args = ['--enable-unsafe-swiftshader', ...(keyboard ? [] : ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', `--use-file-for-fake-video-capture=${video}`])];
const b = await chromium.launch({ channel: 'chrome', args });
const p = await (await b.newContext({ viewport: { width: 1000, height: 700 }, permissions: keyboard ? [] : ['camera'] })).newPage();
await p.goto(`http://127.0.0.1:45173/?seed=2026&${query}`);
await p.waitForFunction(() => !document.querySelector('.primary')?.disabled, null, { timeout: 120000 });
await p.click('.primary'); await p.waitForTimeout(300);
if (!keyboard) { await p.selectOption('select >> nth=2', 'camera'); await p.selectOption('select >> nth=5', 'free'); }
await p.click('.primary');
if (!keyboard) { await p.waitForTimeout(500); await p.click('text=Enable camera'); }
await p.waitForFunction(() => !!document.querySelector('.score-hud'), null, { timeout: 180000 });
await p.waitForTimeout(4000);
await p.evaluate(() => { const a = window.__arena, V = a.ball.position.constructor, rows = window.__feet = [];
  const tick = () => { const w = n => a.batter.rig.b(n).getWorldPosition(new V()).y;
    rows.push([w('foot_l'), w('foot_r'), w('ball_l'), w('ball_r'), w('pelvis'), a.batter.root.position.y]); if (rows.length < 50000) requestAnimationFrame(tick); };
  requestAnimationFrame(tick); });
await p.waitForTimeout(secs * 1000);
const r = await p.evaluate(() => { const rows = window.__feet.splice(0), med = a => { const s = [...a].sort((x, y) => x - y); return +s[s.length >> 1].toFixed(3); };
  const col = i => rows.map(x => x[i]); const lowest = rows.map(x => Math.min(x[0], x[1], x[2], x[3]));
  return { frames: rows.length, ankleL: med(col(0)), ankleR: med(col(1)), toeL: med(col(2)), toeR: med(col(3)), pelvis: med(col(4)), root: med(col(5)), lowestJointMedian: med(lowest), lowestJointMin: +Math.min(...lowest).toFixed(3) }; });
console.log(JSON.stringify({ mode: keyboard ? 'keyboard' : 'camera ' + (query || 'default'), ...r }));
await b.close();
