/**
 * Cuts the game's sounds from CC0 field recordings (docs/ASSET_MANIFEST.md, "Sounds").
 *
 *   node tools/sounds.mjs [folder with the downloaded recordings]
 *
 * Writes public/assets/sound/crowd.m4a (one file with every crowd sound), public/assets/sound/bat.wav (knocks of a cricket
 * ball on a bat) and apps/web/src/soundSprite.ts (where each sound starts). Recordings that are not in the folder are
 * downloaded; each must match its SHA-256. Needs afconvert, which comes with macOS.
 */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const SR = 44100;
const preview = (id, user) => `https://cdn.freesound.org/previews/${Math.floor(id / 1000)}/${id}_${user}-hq.mp3`;
/** Freesound recordings, all CC0 1.0 on their own pages (https://freesound.org/s/<id>/, checked 2026-12-23). */
const SOURCES = {
  141254: { url: preview(141254, 2051721), sha256: '9a3ed3473eac49ae6b53bd99a2b8d1dfd7ca5b27ab464255973cfd088e84c3ed' }, // "Mexican Wave" by OroborosNZ: the crowd at a cricket match
  829453: { url: preview(829453, 3625328), sha256: '71acd26f6bccdacb1c30d4cb299ff400917dec2856adc3c9414a8609d04acfdc' }, // stadium crowd reactions by itmightgetloud
  629852: { url: preview(629852, 612689), sha256: '13dc33e10435b3a3aa097738fe9c42220fce6f25c1e3f95ae545b032316708fe' }, // outdoor applause by kyles
  264499: { url: preview(264499, 3890365), sha256: '2602cb507d42d79b0d62873bb58e330873a03b5c544922b5cf13850d118858e1' }, // oohs and aahs by noah0189
  594342: { url: preview(594342, 12596088), sha256: '3a3e5db0a05cdada4aae487249d6c913c972439637ec34bda545d223ea49d61c' }, // cricket ball bouncing on a bat by GH0STY_XD
};
/** Seconds in the recording, fades (s) and peak level. Louder moments are chosen by measured loudness, not by ear. */
const CROWD = {
  bed: { from: 141254, at: 46, to: 57.5, loop: 1.3, peak: 0.6 },
  four: { from: 829453, at: 0.2, to: 5.2, in: 0.05, out: 1.6, peak: 0.85 },
  fourB: { from: 829453, at: 14.6, to: 20, in: 0.05, out: 1.6, peak: 0.85 },
  six: { from: 829453, at: 21.7, to: 28, in: 0.05, out: 2.5, peak: 0.95 },
  wicket: { from: 829453, at: 33.4, to: 43.5, in: 0.05, out: 4.5, peak: 0.95 },
  wave: { from: 141254, at: 13.2, to: 19.5, in: 0.1, out: 2.5, peak: 0.85 },
  applause: { from: 629852, at: 9, to: 17.5, in: 0.25, out: 4, peak: 0.8 },
  ooh: { from: 264499, at: 2, to: 4.3, in: 0.05, out: 0.6, peak: 0.8 },
  oohB: { from: 264499, at: 11, to: 13.1, in: 0.05, out: 0.6, peak: 0.8 },
  aah: { from: 264499, at: 14, to: 15.9, in: 0.05, out: 0.5, peak: 0.8 },
};
/** Knocks with the quietest room before them (s into 594342), from soft to hard. */
const KNOCKS = [10.471, 19.64, 3.357, 1.641, 12.272, 9.274];
const KNOCK = 0.24;

const cache = process.argv[2] ?? mkdtempSync(join(tmpdir(), 'crease-sounds-'));
const work = mkdtempSync(join(tmpdir(), 'crease-sounds-out-'));
mkdirSync('public/assets/sound', { recursive: true });

async function recording(id) {
  const { url, sha256 } = SOURCES[id], file = join(cache, `${id}.mp3`);
  if (!existsSync(file)) {
    const response = await fetch(url);
    if (!response.ok) throw new Error(`${url}: ${response.status}`);
    writeFileSync(file, Buffer.from(await response.arrayBuffer()));
  }
  const got = createHash('sha256').update(readFileSync(file)).digest('hex');
  if (got !== sha256) throw new Error(`${file} is not the recording this was made from: ${got}`);
  const wav = join(work, `${id}.wav`);
  execFileSync('afconvert', ['-f', 'WAVE', '-d', `LEI16@${SR}`, '-c', '1', file, wav]);
  return readWav(wav);
}

