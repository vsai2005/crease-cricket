// Runs tools/bench/posebench.html with a fake camera file and prints the JSON summary.
// Usage: HEADED=1 node tools/posebench.mjs <video.y4m> "model=lite&delegate=gpu&input=320&secs=20&load=0"
import { chromium } from '@playwright/test';
const [video, query = ''] = process.argv.slice(2);
const b = await chromium.launch({ channel: 'chrome', headless: !process.env.HEADED, args: ['--enable-unsafe-swiftshader', '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', `--use-file-for-fake-video-capture=${video}`, ...(process.env.HEADED ? ['--window-position=-2400,0'] : [])] });
const p = await (await b.newContext({ permissions: ['camera'] })).newPage();
await p.goto(`${process.env.CRICKET_E2E_URL ?? 'http://127.0.0.1:45173'}/tools/bench/posebench.html?${query}`);
await p.waitForFunction(() => window.__bench, null, { timeout: 240000 });
console.log(JSON.stringify(await p.evaluate(() => window.__bench)));
await b.close();
