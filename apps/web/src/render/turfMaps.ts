/**
 * Graphics V3 step 5: the turf's large-scale maps, generated once on the device (no download, deterministic).
 * One RGBA texture covers the whole ground (FIELD_SPAN metres square, centred on the pitch):
 *   R  brightness variation (watering, shade, wear: broad patches 8-40 m across)
 *   G  dryness (yellower patches, mostly toward the rope where it gets less water)
 *   B  roughness offset (worn, dry patches are rougher; lush patches slightly glossier), 0.5 = none
 *   A  worn patches some 6 m across, where straw shows (surfaceDetail.ts adds the smaller ones)
 */
import * as THREE from 'three';

export const FIELD_SPAN = 160;
const SIZE = 256;

function hash(x: number, y: number, seed: number): number {
  let h = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263) ^ Math.imul(seed, 2147483647);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** Tileable value noise on a `period`-cell lattice (smoothstep blend). */
function noise(x: number, y: number, period: number, seed: number): number {
  const xi = Math.floor(x), yi = Math.floor(y), fx = x - xi, fy = y - yi;
  const sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
  const w = (a: number) => ((a % period) + period) % period;
  const a = hash(w(xi), w(yi), seed), b = hash(w(xi + 1), w(yi), seed);
  const c = hash(w(xi), w(yi + 1), seed), d = hash(w(xi + 1), w(yi + 1), seed);
  return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
}

/** Tileable cloudy noise, 0 to 1, with `base` lumps across. */
export function fbm(u: number, v: number, base: number, seed: number): number {
  let sum = 0, amp = 0.5, norm = 0;
  for (let o = 0; o < 4; o++) {
    const f = base << o;
    sum += amp * noise(u * f, v * f, f, seed + o);
    norm += amp; amp *= 0.5;
  }
  return sum / norm;
}

export const NOISE_SIZE = 256;
/** The noise of the ground's shaders at whole numbers: repeating, centred on 0 so that the middle of the ground keeps its
 * patches. */
export function noiseValues(): Uint8Array<ArrayBuffer> {
  const size = NOISE_SIZE, out = new Uint8Array(size * size), near = (i: number) => i < size / 2 ? i : i - size;
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const h = Math.sin(near(x) * 127.1 + near(y) * 311.7) * 43758.5453;
    out[y * size + x] = Math.round((h - Math.floor(h)) * 255);
  }
  return out;
}
/** Four layers of it added up, as the shaders' sd_fbm does (0 to .94). */
function groundFbm(values: Uint8Array, x: number, y: number): number {
  const at = (i: number, j: number) => values[((j % NOISE_SIZE + NOISE_SIZE) % NOISE_SIZE) * NOISE_SIZE + (i % NOISE_SIZE + NOISE_SIZE) % NOISE_SIZE] / 255;
  let sum = 0;
  for (let o = 0, amp = .5; o < 4; o++, amp *= .5, x *= 2.07, y *= 2.07) {
    const i = Math.floor(x), j = Math.floor(y), fx = x - i, fy = y - j, sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
    const top = at(i, j) + (at(i + 1, j) - at(i, j)) * sx, low = at(i, j + 1) + (at(i + 1, j + 1) - at(i, j + 1)) * sx;
    sum += amp * (top + (low - top) * sy);
  }
  return sum;
}

/** Pure data (testable without WebGL): SIZE x SIZE RGBA bytes. */
export function turfVariationData(size = SIZE): Uint8Array {
  const data = new Uint8Array(size * size * 4), values = noiseValues();
  for (let j = 0; j < size; j++) for (let i = 0; i < size; i++) {
    const u = i / size, v = j / size;
    const patches = fbm(u, v, 4, 11);          // ~40 m features
    const clumps = fbm(u, v, 16, 29);          // ~10 m features
    const r = Math.hypot(u - 0.5, v - 0.5) * FIELD_SPAN; // metres from the pitch
    const edge = Math.min(1, Math.max(0, (r - 45) / 25)); // toward the rope
    const dry = Math.min(1, Math.max(0, (fbm(u, v, 8, 47) - 0.55) * 3.2 + edge * 0.35));
    const k = (i + j * size) * 4;
    data[k] = Math.round(255 * (0.35 + 0.45 * patches + 0.2 * clumps));
    data[k + 1] = Math.round(255 * dry);
    data[k + 2] = Math.round(255 * Math.min(1, Math.max(0, 0.5 + 0.35 * dry - 0.2 * (patches - 0.5))));
    data[k + 3] = Math.round(255 * groundFbm(values, (u - .5) * FIELD_SPAN * .16, -(v - .5) * FIELD_SPAN * .16));
  }
  return data;
}

export function turfVariationTexture(): THREE.DataTexture {
  const texture = new THREE.DataTexture(turfVariationData(), SIZE, SIZE, THREE.RGBAFormat);
  texture.wrapS = texture.wrapT = THREE.ClampToEdgeWrapping;
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.colorSpace = THREE.NoColorSpace; // data, not colour
  texture.needsUpdate = true;
  return texture;
}
