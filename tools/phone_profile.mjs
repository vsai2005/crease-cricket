import { chromium } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';

// Run against an existing development server. Loading is outside the sample.
const out = process.env.HQ_BENCH_DIR ?? 'test-results/hq/pass8/repeat';
mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ channel: 'chrome', args: ['--enable-unsafe-swiftshader'] });
try {
  const page = await browser.newPage({
    viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 3,
  });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  const cdp = await page.context().newCDPSession(page);
  await page.goto(new URL('/?seed=2026', process.env.CRICKET_E2E_URL ?? 'http://127.0.0.1:45173/').href);
  for (const name of ['Quick match', /Start the (over|match)/]) {
    await page.getByRole('button', { name }).tap({ timeout: 90000 });
  }
  await page.locator('.score-hud').waitFor();
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
  await page.waitForTimeout(1300);
  await cdp.send('Profiler.enable');
  await cdp.send('Profiler.start');
  const { frames, elapsed } = await page.evaluate(async () => {
    const arena = window.__arena;
    const draw = arena.draw;
    const frames = [];
    const start = performance.now();
    arena.draw = function (...args) {
      const t = performance.now();
      draw.apply(this, args);
      const { calls, triangles } = this.renderer.info.render;
      frames.push({ ms: t-start, drawMs: performance.now()-t, calls, triangles,
        stage: args[0].stage, scale: this.renderScale });
    };
    try {
      await new Promise(resolve => setTimeout(resolve, 20000));
      return { frames, elapsed: performance.now()-start };
    } finally { arena.draw = draw; }
  });
  const { profile } = await cdp.send('Profiler.stop');
  writeFileSync(out+'/match.cpuprofile', JSON.stringify(profile));
  if (!frames.length || errors.length) throw Error(errors.join('\n') || 'No match draws');
  const nodes = new Map(profile.nodes.map(n => [n.id, n.callFrame]));
  const costs = new Map();
  // Delta zero includes the time between starting the profiler and its first sample.
  for (let i=1; i<profile.samples.length; i++) {
    const f = nodes.get(profile.samples[i]);
    const key = f.functionName+' '+f.url.split('/').pop().split('?')[0]+':'+(f.lineNumber+1);
    costs.set(key, (costs.get(key)??0) + profile.timeDeltas[i]/1000/frames.length);
  }
  const summary = {
    fps: frames.length*1000/elapsed, elapsed, draws: frames.length,
    windows: Array.from({ length: 5 }, (_, i) => frames.filter(f => Math.floor(f.ms/4000)===i).length/4),
    maxCalls: Math.max(...frames.map(f => f.calls)), maxTriangles: Math.max(...frames.map(f => f.triangles)),
    selfMsPerDraw: Object.fromEntries([...costs].sort((a,b) => b[1]-a[1]).slice(0,20)),
  };
  writeFileSync(out+'/match.json', JSON.stringify({ ...summary, frames }, null, 2));
  console.log(summary);
} finally { await browser.close(); }
