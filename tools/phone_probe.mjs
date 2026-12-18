import { chromium } from '@playwright/test';
// Throttled phone probe: node tools/phone_probe.mjs [url] [seconds]
// Reports load time, GPU renderer (to catch SwiftShader software rendering) and draws/s.
const url = process.argv[2] ?? 'http://127.0.0.1:4173/';
const seconds = Number(process.argv[3] ?? 12);
const gpu = process.env.PROBE_SWIFTSHADER === '1' ? ['--enable-unsafe-swiftshader'] : ['--use-angle=d3d11', '--ignore-gpu-blocklist'];
const browser = await chromium.launch({ channel: 'chrome', args: gpu });
try {
  const page = await browser.newPage({ viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true, deviceScaleFactor: 3 });
  // PROBE_AUTO_TIER=low|balanced seeds Auto's remembered result (the second-match case).
  // PROBE_AUTO_MATCHES sets the stored match count (4 makes the probed match a fifth-match re-measure).
  if (process.env.PROBE_AUTO_TIER) await page.addInitScript(([t, m]) => { if (!sessionStorage.getItem('probe-seeded')) { sessionStorage.setItem('probe-seeded', '1'); localStorage.setItem('cricket.graphics.auto.v3', JSON.stringify({ matches: m, tier: t })); } }, [process.env.PROBE_AUTO_TIER, Number(process.env.PROBE_AUTO_MATCHES ?? 1)]);
  // PROBE_LS='{"key":"value"}' seeds localStorage before the app starts (e.g. crease.ballVisibility=natural).
  if (process.env.PROBE_LS) await page.addInitScript(e => { for (const [k, v] of Object.entries(e)) localStorage.setItem(k, v); }, JSON.parse(process.env.PROBE_LS));
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: Number(process.env.PROBE_THROTTLE ?? 4) });
  const t0 = Date.now();
  await page.goto(url);
  const marks = page.evaluate(async () => {
    while (!window.__arena) await new Promise(r => setTimeout(r, 20));
    const a = window.__arena, out = { arena: Math.round(performance.now()) };
    await a.ready; out.ready = Math.round(performance.now());
    await a.extrasReady; out.extras = Math.round(performance.now());
    return out;
  });
  await page.getByRole('button', { name: 'Quick match' }).waitFor({ state: 'visible', timeout: 150000 });
  const lobbyMs = Date.now() - t0;
  await page.getByRole('button', { name: 'Quick match' }).tap();
  const start = page.getByRole('button', { name: 'Start the over' });
  await start.waitFor({ state: 'visible', timeout: 150000 });
  while (!(await start.isEnabled())) await page.waitForTimeout(100);
  const playableMs = Date.now() - t0;
  const renderer = await page.evaluate(() => {
    const gl = document.createElement('canvas').getContext('webgl2');
    const ext = gl?.getExtension('WEBGL_debug_renderer_info');
    return ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : 'unknown';
  });
  const assets = await page.evaluate(() => performance.getEntriesByType('resource').filter(e => e.name.includes('/assets/')).map(e => e.name.split('/assets/')[1].split('?')[0] + ' ' + Math.round(e.startTime) + '-' + Math.round(e.responseEnd) + 'ms ' + Math.round(e.transferSize/1024) + 'KB'));
  const t1 = Date.now();
  await start.tap();
  await page.locator('.score-hud').waitFor({ timeout: 150000 });
  const matchMs = Date.now() - t1;
  await page.waitForTimeout(1500);
  const sample = await page.evaluate(async (s) => {
    const a = window.__arena; const draw = a.draw; const frames = [];
    const start = performance.now();
    const raf = [];
    let last = 0, id;
    const tick = now => {
      if (last) raf.push(now - last);
      last = now;
      id = requestAnimationFrame(tick);
    };
    id = requestAnimationFrame(tick);
    a.draw = function (...args) { draw.apply(a, args); frames.push(performance.now() - start); };
    await new Promise(r => setTimeout(r, s * 1000));
    a.draw = draw;
    cancelAnimationFrame(id);
    const p95 = values => +values.sort((a,b) => a-b)[Math.floor(values.length * .95)]?.toFixed(1);
    const drawP95 = p95(frames.slice(1).map((ms,i) => ms - frames[i]));
    const windows = Array.from({ length: s }, (_, i) => frames.filter(ms => ms >= i * 1000 && ms < (i + 1) * 1000).length);
    return { autoStored: localStorage.getItem('cricket.graphics.auto.v3'), rafP95: p95(raf), drawP95, tier: a.quality, ratio: a.renderer.getPixelRatio(), programs: a.renderer.info.programs?.length, fps: +(frames.length * 1000 / (performance.now() - start)).toFixed(2), minWindow: Math.min(...windows), windows, calls: a.renderer.info.render.calls, tris: a.renderer.info.render.triangles, geometries: a.renderer.info.memory.geometries, textures: a.renderer.info.memory.textures };
  }, seconds);
  const heap = await cdp.send('Runtime.getHeapUsage');
  console.log(JSON.stringify({ url, renderer, marks: await marks, lobbyMs, playableMs, lobbyAssets: assets, matchMs, ...sample, heapMB: +(heap.usedSize / 1048576).toFixed(1) }, null, 1));
} finally { await browser.close(); }
