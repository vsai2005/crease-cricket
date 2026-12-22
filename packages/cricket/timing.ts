import { CONTACT_Z, LAST_CONTACT_Z, STEP, type Difficulty } from './config';
import { advanceBall, ballAt, copyBall, type Ball } from './physics';

export const MANUAL_WIND_UP_MS = 90;
const DIFFICULTY_FACTOR = { practice: 2, club: 1, pro: 0.7 } as const;

export interface Arrival {
  /** Delivery clock in seconds. */
  readonly contact: number;
  readonly last: number;
}

/** Project a copy of the live delivery through the same fixed-step physics as the match. */
export function predictArrival(ball: Ball, time: number, advance = 0): Arrival | null {
  const probe = copyBall(ballAt(ball.position, ball.velocity), ball);
  const plane = CONTACT_Z - advance;
  const lastPlane = LAST_CONTACT_Z - advance;
  let contact: number | null = probe.position.z === plane ? time : null;
  for (let i = 0; i < 700 && probe.position.z < lastPlane && !probe.stopped && probe.velocity.z > 0; i++) {
    const from = probe.position.z;
    advanceBall(probe, STEP);
    const to = probe.position.z;
    if (from < plane && to >= plane) contact = time + STEP * (plane - from) / (to - from);
    if (to >= lastPlane && contact !== null) return { contact, last: time + STEP * (lastPlane - from) / (to - from) };
    time += STEP;
  }
  return null;
}

export function timingWindows(difficulty: Difficulty) {
  const factor = DIFFICULTY_FACTOR[difficulty];
  return { perfect: 25 * factor, good: 60 * factor, edge: 120 * factor };
}

/** All arguments use milliseconds on the same clock. Positive offset moves contact later. */
export function timingError(press: number, windUp: number, offset: number, arrival: number): number {
  return press + windUp + offset - arrival;
}

export function judgeTiming(error: number, difficulty: Difficulty) {
  const windows = timingWindows(difficulty);
  const abs = Math.abs(error);
  const epsilon = 1e-8;
  const share = (from: number, to: number) => Math.max(0, Math.min(1, (abs - from) / (to - from)));
  const quality = abs <= windows.perfect + epsilon ? 'perfect' : abs <= windows.good + epsilon ? 'good'
    : abs <= windows.edge + epsilon ? 'edge' : 'miss';
  return {
    quality,
    label: quality === 'perfect' ? 'Perfect' : quality === 'good' ? 'Good' : error < 0 ? 'Early' : 'Late',
    // The further from the sweet moment, the less the bat gives: no steps, so a ball timed almost perfectly goes almost as far.
    speedScale: quality === 'perfect' ? 1 : quality === 'good' ? 1 - 0.2 * share(windows.perfect, windows.good)
      : quality === 'edge' ? 0.8 - 0.2 * share(windows.good, windows.edge) : 0,
    faceTurn: 25 * Math.max(-1, Math.min(1, error / windows.edge)),
    lateEdge: Math.max(0, Math.min(1, (error - windows.good) / (windows.edge - windows.good))),
  } as const;
}

export type ManualTiming = ReturnType<typeof judgeTiming>;

/** Fraction of the bar traversed per second. */
export function meterSweepSpeed(style: 'pace' | 'spin'): number {
  return style === 'pace' ? 1.25 : 0.8;
}

export function manualTimingMeter(elapsed: number, arrival: number, offset: number, difficulty: Difficulty, style: 'pace' | 'spin') {
  const speed = meterSweepSpeed(style);
  const idealPress = arrival - MANUAL_WIND_UP_MS - offset;
  const marker = Math.max(0, Math.min(1, 0.5 + (elapsed - idealPress) * speed / 1000));
  const band = (ms: number): [number, number] => [0.5 - ms * speed / 1000, 0.5 + ms * speed / 1000];
  const windows = timingWindows(difficulty);
  return { marker, perfect: band(windows.perfect), good: band(windows.good), edge: band(windows.edge) };
}
