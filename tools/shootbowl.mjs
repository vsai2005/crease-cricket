// Stage 5.1 bowling check (no camera): screenshots of the bowler at the mark, mid run-up, in the delivery stride and
// after release, plus a measured phase timeline (wall clock) for consecutive deliveries with automatic bowling.
// Needs `npx vite --host 127.0.0.1 --port 45173` (dev: window.__arena). Usage: node tools/shootbowl.mjs [balls] [query]
import { chromium } from '@playwright/test';
const balls = +(process.argv[2] ?? 3), q = process.argv[3] ?? '';
const b = await chromium.launch({ channel: 'chrome', args: ['--enable-unsafe-swiftshader'] });
const p = await b.newPage({ viewport: { width: 1280, height: 760 } });
const errs = []; p.on('pageerror', e => errs.push(e.message));
await p.goto('http://127.0.0.1:45173/' + q);
await p.waitForFunction(() => !document.querySelector('.primary')?.disabled, null, { timeout: 90000 });
await p.click('.primary'); await p.waitForTimeout(300);
if (process.env.DIFF) await p.selectOption('select >> nth=0', process.env.DIFF); // e.g. DIFF=club for wickets -> replays
await p.click('.primary');
const t0 = Date.now(), log = [];
// SWING=1: keyboard lofted drives timed at the contact point (as tests/e2e), so boundaries / wickets trigger replays.
if (process.env.SWING) { await p.keyboard.press('Digit6'); await p.evaluate(() => setInterval(() => { const n = document.getElementById('game-state'); if (n?.dataset.phase === 'bowling' && Number(n.dataset.time) >= Number(n.dataset.contact) - 0.04) document.dispatchEvent(new KeyboardEvent('keydown', { code: 'Space', bubbles: true })); }, 15)); }
const st = () => p.evaluate(() => { const n = document.getElementById('game-state'), bw = window.__arena?.bowler?.root.position; return { phase: n.dataset.phase, time: +n.dataset.time, bz: bw ? +bw.z.toFixed(2) : null, replay: !!document.querySelector('.replay-tag') || !!window.__arena?.replaying }; });
let last = '', shots = 0, ball = 0, lastZ = null, maxJump = 0, lastReplay = false, liveMax = 0;
while (ball < balls && Date.now() - t0 < 120000) {
  const s = await st();
  if (lastZ !== null) {
    const j = Math.abs(s.bz - lastZ); maxJump = Math.max(maxJump, j);
    // Replays are deliberate cuts back to the run-up: only jumps with no replay on either side count as live jumps.
    if (!s.replay && !lastReplay) liveMax = Math.max(liveMax, j);
    if (j > 0.4) log.push(`JUMP ${j.toFixed(2)} m during ${s.phase}${s.replay || lastReplay ? ' [replay]' : ''} t=${s.time.toFixed(2)} z ${lastZ} -> ${s.bz}`);
  }
  lastZ = s.bz; lastReplay = s.replay;
  if (s.phase !== last) {
    log.push(`${((Date.now() - t0) / 1000).toFixed(2)}s ${s.phase} bowlerZ ${s.bz}${await p.evaluate(() => document.querySelector('.replay-tag') ? ' (replay showing)' : '')}`);
    // PAUSE=1: pause for 1.5 s in the middle of the walk-back (Escape twice), to check the walk does not restart.
    if (process.env.PAUSE && last === 'result' && s.phase === 'ready') { await p.waitForTimeout(900); await p.keyboard.press('Escape'); await p.waitForTimeout(1500); await p.keyboard.press('Escape'); log.push('paused 1.5 s mid-walk'); }
    if (last === 'result' && s.phase === 'ready') ball++; last = s.phase;
  }
  if (s.phase === 'bowling' && ball === 0) {
    for (const [name, at] of [['runup-early', 0.6], ['runup-late', 2.3], ['action', 3.2], ['release', 3.6]]) {
      if (process.env.SHOTS && shots < 4 && s.time >= at && !log.includes('shot ' + name)) { log.push('shot ' + name); shots++; await p.screenshot({ path: `test-results/shots/bowl-${name}.png` }); }
    }
  }
  await p.waitForTimeout(25);
}
console.log(log.filter(l => !l.startsWith('shot')).join('\n'));
console.log('max bowler z change between samples (m):', maxJump.toFixed(2), '| outside replays:', liveMax.toFixed(2), '| page errors:', errs.length ? errs : 'none');
await b.close();
