import type { Handedness } from '../motion-sdk/index.ts';
import type { Shot } from './index.ts';

export const DEFAULT_SYNTHETIC_NOISE = 0.05;

export interface WristPoint {
  timestamp: number;
  x: number;
  y: number;
}

export interface SyntheticTrajectoryOptions {
  noise?: number;
  dtMs?: number;
  startTime?: number;
}

export function createSeededRandom(seed: number): () => number {
  let state = (seed | 0) >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Right-handed canonical wrist trajectories in normalized stance units after ready stance at (0, 0).
const BASE_PATHS: Record<Shot, ReadonlyArray<readonly [number, number]>> = {
  straight: [
    [0.01, -0.14], [0.02, -0.30], [0.03, -0.44], [0.03, -0.54], [0.03, -0.56],
    [0.03, -0.32], [0.02, 0.02], [0.01, 0.30], [0.00, 0.46], [0.00, 0.50], [0.00, 0.52],
  ],
  loft: [
    [0.01, -0.14], [0.02, -0.30], [0.03, -0.44], [0.03, -0.54], [0.03, -0.56],
    [0.03, -0.34], [0.02, 0.12], [0.01, -0.22], [0.00, -0.54], [0.00, -0.62], [0.00, -0.64],
  ],
  cover: [
    [0.01, -0.14], [0.02, -0.30], [0.03, -0.44], [0.03, -0.54], [0.03, -0.56],
    [0.16, -0.36], [0.38, -0.04], [0.60, 0.16], [0.76, 0.26], [0.78, 0.30], [0.78, 0.32],
  ],
  pull: [
    [0.08, -0.14], [0.16, -0.30], [0.26, -0.44], [0.34, -0.54], [0.36, -0.56],
    [0.20, -0.34], [-0.08, 0.00], [-0.38, -0.18], [-0.64, -0.34], [-0.68, -0.38], [-0.70, -0.40],
  ],
  sweep: [
    [0.08, -0.12], [0.16, -0.26], [0.24, -0.38], [0.30, -0.46], [0.32, -0.48],
    [0.18, -0.26], [-0.04, 0.04], [-0.32, 0.34], [-0.56, 0.58], [-0.60, 0.62], [-0.62, 0.64],
  ],
  defend: [
    [0.01, -0.10], [0.02, -0.22], [0.03, -0.32], [0.03, -0.40], [0.03, -0.42],
    [0.03, -0.30], [0.03, -0.19], [0.02, -0.08], [0.02, 0.02], [0.02, 0.11],
    [0.02, 0.16], [0.02, 0.18], [0.02, 0.18],
  ],
};

function pathSpan(points: ReadonlyArray<readonly [number, number]>): number {
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const [x, y] of points) {
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }
  return Math.max(maxX - minX, maxY - minY);
}

/** Generate a synthetic wrist trajectory for the given shot and handedness with seeded noise. */
export function generateShotTrajectory(
  shot: Shot,
  handedness: Handedness,
  seed: number,
  options: SyntheticTrajectoryOptions = {},
): WristPoint[] {
  const noise = options.noise ?? DEFAULT_SYNTHETIC_NOISE;
  const dtMs = options.dtMs ?? 40;
  const startTime = options.startTime ?? 0;
  const hand = handedness === 'right' ? 1 : -1;
  const base = BASE_PATHS[shot];
  const span = pathSpan(base);
  const rand = createSeededRandom(seed);

  return base.map(([bx, by], index) => {
    const scale = 1 + (rand() * 2 - 1) * noise;
    return {
      timestamp: startTime + index * dtMs,
      x: bx * hand * scale + (rand() * 2 - 1) * noise * span,
      y: by * scale + (rand() * 2 - 1) * noise * span,
    };
  });
}

/** Generate idle stance wrist jitter over the requested number of frames. */
export function generateIdleTrajectory(
  frames: number,
  seed: number,
  options: SyntheticTrajectoryOptions = {},
): WristPoint[] {
  const noise = options.noise ?? DEFAULT_SYNTHETIC_NOISE;
  const dtMs = options.dtMs ?? 40;
  const startTime = options.startTime ?? 0;
  const rand = createSeededRandom(seed);
  const points: WristPoint[] = [];

  for (let index = 0; index < frames; index++) {
    points.push({
      timestamp: startTime + index * dtMs,
      x: 0.015 * Math.sin(index * 0.12) + (rand() * 2 - 1) * noise * 0.7,
      y: 0.015 * Math.cos(index * 0.09) + (rand() * 2 - 1) * noise * 0.7,
    });
  }
  return points;
}
