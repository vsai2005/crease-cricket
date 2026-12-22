import { chromium } from '@playwright/test';
const b = await chromium.launch({ channel: 'chrome', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const p = await b.newPage({ viewport: { width: 900, height: 520 } });
const errors = []; p.on('pageerror', e => errors.push(String(e).slice(0, 200)));
await p.goto('http://127.0.0.1:45173/?seed=2026');
await p.waitForFunction(() => window.__arena?.batter, null, { timeout: 120000 });
await p.addStyleTag({ content: 'main>*:not(.world){display:none!important}.world-shade{display:none!important}' });
for (const [tag, pos, look] of [['pavilion', [0, 9, 30], [0, 24, 99]], ['stands', [20, 8, -10], [55, 12, -60]]]) {
  await p.evaluate(([pos, look]) => { window.__arena.debug = { pos, look }; }, [pos, look]);
  await p.waitForTimeout(2500);
  await p.screenshot({ path: `C:/Users/vsair/OneDrive/Desktop/game/test-results/shots/r4-${tag}.png` });
}
console.log(JSON.stringify({ errors }));
await b.close();
