// Privacy-safe fake camera: renders the game's OWN procedural batter (no real person, no personal images) from a
// webcam-like viewpoint and writes a Y4M video for Chrome's --use-file-for-fake-video-capture. Script: stance, step
// sideways, camera dolly toward the batter (same image change as stepping toward the camera), swing, hold.
// Synthetic rendering: good for measuring the real MediaPipe + body pipeline cost; NOT evidence of human accuracy.
// Needs `npx vite --host 127.0.0.1 --port 45173` (dev: window.__arena). Usage: node tools/makeavatarvideo.mjs out.y4m
import { chromium } from '@playwright/test';
import { inflateSync } from 'node:zlib';
import { writeFileSync } from 'node:fs';

const out = process.argv[2] ?? 'test-results/avatar.y4m';
const W = 640, H = 480, FPS = 30;

/** Minimal PNG decoder (8-bit RGB / RGBA, non-interlaced) -> RGBA. */
function decodePng(buf) {
  let p = 8, w = 0, h = 0, type = 0; const idat = [];
  while (p < buf.length) {
    const len = buf.readUInt32BE(p), kind = buf.toString('ascii', p + 4, p + 8), data = buf.subarray(p + 8, p + 8 + len);
    if (kind === 'IHDR') { w = data.readUInt32BE(0); h = data.readUInt32BE(4); type = data[9]; if (data[8] !== 8 || data[12] !== 0) throw new Error('unsupported PNG'); }
    else if (kind === 'IDAT') idat.push(data); else if (kind === 'IEND') break;
    p += 12 + len;
  }
  const bpp = type === 6 ? 4 : type === 2 ? 3 : 0; if (!bpp) throw new Error('unsupported colour type ' + type);
  const raw = inflateSync(Buffer.concat(idat)), stride = w * bpp, px = Buffer.alloc(w * h * 4);
  let prev = Buffer.alloc(stride);
  for (let y = 0; y < h; y++) {
    const f = raw[y * (stride + 1)], line = Buffer.from(raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1)));
    for (let i = 0; i < stride; i++) {
      const a = i >= bpp ? line[i - bpp] : 0, b = prev[i], c = i >= bpp ? prev[i - bpp] : 0;
      const pa = Math.abs(b - c), pb = Math.abs(a - c), pc = Math.abs(a + b - 2 * c);
      line[i] = (line[i] + (f === 1 ? a : f === 2 ? b : f === 3 ? (a + b) >> 1 : f === 4 ? (pa <= pb && pa <= pc ? a : pb <= pc ? b : c) : 0)) & 255;
    }
    for (let x = 0; x < w; x++) { const o = (y * w + x) * 4; px[o] = line[x * bpp]; px[o + 1] = line[x * bpp + 1]; px[o + 2] = line[x * bpp + 2]; px[o + 3] = 255; }
    prev = line;
  }
  return { w, h, px };
}

/** RGBA -> I420 planes (BT.601, full range "C420jpeg"). */
function toI420({ w, h, px }) {
  const Y = Buffer.alloc(w * h), U = Buffer.alloc((w / 2) * (h / 2)), V = Buffer.alloc((w / 2) * (h / 2));
  for (let i = 0; i < w * h; i++) Y[i] = Math.round(0.299 * px[i * 4] + 0.587 * px[i * 4 + 1] + 0.114 * px[i * 4 + 2]);
  for (let y = 0; y < h; y += 2) for (let x = 0; x < w; x += 2) {
    let r = 0, g = 0, b = 0;
    for (const [dx, dy] of [[0, 0], [1, 0], [0, 1], [1, 1]]) { const o = ((y + dy) * w + x + dx) * 4; r += px[o]; g += px[o + 1]; b += px[o + 2]; }
    r /= 4; g /= 4; b /= 4;
    const k = (y / 2) * (w / 2) + x / 2;
    U[k] = Math.max(0, Math.min(255, Math.round(128 - 0.168736 * r - 0.331264 * g + 0.5 * b)));
    V[k] = Math.max(0, Math.min(255, Math.round(128 + 0.5 * r - 0.418688 * g - 0.081312 * b)));
  }
  return [Y, U, V];
}

