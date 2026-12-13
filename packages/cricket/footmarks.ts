/**
 * Footmarks on the pitch: the scuffed patches bowlers make in their follow-through, a short way in front of each
 * popping crease and just either side of the stumps. One layout is shared by the renderer (the pitch shader draws them
 * as decals) and the ball physics (rougher patches that grip the ball more), so a ball that lands in a visible
 * footmark is the ball that turns. The layout comes from its own fixed seed and never consumes the match RNG.
 */
import { BOWLER_CREASE_Z, STRIKER_CREASE_Z } from './config';

export interface Footmark {
  /** Centre on the ground (m, world x / z). */
  x: number;
  z: number;
  /** Radius of the scuffed patch (m). */
  r: number;
  /** 0..1: how deep the scuff is (darkness, roughness, extra grip). */
  depth: number;
}

const LAYOUT_SEED = 0x5f00d;

/** Same mixer as physics.seededRandom, kept local: physics imports this module (no import cycle). */
function layoutRandom(seed: number): () => number {
  let state = seed | 0;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let m = Math.imul(state ^ (state >>> 15), state | 1);
    m ^= m + Math.imul(m ^ (m >>> 7), m | 61);
    return ((m ^ (m >>> 14)) >>> 0) / 4294967296;
  };
}
/** Patches per end: most on the right-arm-over side (follow-through veers off the pitch's danger area). */
const PER_END = 12;

/** Builds the layout once; ordered by end (bowler's end first), then by distance from the crease. */
function layout(): readonly Footmark[] {
  const rng = layoutRandom(LAYOUT_SEED);
  const out: Footmark[] = [];
  for (const crease of [BOWLER_CREASE_Z, STRIKER_CREASE_Z]) {
    const toward = -Math.sign(crease); // from the crease toward the middle of the pitch
    for (let i = 0; i < PER_END; i++) {
      const side = i < PER_END * 0.65 ? 1 : -1;
      // Landing / follow-through zone: 0.3 to 2.2 m in front of the popping crease, 0.25 to 1.25 m off middle stump.
      const ahead = 0.3 + 1.9 * Math.pow(rng(), 0.8);
      const off = 0.25 + 1.0 * rng();
      out.push({ x: side * off, z: crease + toward * ahead, r: 0.1 + 0.11 * rng(), depth: 0.45 + 0.55 * rng() });
    }
  }
  return out;
}

export const FOOTMARKS: readonly Footmark[] = Object.freeze(layout());

/** Scuff depth (0..1) of the footmarks at a ground point: 0 outside every patch, soft-edged inside. */
export function footmarkDepthAt(x: number, z: number): number {
  let d = 0;
  for (const m of FOOTMARKS) {
    const k = 1 - Math.hypot(x - m.x, z - m.z) / m.r;
    if (k > 0) d = Math.max(d, m.depth * Math.min(1, k * 2.5));
  }
  return d;
}
