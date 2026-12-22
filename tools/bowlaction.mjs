// Side-on strips plus exact-frame geometry gates. Dev server on :45173.
// Usage: node tools/bowlaction.mjs [tag] [proc]
import { chromium } from '@playwright/test';
import { checkBowling } from './bowling-checks.mjs';
import { readFileSync } from 'node:fs';

const frames = JSON.parse(readFileSync(new URL('./cricket/bowling_timing.json', import.meta.url), 'utf8'));

const tag = process.argv[2] ?? 'bowl';
const procedural = process.argv.includes('proc');
const browser = await chromium.launch({ channel: 'chrome', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
try {
  const page = await browser.newPage({ viewport: { width: 420, height: 420 } });
  await page.goto(`http://127.0.0.1:45173/?seed=2026${procedural ? '&bowlclip=0' : ''}`);
  await page.waitForFunction(() => window.__arena?.bowler, null, { timeout: 120000 });
  const checks = await checkBowling(page, procedural);
  console.log(JSON.stringify(checks, null, 2));
  if (checks.failures.length) process.exitCode = 1;
  await page.addStyleTag({ content: 'main>*:not(.world){display:none!important}.world-shade{display:none!important}' });
  for (const [style, bfc, ffc] of [['pace', frames.fastBfc, frames.fastFfc], ['finger-spin', frames.spinBfc, frames.spinFfc]]) {
    for (const frame of [0, bfc, ffc, frames.release, 30, 42]) {
      await page.evaluate(({ frame, style, fps }) => {
        const arena = window.__arena;
        const bw = arena.bowler.root.position;
        arena.debug = { pos: [bw.x - 6, 1.3, bw.z + 0.4], look: [bw.x, 1.05, bw.z + 0.4], bowlT: frame / fps, bowlStyle: style };
      }, { frame, style, fps: frames.fps });
      await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
      await page.screenshot({ path: `test-results/shots/${tag}-${style}-${frame}.png` });
    }
  }
} finally {
  await browser.close();
}