const b = await chromium.launch({ channel: 'chrome', args: ['--enable-unsafe-swiftshader'] });
const p = await b.newPage({ viewport: { width: W, height: H } });
await p.goto((process.env.CRICKET_E2E_URL ?? 'http://127.0.0.1:45173')+'/?seed=2026&gfx=performance');
await p.waitForFunction(() => !document.querySelector('.primary')?.disabled && window.__arena?.batter, null, { timeout: 90000 });
await p.addStyleTag({ content: 'main>*:not(.world){display:none!important}.world-shade{display:none!important}' });
// Script keyframes: [frame, batterX, cameraZ, swingProgress].
const keys = [[0, -0.65, 5.9, 0], [60, -0.65, 5.9, 0], [90, -0.25, 5.9, 0], [150, -0.25, 5.9, 0], [180, -0.25, 6.4, 0], [240, -0.25, 6.4, 0], [255, -0.25, 6.4, 0.01], [285, -0.25, 6.4, 0.99], [330, -0.25, 6.4, 0]];
// STILL=1: a stationary-only clip (stance, no movement) for drift / false-rejection checks.
if (process.env.STILL) keys.splice(0, keys.length, [0, -0.65, 5.9, 0], [240, -0.65, 5.9, 0]);
// SMALL=1: small forward / backward steps (camera dolly 0.10, 0.20 m toward and back) with holds, a swing while
// standing still and a swing held in follow-through, for small-step detection and false-movement checks.
if (process.env.SMALL) keys.splice(0, keys.length, [0, -0.65, 5.9, 0], [60, -0.65, 5.9, 0], [72, -0.65, 6.0, 0], [150, -0.65, 6.0, 0], [162, -0.65, 5.9, 0], [240, -0.65, 5.9, 0],
  [255, -0.65, 5.9, 0.01], [285, -0.65, 5.9, 0.99], [330, -0.65, 5.9, 0.99], [345, -0.65, 5.9, 0], [400, -0.65, 5.9, 0], [418, -0.65, 6.1, 0], [500, -0.65, 6.1, 0], [518, -0.65, 5.9, 0], [600, -0.65, 5.9, 0]);
const at = (f) => { let i = 0; while (i < keys.length - 2 && f > keys[i + 1][0]) i++; const A = keys[i], B = keys[i + 1], k = Math.min(1, Math.max(0, (f - A[0]) / (B[0] - A[0]))); return A.map((v, j) => v + (B[j] - v) * k); };
const header = Buffer.from(`YUV4MPEG2 W${W} H${H} F${FPS}:1 Ip A1:1 C420jpeg\n`);
const chunks = [header];
let prior, planes;
for (let f = 0; f <= keys[keys.length - 1][0]; f++) {
  const [, bx, cz, prog] = at(f);
  const pose = [bx, cz, prog].join();
  if (process.env.REUSE_STILLS && prior===pose) { chunks.push(Buffer.from("FRAME\n"),...planes); continue; }
  prior=pose;
  await p.evaluate(([bx, cz, prog]) => {
    const a = window.__arena;
    a.batter.root.position.x = bx;
    a.debug = { pos: [-0.45, 1.2, cz], look: [-0.45, 0.9, 9.5], shot: 'straight', progress: prog };
  }, [bx, cz, prog]);
  await p.waitForTimeout(40);
  const [Y, U, V] = toI420(decodePng(await p.screenshot({ type: 'png' })));
  planes=[Y,U,V];
  chunks.push(Buffer.from('FRAME\n'), ...planes);
  if (f % 60 === 0) console.log('frame', f);
}
writeFileSync(out, Buffer.concat(chunks));
await p.screenshot({ path: out.replace(/\.y4m$/, '-last.png') });
console.log('wrote', out, chunks.length - 1, 'chunks');
await b.close();
