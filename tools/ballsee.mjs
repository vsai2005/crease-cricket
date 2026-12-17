// Ball readability probe (dev server :45173). Steps one delivery with the dev-only __freeze, and for each frame
// measures the ball's on-screen radius (CSS px) and its contrast against a ring of background around it, from the
// composited screenshot (what the player sees, aids included). Writes a contact sheet of 4x crops and a JSON summary.
// Usage: node tools/ballsee.mjs <tag> [phone|desktop] [gfx=auto] [ballVisibility=natural|enhanced|high|''] [out dir]
import { chromium } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';
const [tag = 'x', device = 'phone', gfx = '', vis = 'natural', out = 'test-results/ballsee'] = process.argv.slice(2);
mkdirSync(out, { recursive: true });
const phone = device === 'phone';
const b = await chromium.launch({ channel: 'chrome', args: ['--use-angle=d3d11', '--ignore-gpu-blocklist'] });
const p = await b.newPage(phone
  ? { viewport: { width: 844, height: 390 }, deviceScaleFactor: 3, hasTouch: true, isMobile: true }
  : { viewport: { width: 1280, height: 720 } });
await p.addInitScript(v => { if (v) localStorage.setItem('crease.ballVisibility', v); else localStorage.removeItem('crease.ballVisibility'); }, vis);
await p.goto(`http://127.0.0.1:45173/${gfx ? `?gfx=${gfx}` : ''}`);
const tap = async loc => phone ? loc.tap() : loc.click();
await tap(p.getByRole('button', { name: 'Quick match' }));
const start = p.getByRole('button', { name: 'Start the over' });
await start.waitFor({ timeout: 180000 });
while (!(await start.isEnabled())) await p.waitForTimeout(200);
await tap(start);
await p.locator('.score-hud').waitFor({ timeout: 180000 });
// Wait for the ball to leave the hand.
await p.waitForFunction(() => window.__arena?.ball?.visible && window.__arena.ball.position.z > -9, null, { timeout: 60000, polling: 10 });
const frames = [];
for (let i = 0; i < 40; i++) {
  await p.evaluate(() => { window.__freeze = true; });
  await p.waitForTimeout(120);
  const s = await p.evaluate(() => {
    const a = window.__arena, V = a.ball.position.constructor, c = a.camera, r = a.renderer.domElement.getBoundingClientRect();
    const pos = a.ball.position.clone(), ndc = pos.clone().project(c);
    const edge = pos.clone().add(new V().setFromMatrixColumn(c.matrixWorld, 0).multiplyScalar(.036)).project(c);
    return { z: +pos.z.toFixed(2), y: +pos.y.toFixed(2), visible: a.ball.visible, x: (ndc.x + 1) / 2 * r.width + r.left, sy: (1 - ndc.y) / 2 * r.height + r.top,
      radius: Math.hypot((edge.x - ndc.x) / 2 * r.width, (edge.y - ndc.y) / 2 * r.height), onScreen: Math.abs(ndc.x) < 1 && Math.abs(ndc.y) < 1 && ndc.z < 1 };
  });
  if (!s.visible || s.z > 11.5) break;
  if (s.onScreen) {
    const half = 24;
    const png = await p.screenshot({ clip: { x: s.x - half, y: s.sy - half, width: half * 2, height: half * 2 } });
    frames.push({ ...s, png: png.toString('base64') });
  }
  await p.evaluate(() => { window.__freeze = false; });
  await p.waitForTimeout(45);
}
await p.evaluate(() => { window.__freeze = false; });
// Measure in the page: ball disc (radius r, at least 1.5 px) against the ring 2r..4r (at least 4..8 px).
const result = await p.evaluate(async frames => {
  const lum = (r, g, b) => { const f = v => { v /= 255; return v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; }; return .2126 * f(r) + .7152 * f(g) + .0722 * f(b); };
  const sheet = document.createElement('canvas'), cell = 48 * 4, cols = 8;
  sheet.width = cols * cell; sheet.height = Math.ceil(frames.length / cols) * (cell + 16);
  const sc = sheet.getContext('2d'); sc.fillStyle = '#111'; sc.fillRect(0, 0, sheet.width, sheet.height); sc.imageSmoothingEnabled = false;
  const rows = [];
  for (const [i, f] of frames.entries()) {
    const img = new Image(); img.src = 'data:image/png;base64,' + f.png; await img.decode();
    const cv = document.createElement('canvas'); cv.width = img.width; cv.height = img.height;
    const cx = cv.getContext('2d'); cx.drawImage(img, 0, 0);
    const d = cx.getImageData(0, 0, img.width, img.height).data, k = img.width / 48; // device px per CSS px
    const r = Math.max(1.5, f.radius) * k, c = img.width / 2;
    let bl = 0, bn = 0, rl = 0, rn = 0, br = 0, bg = 0, bb = 0, rr = 0, rg = 0, rb = 0;
    for (let y = 0; y < img.height; y++) for (let x = 0; x < img.width; x++) {
      const dist = Math.hypot(x + .5 - c, y + .5 - c), o = (y * img.width + x) * 4, L = lum(d[o], d[o+1], d[o+2]);
      if (dist <= r) { bl += L; bn++; br += d[o]; bg += d[o+1]; bb += d[o+2]; }
      else if (dist >= Math.max(2 * r, 4 * k) && dist <= Math.max(4 * r, 8 * k)) { rl += L; rn++; rr += d[o]; rg += d[o+1]; rb += d[o+2]; }
    }
    const Lb = bl / bn, Lr = rl / rn;
    const rgbDist = Math.hypot(br / bn - rr / rn, bg / bn - rg / rn, bb / bn - rb / rn);
    rows.push({ z: f.z, y: f.y, radius: +f.radius.toFixed(2), contrast: +((Math.max(Lb, Lr) + .05) / (Math.min(Lb, Lr) + .05)).toFixed(2), weber: +((Lb - Lr) / Math.max(Lr, .01)).toFixed(2), rgbDist: Math.round(rgbDist) });
    const col = i % cols, row = Math.floor(i / cols);
    sc.drawImage(img, col * cell, row * (cell + 16), cell, cell);
    sc.fillStyle = '#fff'; sc.font = '11px sans-serif'; sc.fillText(`z${f.z} r${f.radius.toFixed(1)} c${rows.at(-1).contrast}`, col * cell + 3, row * (cell + 16) + cell + 12);
  }
  return { rows, sheet: sheet.toDataURL('image/png').split(',')[1] };
}, frames);
writeFileSync(`${out}/ballsee-${tag}.png`, Buffer.from(result.sheet, 'base64'));
const rows = result.rows, med = k => { const v = rows.map(r => r[k]).sort((a, b) => a - b); return v[Math.floor(v.length / 2)]; };
const summary = { tag, device, gfx: gfx || 'auto', vis, frames: rows.length, medianRadius: med('radius'), medianContrast: med('contrast'), medianRgbDist: med('rgbDist'),
  lowContrastFrames: rows.filter(r => r.contrast < 1.5 && r.rgbDist < 60).length, rows };
writeFileSync(`${out}/ballsee-${tag}.json`, JSON.stringify(summary, null, 1));
console.log(JSON.stringify({ ...summary, rows: undefined }));
await b.close();
