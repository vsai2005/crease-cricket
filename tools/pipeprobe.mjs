// Stage 6 in-game pipeline probe: camera play (free-bat practice) with a fake camera file, reading the controller's
// pipeline counters (window.__motion.stats, dev server). Usage:
//   [HEADED=1] node tools/pipeprobe.mjs <video.y4m> [secs] ["pipeline=legacy&body=balanced&model=lite&input=320"]
import { chromium } from '@playwright/test';
const [video, secsArg, query = ''] = process.argv.slice(2), secs = +(secsArg ?? 20);
const b = await chromium.launch({ channel: 'chrome', headless: !process.env.HEADED, args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', `--use-file-for-fake-video-capture=${video}`, ...(process.env.HEADED ? ['--window-position=-2400,0'] : [])] });
const p = await (await b.newContext({ viewport: { width: 1280, height: 720 }, permissions: ['camera'] })).newPage();
const errs = []; p.on('pageerror', e => errs.push(e.message));
await p.goto(`http://127.0.0.1:45173/?seed=2026&${query}`);
await p.waitForFunction(() => !document.querySelector('.primary')?.disabled, null, { timeout: 120000 });
await p.click('.primary'); await p.waitForTimeout(300);
await p.selectOption('select >> nth=2', 'camera'); await p.selectOption('select >> nth=5', process.env.SESSION ?? 'free');
await p.click('.primary'); await p.waitForTimeout(500); await p.click('text=Enable camera');
await p.waitForFunction(() => !!document.querySelector('.score-hud'), null, { timeout: 180000 });
await p.waitForTimeout(3000); // warm-up
const s0 = await p.evaluate(() => { const s = window.__motion.stats; return { framesSeen: s.framesSeen, processed: s.processed, results: s.results, droppedBefore: s.droppedBefore, droppedAfter: s.droppedAfter, t: performance.now(), n: s.gaps.length }; });
await p.waitForTimeout(secs * 1000);
const out = await p.evaluate((s0) => {
  const s = window.__motion.stats, dt = (performance.now() - s0.t) / 1000;
  const tail = (a) => a.slice(-Math.max(1, Math.min(a.length, 600)));
  const pct = (v, q) => { const x = [...v].sort((a, b) => a - b); return x.length ? +x[Math.min(x.length - 1, Math.floor(x.length * q))].toFixed(1) : null; };
  const gaps = tail(s.gaps);
  return {
    legacy: s.legacy, seconds: +dt.toFixed(1),
    cameraFps: +((s.framesSeen - s0.framesSeen) / dt).toFixed(1), processedPerSec: +((s.processed - s0.processed) / dt).toFixed(1),
    posesPerSec: +((s.results - s0.results) / dt).toFixed(1), droppedBefore: s.droppedBefore - s0.droppedBefore, droppedAfter: s.droppedAfter - s0.droppedAfter,
    inferMs: { p50: pct(tail(s.infer), .5), p95: pct(tail(s.infer), .95), p99: pct(tail(s.infer), .99) },
    prepareMs: { p50: pct(tail(s.prepare), .5), p95: pct(tail(s.prepare), .95) }, roundtripMs: { p50: pct(tail(s.roundtrip), .5), p95: pct(tail(s.roundtrip), .95) },
    ageMs: { p50: pct(tail(s.ages), .5), p95: pct(tail(s.ages), .95), max: pct(tail(s.ages), 1) },
    gapMs: { p50: pct(gaps, .5), p95: pct(gaps, .95), max: pct(gaps, 1), over300: +(gaps.filter(g => g > 300).length / Math.max(1, gaps.length)).toFixed(3) },
    skewMediaMs: { p50: pct(tail(s.skewMedia ?? []), .5), p95: pct(tail(s.skewMedia ?? []), .95), max: pct(tail(s.skewMedia ?? []), 1) },
    skewCallbackMs: { p50: pct(tail(s.skewCallback ?? []), .5), p95: pct(tail(s.skewCallback ?? []), .95), max: pct(tail(s.skewCallback ?? []), 1) },
    renderFps: window.__arena?.fps ?? null, tier: window.__adaptive?.tier?.name ?? null,
    heapMB: performance.memory ? Math.round(performance.memory.usedJSHeapSize / 1048576) : null,
  };
}, s0);
console.log(JSON.stringify({ query, headed: !!process.env.HEADED, ...out, pageErrors: errs.length }));
await b.close();
