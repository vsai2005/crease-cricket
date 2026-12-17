// Draw calls and triangles in the phone-landscape match view (dev server :45173), per graphics tier.
// Usage: node tools/phonecalls.mjs [gfx list, default performance,balanced]
import { chromium } from '@playwright/test';
const tiers = (process.argv[2] ?? 'performance,balanced').split(',');
const b = await chromium.launch({ channel: 'chrome', args: ['--use-angle=d3d11', '--ignore-gpu-blocklist'] });
for (const gfx of tiers) {
  const p = await b.newPage({ viewport: { width: 844, height: 390 }, deviceScaleFactor: 3, hasTouch: true, isMobile: true });
  await p.goto(`http://127.0.0.1:45173/?gfx=${gfx}`);
  await p.getByRole('button', { name: 'Quick match' }).tap();
  const start = p.getByRole('button', { name: 'Start the over' }); await start.waitFor({ timeout: 180000 });
  while (!(await start.isEnabled())) await p.waitForTimeout(200);
  await start.tap(); await p.locator('.score-hud').waitFor({ timeout: 180000 });
  await p.waitForFunction(() => window.__arena?.ball?.visible && window.__arena.ball.position.z > 2, null, { timeout: 60000, polling: 10 });
  console.log(gfx, JSON.stringify(await p.evaluate(() => { const i = window.__arena.renderer.info; return { calls: i.render.calls, triangles: i.render.triangles, textures: i.memory.textures, quality: window.__arena.quality }; })));
  await p.close();
}
await b.close();
