// What the processor does while a phone-sized page plays: the costliest functions, and what the slowest frames were busy with.
// Usage: node tools/playprofile.mjs <url> [seconds=14] [gfx=performance]. Build with `vite build --minify false` for readable names.
import { graphicsChrome } from './graphicsChrome.mjs';
const [url, seconds = '14', gfx = 'performance'] = process.argv.slice(2);
const browser = await graphicsChrome();
try {
  const page = await browser.newPage({ viewport: { width: 844, height: 390 }, deviceScaleFactor: 3, hasTouch: true, isMobile: true });
  page.setDefaultTimeout(120000);
  await page.goto(`${url}/?probe=1&seed=2026&gfx=${gfx}`);
  await page.getByRole('button', { name: 'Quick match' }).click();
  const start = page.getByRole('button', { name: /Start the (over|match)/ });
  await start.waitFor();
  await page.evaluate(async () => { await window.__arena.ready; await window.__arena.extrasReady; });
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: Number(process.env.THROTTLE ?? 4) });
  await start.click();
  await page.locator('.score-hud').waitFor();
  await page.waitForTimeout(2500);
  await cdp.send('Profiler.enable');
  await cdp.send('Profiler.setSamplingInterval', { interval: 500 });
  await cdp.send('Profiler.start');
  await page.waitForTimeout(Number(seconds) * 1000);
  const { profile } = await cdp.send('Profiler.stop');
  const nodes = new Map(profile.nodes.map(n => [n.id, n])), parent = new Map();
  for (const n of profile.nodes) for (const c of n.children ?? []) parent.set(c, n.id);
  const label = n => n.callFrame.functionName || '(anonymous ' + n.callFrame.url.split('/').pop() + ':' + n.callFrame.lineNumber + ')';
  const self = new Map(), total = new Map(), tasks = [];
  let task = null, clock = 0, busy = 0;
  profile.samples.forEach((id, i) => {
    const ms = Math.max(0, profile.timeDeltas[i + 1] ?? 0) / 1000, n = nodes.get(id), name = label(n);
    clock += ms;
    if (name === '(idle)') { task = null; return; }
    busy += ms;
    if (!task) tasks.push(task = { at: clock, ms: 0, parts: new Map() });
    task.ms += ms;
    self.set(name, (self.get(name) ?? 0) + ms);
    const seen = new Set();
    for (let k = id; k !== undefined; k = parent.get(k)) { const l = label(nodes.get(k)); if (!seen.has(l)) { seen.add(l); total.set(l, (total.get(l) ?? 0) + ms); task.parts.set(l, (task.parts.get(l) ?? 0) + ms); } }
  });
  const top = (m, n) => [...m].sort((a, b) => b[1] - a[1]).slice(0, n).map(([k, v]) => `${v.toFixed(0).padStart(6)} ms  ${(100 * v / busy).toFixed(1).padStart(5)} %  ${k}`).join('\n');
  console.log(`busy ${busy.toFixed(0)} of ${clock.toFixed(0)} ms\n\nSELF\n${top(self, 32)}\n\nWITH EVERYTHING BELOW\n${top(total, 60)}`);
  console.log('\nLONGEST STRETCHES');
  for (const t of tasks.sort((a, b) => b.ms - a.ms).slice(0, 7)) console.log(`${t.ms.toFixed(0)} ms at ${(t.at / 1000).toFixed(1)} s: ` + [...t.parts].sort((a, b) => b[1] - a[1]).filter(([k]) => k !== '(root)').slice(0, 14).map(([k, v]) => `${k} ${v.toFixed(0)}`).join(', '));
} finally { await browser.close(); }
