// The folds of loose clothes, from a simulation of real cloth: node tools/cloth_folds.mjs [out.webp] [preview.png]
//
// Two squares of cloth, half a metre wide, lie on a soft body. Their cloth is a little too long for their place, so they
// buckle into folds, as a sleeve does that is pushed up an arm:
//   squeezed: too long up and down. Folds run round the limb and break into each other (behind a knee, over a belt, on a shoe).
//   twisted:  too long on one diagonal. Long folds run across (over the chest, down a thigh).
// Both repeat without a seam. The picture holds four slopes one under the other, in grey: squeezed round and along the limb,
// then twisted round and along; 128 is level.
import { writeFile } from 'node:fs/promises';
import { graphicsChrome } from './graphicsChrome.mjs';
const [out = 'public/assets/textures/cloth_folds.webp', preview] = process.argv.slice(2);
const N = 192, SIZE = 512, TILE = .5, dx = TILE / N;
/** Threads across the square and steps, one after the other: large folds form in coarse cloth, finer cloth rounds them off. */
const LEVELS = [[40, 1500], [80, 500], [N, 160]];

/** Position based: every thread keeps its length, cloth resists a tight bend, the body holds it from below. */
function buckle({ around, along, slant, seed, hold, even }) {
  let s = seed; const rnd = () => (s = s * 16807 % 2147483647) / 2147483647;
  // Uneven to begin with, at the size of a hand: cloth is never squeezed evenly.
  const waves = Array.from({ length: 30 }, () => [Math.round(rnd() * 14 - 7), Math.round(rnd() * 14 - 7), rnd() * 6.283]);
  // And never pulled evenly: from hardly at all to twice as much, a hand's width apart, now more to one side and now to the other.
  const swell = Array.from({ length: 2 }, () => Array.from({ length: 7 }, () => [Math.round(rnd() * 6 - 3), Math.round(rnd() * 6 - 3), rnd() * 6.283]));
  const uneven = (which, u, v) => { let h = 0; for (const [a, b, p] of swell[which]) h += Math.sin(6.283 * (a * u + b * v) + p); return h / 2.6; };
  let n = LEVELS[0][0], at = Array.from({ length: 3 }, () => new Float32Array(n * n)); // moved from its place along u and v, height
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { let h = .004; for (const [a, b, p] of waves) h += .0012 * Math.sin(6.283 * (a * i + b * j) / n + p); at[2][j * n + i] = Math.max(0, h); }
  for (const [m, steps] of LEVELS) {
    if (m !== n) { at = at.map(a => enlarge(a, n, m)); n = m; }
    const step_ = TILE / n, bend = Math.max(1, Math.round(n / 40)), size = n * n, [x, y, z] = at, sum = [0, 1, 2].map(() => new Float32Array(size)), w = new Float32Array(size), both = (around + along) / 2;
    // [across, up, how much too long, stiffness, only pushes]: the long threads are the stiffness that keeps folds round.
    const links = [[1, 0, around, 1], [0, 1, along, 1], [1, 1, both + slant, .6], [1, -1, both - slant, .6], [2 * bend, 0, around, .3, 1], [0, 2 * bend, along, .3, 1], [2 * bend, 2 * bend, both + slant, .15, 1], [2 * bend, -2 * bend, both - slant, .15, 1]].map(([di, dj, extra, k, push]) => {
      const to = new Int32Array(size); for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) to[j * n + i] = ((j + dj + n) % n) * n + (i + di + n) % n;
      const short = Math.hypot(di, dj) * step_, longer = new Float32Array(size), turn = di * dj === 0 ? 0 : Math.sign(di * dj);
      for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) longer[j * n + i] = short * Math.max(0, extra * Math.max(0, 1 + even * uneven(0, i / n, j / n)) + turn * even * .5 * Math.abs(slant) * uneven(1, i / n, j / n));
      return { to, gx: di * step_, gy: dj * step_, longer, short, k, push };
    });
    for (let t = 0; t < steps; t++) {
      const grown = n === LEVELS[0][0] ? Math.min(1, t / (steps * .7)) : 1;
      for (const a of sum) a.fill(0); w.fill(0);
      for (const { to, gx, gy, longer, short, k, push } of links) {
        for (let a = 0; a < size; a++) {
          const b = to[a], ex = gx + x[b] - x[a], ey = gy + y[b] - y[a], ez = z[b] - z[a], l = Math.sqrt(ex * ex + ey * ey + ez * ez);
          const rest = short + longer[a] * grown;
          if (push && l > rest * .985) continue; // it may bend a little before it resists
          const c = .5 * k * (l - (push ? rest * .985 : rest)) / l;
          sum[0][a] += ex * c; sum[1][a] += ey * c; sum[2][a] += ez * c; w[a] += k; sum[0][b] -= ex * c; sum[1][b] -= ey * c; sum[2][b] -= ez * c; w[b] += k;
        } }
      for (let a = 0; a < size; a++) { const g = 1.4 / w[a]; x[a] += sum[0][a] * g; y[a] += sum[1][a] * g; z[a] += sum[2][a] * g; z[a] *= 1 - hold; if (z[a] < 0) z[a] *= .3; }
    }
  }
  // Read it where the cloth lies, not by thread: folds lean over the way they were pushed.
  const [x, y, z] = at, out = new Float32Array(n * n), step_ = TILE / n, read = (a, u, v) => { const i = Math.floor(u), j = Math.floor(v), p = u - i, q = v - j, A = (i, j) => a[((j % n + n) % n) * n + (i % n + n) % n]; return (A(i, j) * (1 - p) + A(i + 1, j) * p) * (1 - q) + (A(i, j + 1) * (1 - p) + A(i + 1, j + 1) * p) * q; };
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { let u = i, v = j; for (let k = 0; k < 6; k++) { u = i - read(x, u, v) / step_; v = j - read(y, u, v) / step_; } out[j * n + i] = read(z, u, v); }
  return out;
}
/** A repeating square of n x n values, read at m x m places between them. */
function enlarge(a, n, m) {
  const out = new Float32Array(m * m), A = (i, j) => a[((j % n + n) % n) * n + (i % n + n) % n];
  for (let j = 0; j < m; j++) for (let i = 0; i < m; i++) { const u = i * n / m, v = j * n / m, p = Math.floor(u), q = Math.floor(v), f = u - p, g = v - q; out[j * m + i] = (A(p, q) * (1 - f) + A(p + 1, q) * f) * (1 - g) + (A(p, q + 1) * (1 - f) + A(p + 1, q + 1) * f) * g; }
  return out;
}

