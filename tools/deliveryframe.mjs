// Full phone-landscape frames of one delivery (dev server :45173): screenshots when the ball passes the given z values.
// Usage: node tools/deliveryframe.mjs <tag> [gfx] [z list, e.g. -4,2,6] [out dir]
import { chromium } from '@playwright/test';
import { mkdirSync } from 'node:fs';
const [tag = 'x', gfx = '', zs = '-4,3,7', out = 'test-results/delivery'] = process.argv.slice(2);
mkdirSync(out, { recursive: true });
const b = await chromium.launch({ channel: 'chrome', args: ['--use-angle=d3d11', '--ignore-gpu-blocklist'] });
const p = await b.newPage({ viewport: { width: 844, height: 390 }, deviceScaleFactor: 3, hasTouch: true, isMobile: true });
await p.addInitScript(() => localStorage.removeItem('crease.ballVisibility'));
await p.goto(`${process.env.DF_ORIGIN ?? 'http://127.0.0.1:45173'}/${gfx ? `?gfx=${gfx}` : ''}`);
await p.getByRole('button', { name: 'Quick match' }).tap();
const start = p.getByRole('button', { name: 'Start the over' }); await start.waitFor({ timeout: 180000 });
while (!(await start.isEnabled())) await p.waitForTimeout(200);
await start.tap(); await p.locator('.score-hud').waitFor({ timeout: 180000 });
for (const z of zs.split(',').map(Number)) {
  await p.waitForFunction(z => window.__arena?.ball?.visible && window.__arena.ball.position.z > z, z, { timeout: 60000, polling: 5 });
  await p.evaluate(() => { window.__freeze = true; }); await p.waitForTimeout(150);
  await p.screenshot({ path: `${out}/delivery-${tag}-z${z}.png` });
  if (process.env.DEBUG_TRAIL) console.log(z, JSON.stringify(await p.evaluate(() => { const a = window.__arena, s = a.ballStreak; return { vis: s.mesh.visible, count: s.count, v: +s.velocity.length().toFixed(1), op: s.mesh.material.uniforms.opacity.value, puff: a.bounceMark.puff.visible, scuff: a.bounceMark.scuff.visible, scuffOp: +a.bounceMark.scuff.material.opacity.toFixed(2), y: +a.ball.position.y.toFixed(2) }; })));
  await p.evaluate(() => { window.__freeze = false; });
}
console.log('ok');
await b.close();
