// Load a URL in WebKit with an iPhone profile (or chromium with LIVE_ENGINE=chromium); report console errors, page
// errors, failed requests, whether the lobby appears, and a screenshot. Usage: node tools/livecheck.mjs <url> [out.png]
import { webkit, chromium, devices } from '@playwright/test';
const [url = 'https://crease-cricket-1.onrender.com/', out = 'test-results/livecheck.png'] = process.argv.slice(2);
const engine = process.env.LIVE_ENGINE === 'chromium' ? chromium : webkit;
const b = await engine.launch();
const ctx = await b.newContext({ ...devices['iPhone 13 landscape'] });
const p = await ctx.newPage();
const log = [];
p.on('console', m => { if (['error', 'warning'].includes(m.type())) log.push(`${m.type()}: ${m.text().slice(0, 300)}`); });
p.on('pageerror', e => log.push(`pageerror: ${String(e).slice(0, 400)}`));
p.on('requestfailed', r => log.push(`requestfailed: ${r.url().slice(0, 120)} ${r.failure()?.errorText}`));
await p.goto(url, { waitUntil: 'load', timeout: 120000 });
let lobby = false;
try { await p.getByRole('button', { name: 'Quick match' }).waitFor({ timeout: 90000 }); lobby = true; } catch { /* reported below */ }
await p.waitForTimeout(3000);
if (lobby && process.env.PLAY) {
  await p.getByRole('button', { name: 'Quick match' }).tap();
  const start = p.getByRole('button', { name: /Start the (over|match)/ });
  try { await start.waitFor({ timeout: 120000 }); while (!(await start.isEnabled())) await p.waitForTimeout(300); await start.tap(); await p.waitForTimeout(8000); log.push('played: match started'); }
  catch (e) { log.push('play failed: ' + String(e).slice(0, 200)); }
}
const state = await p.evaluate(() => ({ bodyText: document.body.innerText.slice(0, 200), canvases: document.querySelectorAll('canvas').length, arenaFps: document.querySelector('.tracking-chip span')?.textContent, webgl2: !!document.createElement('canvas').getContext('webgl2') }));
await p.screenshot({ path: out });
console.log(JSON.stringify({ engine: engine.name(), lobby, ...state, log: log.slice(0, 30) }, null, 1));
await b.close();
