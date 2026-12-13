// Usage: node tools/imagestats.mjs [--regions regions.json] image.png [image.jpg ...]
// Regions are optional pixel rectangles [x, y, width, height], keyed by image basename.
import { readFile } from 'node:fs/promises';
import { basename, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { chromium } from '@playwright/test';

const args = process.argv.slice(2);
const regionsPath = args[0] === '--regions' ? args.splice(0, 2)[1] : undefined;
if (!args.length) {
  console.error('Usage: node tools/imagestats.mjs [--regions regions.json] image...');
  process.exit(1);
}
const regions = regionsPath ? JSON.parse(await readFile(regionsPath, 'utf8')) : {};
const browser = await chromium.launch({ channel: 'chrome' });
try {
  const page = await browser.newPage();
  const results = [];
  for (const path of args) {
    await page.goto(pathToFileURL(resolve(path)).href);
    const stats = await page.evaluate(async (regions) => {
      const image = document.querySelector('img');
      if (!image) throw new Error('Expected an image document');
      await image.decode();
      const width = image.naturalWidth;
      const height = image.naturalHeight;
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d', { colorSpace: 'srgb', willReadFrequently: true });
      ctx.drawImage(image, 0, 0);

      const round = value => Number(value.toFixed(2));
      const percentile = (sorted, fraction) => round(sorted[Math.ceil(fraction * sorted.length) - 1]);

      function measure([x, y, w, h]) {
        if (![x, y, w, h].every(Number.isInteger) || x < 0 || y < 0 ||
            w <= 0 || h <= 0 || x + w > width || y + h > height) {
          throw new Error('Region must be an integer rectangle inside the image');
        }
        const { data } = ctx.getImageData(x, y, w, h);
        const pixels = w * h;
        const luma = new Float32Array(pixels);
        const saturation = new Float32Array(pixels);
        const value = new Float32Array(pixels);
        let sum = 0, sumSquares = 0, clipped = 0, crushed = 0;

        for (let pixel = 0; pixel < pixels; pixel++) {
          const i = pixel * 4;
          const r = data[i], g = data[i + 1], b = data[i + 2];
          const y = (2126 * r + 7152 * g + 722 * b) / 10000;
          const max = Math.max(r, g, b);
          const min = Math.min(r, g, b);
          luma[pixel] = y;
          saturation[pixel] = max ? 100 * (max - min) / max : 0;
          value[pixel] = 100 * max / 255;
          sum += y;
          sumSquares += y * y;
          if (y >= 250) clipped++;
          if (y <= 5) crushed++;
        }

        luma.sort();
        saturation.sort();
        value.sort();
        const mean = sum / pixels;
        const p05 = percentile(luma, 0.05);
        const p95 = percentile(luma, 0.95);
        return {
          pixels, mean: round(mean), clippedPct: round(100 * clipped / pixels),
          crushedPct: round(100 * crushed / pixels), p05, p95, spread: round(p95 - p05),
          rms: round(Math.sqrt(Math.max(0, sumSquares / pixels - mean * mean))),
          saturationPct: [percentile(saturation, 0.05), percentile(saturation, 0.95)],
          valuePct: [percentile(value, 0.05), percentile(value, 0.95)],
        };
      }

      return {
        width, height,
        frame: measure(regions.frame ?? [0, 0, width, height]),
        regions: Object.fromEntries(Object.entries(regions)
          .filter(([name]) => name !== 'frame')
          .map(([name, bounds]) => [name, measure(bounds)])),
      };
    }, regions[basename(path)] ?? {});
    results.push({ path, ...stats });
  }
  console.log(JSON.stringify(results, null, 2));
} finally {
  await browser.close();
}
