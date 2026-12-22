// Usage: node tools/ballshot.mjs [tag] [gfx] [day|night] [agx|neutral] [natural|enhanced|high]
// Run one browser check at a time against the dev server on :45173.
import { mkdir, writeFile } from 'node:fs/promises';
import { chromium } from '@playwright/test';
import { AgXToneMapping, NeutralToneMapping } from 'three';

const [tag = 'x', gfx = 'balanced', tod = 'day', tone = 'agx', mode = 'natural'] = process.argv.slice(2);
const query = new URLSearchParams({ gfx, tod });
const output = 'test-results/shots';
await mkdir(output, { recursive: true });
const browser = await chromium.launch({ channel: 'chrome', args: ['--enable-unsafe-swiftshader'] });
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  await page.goto(`http://127.0.0.1:45173/?seed=2026&${query}`);
  await page.waitForFunction(() => !document.querySelector('.primary')?.disabled && window.__arena?.batter, null, { timeout: 90000 });
  await page.click('.primary');
  await page.waitForTimeout(300);
  await page.click('.primary');
  await page.evaluate(async ({ toneMapping, visibility }) => {
    await window.__arena.ready;
    window.__arena.renderer.toneMapping = toneMapping;
    window.__arena.setBallVisibility(visibility);
  }, { toneMapping: tone === 'neutral' ? NeutralToneMapping : AgXToneMapping, visibility: mode });

  const frames = [];
  for (const [index, range] of [[2, 6], [7.5, 8.5]].entries()) {
    const { png, ...sample } = await page.evaluate(([near, far]) => new Promise((resolve, reject) => {
      const arena = window.__arena;
      const draw = arena.draw;
      const timeout = setTimeout(() => { arena.draw = draw; reject(new Error('No readable delivery frame')); }, 90000);
      arena.draw = function (...args) {
        draw.apply(this, args);
        const position = this.ball.position;
        if (args[0].stage !== 'delivery' || !this.ball.visible || position.z <= near || position.z >= far) return;
        const screen = this.ballScreen();
        if (!screen) return;
        arena.draw = draw;
        clearTimeout(timeout);

        // Read the rendered frame before the WebGL drawing buffer is cleared on presentation.
        const source = this.renderer.domElement;
        const canvas = document.createElement('canvas');
        canvas.width = source.width;
        canvas.height = source.height;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(source, 0, 0);
        const scale = canvas.width / source.clientWidth;
        const x = screen.x * scale, y = screen.y * canvas.height / source.clientHeight;
        const radius = screen.r * scale;
        const ringStart = Math.max(radius + 4 * scale, 13 * scale);
        const extent = Math.ceil(ringStart + 5 * scale);
        const size = 2 * extent + 1;
        const left = Math.floor(x) - extent, top = Math.floor(y) - extent;
        const pixels = ctx.getImageData(left, top, size, size).data;
        const center = { luminance: 0, redExcess: 0, samples: 0 };
        const surround = { luminance: 0, redExcess: 0, samples: 0 };
        const linear = channel => channel <= .04045 ? channel / 12.92 : ((channel + .055) / 1.055) ** 2.4;
        for (let row = 0; row < size; row++) {
          for (let column = 0; column < size; column++) {
            const distance = Math.hypot(left + column + .5 - x, top + row + .5 - y);
            const region = distance <= Math.max(.75, radius * .55) ? center : distance >= ringStart ? surround : null;
            if (!region || distance > extent) continue;
            const i = (row * size + column) * 4;
            const [r, g, b] = [pixels[i], pixels[i + 1], pixels[i + 2]].map(value => linear(value / 255));
            region.luminance += .2126 * r + .7152 * g + .0722 * b;
            region.redExcess += r - Math.max(g, b);
            region.samples++;
          }
        }
        for (const region of [center, surround]) {
          region.luminance /= region.samples;
          region.redExcess /= region.samples;
        }
        const luminances = [center.luminance, surround.luminance];
        resolve({ x, y, radius, z: position.z, center, surround,
          contrastRatio: (Math.max(...luminances) + .05) / (Math.min(...luminances) + .05),
          png: canvas.toDataURL('image/png').split(',')[1] });
      };
    }), range);
    const path = `${output}/ball-${tag}-${index}.png`;
    await writeFile(path, Buffer.from(png, 'base64'));
    frames.push({ path, ...sample });
    if (index === 0) await page.waitForFunction(() => document.getElementById('game-state')?.dataset.phase === 'ready', null, { timeout: 90000 });
  }
  console.log(JSON.stringify({ gfx, tod, tone, mode, frames }, null, 2));
} finally {
  await browser.close();
}
