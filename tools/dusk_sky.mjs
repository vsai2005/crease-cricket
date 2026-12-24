// The evening sky: a photographed sunset, graded for a ground whose stands hide everything below some twenty degrees.
// node tools/dusk_sky.mjs <belfast_sunset_puresky_1k.hdr from polyhaven.com, CC0> [out.hdr]
// Its horizon is raised, so that the glow stands over the roof; the sun itself, which would shine through the stands, is held down; colours are
// a little stronger; the lower half is one quiet tone, as in the other two skies.
import fs from 'node:fs';

const RAISED = 13, STRONGEST = 7, W = 1024, H = 512, /** Mean light of the upper half: day .66, night .16. */ LIGHT = .34;
const [from, to = 'public/assets/env/stadium_dusk.hdr'] = process.argv.slice(2);

export function readHdr(bytes) {
  let at = 0; const line = () => { let s = ''; while (bytes[at] !== 10) s += String.fromCharCode(bytes[at++]); at++; return s; };
  while (line() !== '') { /* the header */ }
  const [, h, , w] = line().split(' '), width = +w, height = +h, out = new Float32Array(width * height * 3), row = new Uint8Array(width * 4);
  for (let y = 0; y < height; y++) {
    if (bytes[at] !== 2 || bytes[at + 1] !== 2) throw new Error('only run-length coded rows');
    at += 4;
    for (let c = 0; c < 4; c++) for (let x = 0; x < width;) { let n = bytes[at++]; if (n > 128) { n -= 128; const v = bytes[at++]; while (n--) row[x++ * 4 + c] = v; } else while (n--) row[x++ * 4 + c] = bytes[at++]; }
    for (let x = 0; x < width; x++) { const e = row[x * 4 + 3], k = e ? 2 ** (e - 136) : 0; for (let c = 0; c < 3; c++) out[(y * width + x) * 3 + c] = row[x * 4 + c] * k; }
  }
  return { width, height, data: out };
}
export function writeHdr({ width, height, data }) {
  const parts = [Buffer.from(`#?RADIANCE\nFORMAT=32-bit_rle_rgbe\n\n-Y ${height} +X ${width}\n`, 'latin1')];
  for (let y = 0; y < height; y++) {
    const row = new Uint8Array(width * 4);
    for (let x = 0; x < width; x++) { const i = (y * width + x) * 3, top = Math.max(data[i], data[i + 1], data[i + 2]); if (top < 1e-32) continue; const e = Math.ceil(Math.log2(top) + 1e-9), k = 256 / 2 ** e; for (let c = 0; c < 3; c++) row[x * 4 + c] = Math.min(255, data[i + c] * k); row[x * 4 + 3] = e + 128; }
    const out = [2, 2, width >> 8, width & 255];
    for (let c = 0; c < 4; c++) for (let x = 0; x < width;) {
      let run = 1; while (x + run < width && run < 127 && row[(x + run) * 4 + c] === row[x * 4 + c]) run++;
      if (run > 2) { out.push(128 + run, row[x * 4 + c]); x += run; continue; }
      const start = x; while (x < width && x - start < 128 && !(x + 2 < width && row[x * 4 + c] === row[(x + 1) * 4 + c] && row[x * 4 + c] === row[(x + 2) * 4 + c])) x++;
      out.push(x - start); for (let k = start; k < x; k++) out.push(row[k * 4 + c]);
    }
    parts.push(Buffer.from(out));
  }
  return Buffer.concat(parts);
}
export function eveningSky(sky) {
  const out = new Float32Array(W * H * 3), light = (r, g, b) => .2126 * r + .7152 * g + .0722 * b;
  const read = (x, y, c) => { const yy = Math.min(sky.height - 1.001, Math.max(0, y)), xx = ((x % sky.width) + sky.width) % sky.width, x0 = Math.floor(xx), y0 = Math.floor(yy), fx = xx - x0, fy = yy - y0, at = (i, j) => sky.data[(Math.min(sky.height - 1, j) * sky.width + i % sky.width) * 3 + c]; return (at(x0, y0) * (1 - fx) + at(x0 + 1, y0) * fx) * (1 - fy) + (at(x0, y0 + 1) * (1 - fx) + at(x0 + 1, y0 + 1) * fx) * fy; };
  // Which way the sun went down: the brightest column.
  let best = -1, sunX = 0; for (let x = 0; x < W; x++) { let sum = 0; for (let e = 1; e < 14; e++) sum += Math.min(20, read((x + .5) / W * sky.width - .5, (90 - e) / 180 * sky.height, 0)); if (sum > best) { best = sum; sunX = x; } }
  for (let y = 0; y < H / 2; y++) {
    const up = 90 - 180 * (y + .5) / H, was = up <= RAISED ? 1 : 1 + (up - RAISED) * 89 / (90 - RAISED), row = (90 - was) / 180 * sky.height - .5;
    for (let x = 0; x < W; x++) {
      const v = [0, 1, 2].map(c => read((x + .5) / W * sky.width - .5, row, c)), l = light(...v), top = Math.max(...v), hold = top > STRONGEST ? STRONGEST / top : 1;
      const glow = Math.min(1, Math.max(0, (v[0] / Math.max(v[2], 1e-6) - .8) * 1.4)); // where it is warm already, warmer
      const strong = v.map(c => Math.max(0, l + (c - l) * (1.35 + .35 * glow)) * hold);
      strong[0] *= 1 + .12 * glow; strong[2] *= 1 - .10 * glow;
      // The light of the evening lies low and on the sun's side; overhead the blue deepens. What the stands hide is dim: they are in its way.
      const near = Math.cos((x - sunX) / W * Math.PI) ** 2, warm = Math.exp(-Math.max(0, up - RAISED) / 26) * (.42 + .58 * near), over = Math.min(1, Math.max(0, (up - 38) / 40)), dim = .22 + .78 * Math.min(1, up / RAISED) ** 2;
      const to = [0, 1, 2].map(c => (1 - near) * [1.16, .86, .96][c] + near * [1.50, .90, .60][c]);
      for (let c = 0; c < 3; c++) strong[c] *= (1 + (to[c] - 1) * warm) * (1 + ([.80, .90, 1.14][c] - 1) * over) * dim;
      strong.forEach((c, k) => { out[(y * W + x) * 3 + k] = c; });
    }
  }
  const made = { width: W, height: H, data: out }, [r, g, b] = meanLight(made), k = LIGHT / light(r, g, b);
  for (let i = 0; i < out.length; i++) out[i] *= k;
  // What comes up from below: a quiet grey, as in the other two skies.
  for (let y = H / 2; y < H; y++) for (let x = 0; x < W; x++) [1.03, 1, .88].forEach((c, n) => { out[(y * W + x) * 3 + n] = c * LIGHT * .34; });
  return made;
}
/** Mean light of the upper half, for setting it beside the other skies. */
export function meanLight({ width, height, data }) { let sum = 0, of = 0; const rgb = [0, 0, 0]; for (let y = 0; y < height / 2; y++) { const k = Math.cos((.5 - (y + .5) / height) * Math.PI); for (let x = 0; x < width; x++) { for (let c = 0; c < 3; c++) rgb[c] += data[(y * width + x) * 3 + c] * k; of += k; } } sum = rgb.map(v => v / of); return sum; }

if (from && import.meta.url === `file://${process.argv[1]}`) {
  const made = eveningSky(readHdr(fs.readFileSync(from))), bytes = writeHdr(made); fs.writeFileSync(to, bytes);
  console.log(to, bytes.length, 'bytes; mean light', meanLight(made).map(v => v.toFixed(3)).join(' '));
  for (const f of ['public/assets/env/stadium_day.hdr', 'public/assets/env/stadium_night.hdr']) if (fs.existsSync(f)) console.log(f, 'mean light', meanLight(readHdr(fs.readFileSync(f))).map(v => v.toFixed(3)).join(' '));
}