function readWav(file) {
  const b = readFileSync(file);
  let o = 12;
  while (b.toString('ascii', o, o + 4) !== 'data') o += 8 + b.readUInt32LE(o + 4);
  return Float32Array.from({ length: b.readUInt32LE(o + 4) / 2 }, (_, i) => b.readInt16LE(o + 8 + i * 2) / 32768);
}

function writeWav(file, samples, rate) {
  const b = Buffer.alloc(44 + samples.length * 2);
  b.write('RIFF', 0); b.writeUInt32LE(36 + samples.length * 2, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16);
  b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(rate, 24); b.writeUInt32LE(rate * 2, 28);
  b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(samples.length * 2, 40);
  samples.forEach((v, i) => b.writeInt16LE(Math.round(Math.max(-1, Math.min(1, v)) * 32767), 44 + i * 2));
  writeFileSync(file, b);
}

function toPeak(samples, peak) {
  let top = 0;
  for (const v of samples) top = Math.max(top, Math.abs(v));
  return samples.map(v => v * peak / top);
}

/** Rumble (wind, handling) out: a first-order high-pass. */
function highpass(samples, hz) {
  const a = Math.exp(-2 * Math.PI * hz / SR);
  let last = 0, out = 0;
  return samples.map(v => { out = a * (out + v - last); last = v; return out; });
}

const loaded = {};
for (const id of Object.keys(SOURCES)) loaded[id] = await recording(id);

const EDGE = 0.2; // the loop runs on this long past both ends, so the player can start and wrap anywhere inside
const pieces = [], table = {};
let time = 0.1;
pieces.push(new Float32Array(time * SR));
for (const [name, s] of Object.entries(CROWD)) {
  let cut = highpass(loaded[s.from].slice(Math.round(s.at * SR), Math.round(s.to * SR)), 90);
  if (s.loop) {
    // The end fades into the beginning with equal power, then the seam is hidden inside the loop.
    const fade = Math.round(s.loop * SR), length = cut.length - fade, body = cut.slice(0, length);
    for (let i = 0; i < fade; i++) {
      const k = i / fade * Math.PI / 2;
      body[i] = cut[i] * Math.sin(k) + cut[length + i] * Math.cos(k);
    }
    const edge = Math.round(EDGE * SR);
    cut = Float32Array.from({ length: length + 2 * edge }, (_, i) => body[(i - edge + length) % length]);
    table[name] = { at: time + EDGE, length: length / SR };
  } else {
    const fadeIn = s.in * SR, fadeOut = s.out * SR, n = cut.length;
    cut = cut.map((v, i) => v * Math.min(1, i / fadeIn) * Math.min(1, (n - i) / fadeOut) ** 1.5);
    table[name] = { at: time, length: n / SR };
  }
  pieces.push(toPeak(cut, s.peak), new Float32Array(Math.round(0.3 * SR)));
  time += cut.length / SR + Math.round(0.3 * SR) / SR;
}
const crowd = new Float32Array(pieces.reduce((n, p) => n + p.length, 0));
pieces.reduce((at, p) => { crowd.set(p, at); return at + p.length; }, 0);
writeWav(join(work, 'crowd.wav'), crowd, SR);
execFileSync('afconvert', ['-f', 'm4af', '-d', 'aac@32000', '-b', '56000', '-c', '1', join(work, 'crowd.wav'), 'public/assets/sound/crowd.m4a']);

const knocks = new Float32Array(Math.round(KNOCKS.length * KNOCK * SR));
KNOCKS.forEach((at, k) => {
  const n = Math.round(KNOCK * SR), cut = loaded[594342].slice(Math.round((at - 0.004) * SR), Math.round((at - 0.004) * SR) + n);
  knocks.set(toPeak(highpass(cut, 120).map((v, i) => v * Math.min(1, i / 60) * Math.min(1, (n - i) / (0.08 * SR)) ** 2), 0.9), k * n);
});
writeWav('public/assets/sound/bat.wav', knocks, SR);

const round = v => +v.toFixed(3);
writeFileSync('apps/web/src/soundSprite.ts', `// Written by tools/sounds.mjs: where each sound starts in public/assets/sound (seconds).
export const CROWD_SOUNDS = {
${Object.entries(table).map(([name, s]) => `  ${name}: { at: ${round(s.at)}, length: ${round(s.length)} },`).join('\n')}
} as const;
export type CrowdSound = keyof typeof CROWD_SOUNDS;
/** Knocks of a ball on a bat, softest first, each this long. */
export const BAT_KNOCKS = { count: ${KNOCKS.length}, length: ${KNOCK} } as const;
`);
console.log(table, `${time.toFixed(1)} s`);
