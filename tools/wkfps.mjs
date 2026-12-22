// WebKit iPhone-profile fps after N s of play (software GL on Windows: compare builds, not absolute fps). Usage: node tools/wkfps.mjs <url> [seconds=12]
import { webkit, devices } from '@playwright/test';
const [url, secs = '12'] = process.argv.slice(2);
const b = await webkit.launch();
const p = await (await b.newContext({ ...devices['iPhone 13 landscape'] })).newPage();
await p.goto(url);
await p.getByRole('button', { name: 'Quick match' }).waitFor({ timeout: 180000 }); await p.getByRole('button', { name: 'Quick match' }).tap();
const st = p.getByRole('button', { name: /Start the (over|match)/ }); await st.waitFor({ timeout: 180000 }); while (!(await st.isEnabled())) await p.waitForTimeout(300); await st.tap();
await p.waitForTimeout(3000);
const r = await p.evaluate(s => new Promise(done => { let n = 0; const A = window.__arena, t0 = performance.now(), f = () => { n++; if (performance.now() - t0 < s * 1000) requestAnimationFrame(f); else done({ raf: +(n / s).toFixed(1), arenaFps: A.fps, ratio: A.renderer.getPixelRatio(), q: A.quality, calls: A.renderer.info.render.calls }); }; requestAnimationFrame(f); }), +secs);
console.log(JSON.stringify(r)); await b.close();
