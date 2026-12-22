// Draw work per frame (ms of CPU inside Stadium.draw) on the phone-landscape match view, as Auto graphics measures it
// (high-end step 1). Usage: node tools/drawwork.mjs <url with ?probe=1&gfx=...> <cpu throttle>
import { chromium } from '@playwright/test';
const [url, th] = process.argv.slice(2);
const b = await chromium.launch({ channel: 'chrome', args: ['--use-angle=d3d11', '--ignore-gpu-blocklist'] });
const p = await b.newPage({ viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true, deviceScaleFactor: 3 });
const cdp = await p.context().newCDPSession(p); await cdp.send('Emulation.setCPUThrottlingRate', { rate: +th });
await p.goto(url);
const qm = p.getByRole('button', { name: 'Quick match' }); await qm.waitFor({ timeout: 180000 }); while (!(await qm.isEnabled())) await p.waitForTimeout(200); await qm.tap();
const st = p.getByRole('button', { name: /Start the (over|match)/ }); await st.waitFor({ timeout: 180000 }); while (!(await st.isEnabled())) await p.waitForTimeout(200); await st.tap();
await p.waitForTimeout(4000);
console.log('th' + th, JSON.stringify(await p.evaluate(() => new Promise(done => { const A = window.__arena, d = A.draw, w = []; A.draw = (...x) => { const t = performance.now(); d.apply(A, x); w.push(performance.now() - t); };
  setTimeout(() => { A.draw = d; w.sort((a, b) => a - b); done({ n: w.length, p50: +w[w.length >> 1].toFixed(1), p95: +w[Math.floor(w.length * .95)].toFixed(1) }); }, 10000); }))));
await b.close();