/** Slopes of the height, smoothly enlarged to the size of the picture. */
function slopes(z) {
  const at = (i, j) => z[((j + N) % N) * N + (i + N) % N], round = new Float32Array(SIZE * SIZE), along = new Float32Array(SIZE * SIZE), k = N / SIZE;
  const smooth = (i, j) => (at(i, j) * 4 + at(i + 1, j) * 2 + at(i - 1, j) * 2 + at(i, j + 1) * 2 + at(i, j - 1) * 2 + at(i + 1, j + 1) + at(i - 1, j - 1) + at(i + 1, j - 1) + at(i - 1, j + 1)) / 16;
  const h = new Float32Array(N * N); for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) h[j * N + i] = smooth(i, j);
  const H = (i, j) => h[((j + N) % N) * N + (i + N) % N];
  const sx = (i, j) => (H(i + 1, j) - H(i - 1, j)) / (2 * dx), sy = (i, j) => (H(i, j + 1) - H(i, j - 1)) / (2 * dx);
  const blend = (f, u, v) => { const i = Math.floor(u), j = Math.floor(v), a = u - i, b = v - j; return (f(i, j) * (1 - a) + f(i + 1, j) * a) * (1 - b) + (f(i, j + 1) * (1 - a) + f(i + 1, j + 1) * a) * b; };
  for (let j = 0; j < SIZE; j++) for (let i = 0; i < SIZE; i++) { round[j * SIZE + i] = blend(sx, i * k, j * k); along[j * SIZE + i] = blend(sy, i * k, j * k); }
  return [round, along];
}

const maps = [{ around: .02, along: .10, slant: 0, seed: 7, hold: .002, even: .5 }, { around: .02, along: .02, slant: .07, seed: 1234, hold: .002, even: 1 }].map(buckle);
for (const [i, z] of maps.entries()) { const s = [...z].sort((a, b) => a - b); console.log(['squeezed', 'twisted'][i], 'height mm', (1000 * s[s.length * .02 | 0]).toFixed(1), 'to', (1000 * s[s.length * .98 | 0]).toFixed(1)); }
const parts = maps.flatMap(slopes), all = parts.flatMap(p => [...p]).map(Math.abs).sort((a, b) => a - b), full = all[all.length * .995 | 0];
console.log('steepest slope kept', full.toFixed(3));
const grey = new Uint8Array(SIZE * SIZE * 4); parts.forEach((p, q) => p.forEach((v, i) => { grey[q * SIZE * SIZE + i] = Math.max(0, Math.min(255, Math.round(128 + 127 * v / full))); }));
const browser = await graphicsChrome();
try {
  const page = await browser.newPage(), data = Buffer.from(grey).toString('base64');
  const [webp, png] = await page.evaluate(([data, S]) => {
    const g = Uint8Array.from(atob(data), c => c.charCodeAt(0)), c = Object.assign(document.createElement('canvas'), { width: S, height: S * 4 }), x = c.getContext('2d'), im = x.createImageData(S, S * 4);
    g.forEach((v, i) => im.data.set([v, v, v, 255], i * 4)); x.putImageData(im, 0, 0);
    // How it looks: both squares lit from the upper left, four of each side by side to show that they repeat.
    const P = Object.assign(document.createElement('canvas'), { width: S * 2, height: S }), q = P.getContext('2d'), v = q.createImageData(S * 2, S);
    for (let m = 0; m < 2; m++) for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) { const k = (j * 2 % S) * S + i * 2 % S, sx = (g[2 * m * S * S + k] - 128) / 127, sy = (g[(2 * m + 1) * S * S + k] - 128) / 127, n = Math.hypot(sx, sy, 1), l = Math.max(0, (sx * .5 + sy * .6 + .62) / n); v.data.set([40 + 60 * l, 80 + 90 * l, 120 + 135 * l, 255], (j * S * 2 + m * S + i) * 4); }
    q.putImageData(v, 0, 0);
    return [c.toDataURL('image/webp', .86).split(',')[1], P.toDataURL('image/png').split(',')[1]];
  }, [data, SIZE]);
  const bytes = Buffer.from(webp, 'base64'); await writeFile(out, bytes); console.log(out, bytes.length, 'bytes');
  if (preview) await writeFile(preview, Buffer.from(png, 'base64'));
} finally { await browser.close(); }
