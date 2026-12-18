// node profile.mjs <url> : 4x-throttled phone, start a match, CPU-profile 8 s of play, print top self-time functions.
import { chromium } from '@playwright/test';
const url = process.argv[2];
const browser = await chromium.launch({ channel: 'chrome', args: ['--use-angle=d3d11', '--ignore-gpu-blocklist'] });
try {
  const page = await browser.newPage({ viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true, deviceScaleFactor: 3 });
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
  await page.goto(url);
  await page.getByRole('button', { name: 'Quick match' }).tap({ timeout: 150000 });
  const start = page.getByRole('button', { name: 'Start the over' });
  await start.waitFor({ state: 'visible', timeout: 150000 });
  while (!(await start.isEnabled())) await page.waitForTimeout(100);
  await start.tap();
  await page.locator('.score-hud').waitFor({ timeout: 150000 });
  await page.waitForTimeout(1500);
  await cdp.send('Profiler.enable'); await cdp.send('Profiler.setSamplingInterval', { interval: 500 });
  await cdp.send('Profiler.start'); await page.waitForTimeout(8000);
  const { profile } = await cdp.send('Profiler.stop');
  const byId = new Map(profile.nodes.map(n => [n.id, n])); const self = new Map();
  const dts = profile.timeDeltas; let total = 0;
  profile.samples.forEach((id, i) => { const n = byId.get(id), f = n.callFrame; const k = `${f.functionName || '(anon)'} ${f.url.split('/').pop()}:${f.lineNumber}`; self.set(k, (self.get(k) || 0) + dts[i]); total += dts[i]; });
  const top = [...self].sort((a, b) => b[1] - a[1]).slice(0, 25);
  console.log('total ms', (total / 1000).toFixed(0));
  for (const [k, v] of top) console.log((v / 1000).toFixed(0).padStart(6), k);
} finally { await browser.close(); }
