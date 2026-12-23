import { CONTACT_Z, LAST_CONTACT_Z, STEP, type Difficulty } from './config';
import { START_CONFIDENCE } from './confidence';
import { advanceBall, ballAt, copyBall, type Ball } from './physics';

export const MANUAL_WIND_UP_MS = 90;
/** Milliseconds either side of the right moment, once the player's own delay is taken off (learnOffset). Tuned with whole innings of
 * simulated players who are 28, 45 and 70 ms out from shot to shot: docs/CONTROLS_V4.md has the table. */
const WINDOWS = {
  practice: { perfect: 70, good: 150, edge: 260 },
  club: { perfect: 30, good: 72, edge: 135 },
  pro: { perfect: 18, good: 42, edge: 78 },
} as const;

export interface Arrival {
  /** Delivery clock in seconds. */
  readonly contact: number;
  readonly last: number;
  /** Where it passes the bat (m across the pitch). */
  readonly x: number;
}

/** Project a copy of the live delivery through the same fixed-step physics as the match. */
export function predictArrival(ball: Ball, time: number, advance = 0): Arrival | null {
  const probe = copyBall(ballAt(ball.position, ball.velocity), ball);
  const plane = CONTACT_Z - advance;
  const lastPlane = LAST_CONTACT_Z - advance;
  let contact: number | null = probe.position.z === plane ? time : null, x = probe.position.x;
  for (let i = 0; i < 700 && probe.position.z < lastPlane && !probe.stopped && probe.velocity.z > 0; i++) {
    const from = probe.position.z, fromX = probe.position.x;
    advanceBall(probe, STEP);
    const to = probe.position.z;
    if (from < plane && to >= plane) { const k = (plane - from) / (to - from); contact = time + STEP * k; x = fromX + (probe.position.x - fromX) * k; }
    if (to >= lastPlane && contact !== null) return { contact, last: time + STEP * (lastPlane - from) / (to - from), x };
    time += STEP;
  }
  return null;
}

/** Where bat and ball meet in a stroke: the ball at the moment of impact, and how it is coming. For drawing only. */
export interface Meeting { readonly x: number; readonly y: number; readonly z: number; readonly vx: number; readonly vy: number; readonly vz: number; /** The bat can get there. */ readonly reach: boolean; /** How far down the pitch he has come (m). */ readonly advance: number }
export function meetingAt(ball: Ball, seconds: number, reach: (p: { x: number; y: number; z: number }) => boolean, advance = 0): Meeting {
  const probe = copyBall(ballAt(ball.position, ball.velocity), ball);
  for (let left = Math.min(1, seconds); left > 1e-9; left -= STEP) advanceBall(probe, Math.min(STEP, left));
  const { position: p, velocity: v } = probe;
  return { x: p.x, y: p.y, z: p.z, vx: v.x, vy: v.y, vz: v.z, reach: reach(p), advance };
}

/** A batter who has settled in sees the ball earlier: windows up to a fifth wider at full confidence, never narrower than a new
 * batter's. */
export const settledEase = (confidence: number) => 1 + 0.2 * Math.max(0, Math.min(1, (confidence - START_CONFIDENCE) / (1 - START_CONFIDENCE)));

/** Share of the bat speed lost at the rim of the perfect window, of the good one, and of the last one that still touches the ball. */
const PERFECT_LOSS = 0.15, GOOD_LOSS = 0.4, EDGE_LOSS = 0.55;

export function timingWindows(difficulty: Difficulty, ease = 1) {
  const { perfect, good, edge } = WINDOWS[difficulty];
  return { perfect: perfect * ease, good: good * ease, edge: edge * ease };
}

/** All arguments use milliseconds on the same clock. Positive offset moves contact later. */
export function timingError(press: number, windUp: number, offset: number, arrival: number): number {
  return press + windUp + offset - arrival;
}

export function judgeTiming(error: number, difficulty: Difficulty, ease = 1) {
  const windows = timingWindows(difficulty, ease);
  const abs = Math.abs(error);
  const epsilon = 1e-8;
  const share = (from: number, to: number) => Math.max(0, Math.min(1, (abs - from) / (to - from)));
  const quality = abs <= windows.perfect + epsilon ? 'perfect' : abs <= windows.good + epsilon ? 'good'
    : abs <= windows.edge + epsilon ? 'edge' : 'miss';
  return {
    quality,
    label: quality === 'perfect' ? 'Perfect' : quality === 'good' ? 'Good' : error < 0 ? 'Early' : 'Late',
    // The further from the sweet moment, the less the bat gives: no steps, so a ball timed almost perfectly goes almost as far.
    // It begins inside the perfect window: easy to find, and still something in it for the player who hits the very middle.
    speedScale: quality === 'perfect' ? 1 - PERFECT_LOSS * share(0, windows.perfect) ** 2
      : quality === 'good' ? 1 - PERFECT_LOSS - (GOOD_LOSS - PERFECT_LOSS) * share(windows.perfect, windows.good)
        : quality === 'edge' ? 1 - GOOD_LOSS - (EDGE_LOSS - GOOD_LOSS) * share(windows.good, windows.edge) : 0,
    /** Where on the bat, -1 (earliest) to 1 (latest): the middle for the whole of the perfect window. */
    fraction: Math.sign(error) * share(windows.perfect, windows.edge),
    faceTurn: 25 * Math.max(-1, Math.min(1, error / windows.edge)),
    lateEdge: Math.max(0, Math.min(1, (error - windows.good) / (windows.edge - windows.good))),
  } as const;
}

export type ManualTiming = ReturnType<typeof judgeTiming>;

/** Fraction of the bar traversed per second. */
export function meterSweepSpeed(style: 'pace' | 'spin'): number {
  return style === 'pace' ? 1.25 : 0.8;
}

export function manualTimingMeter(elapsed: number, arrival: number, offset: number, difficulty: Difficulty, style: 'pace' | 'spin', ease = 1) {
  const speed = meterSweepSpeed(style);
  const idealPress = arrival - MANUAL_WIND_UP_MS - offset;
  const marker = Math.max(0, Math.min(1, 0.5 + (elapsed - idealPress) * speed / 1000));
  const band = (ms: number): [number, number] => [0.5 - ms * speed / 1000, 0.5 + ms * speed / 1000];
  const windows = timingWindows(difficulty, ease);
  return { marker, perfect: band(windows.perfect), good: band(windows.good), edge: band(windows.edge) };
}
