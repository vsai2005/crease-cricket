import {
  BALLS_PER_OVER, BATTING_CONTACT_PROGRESS, BOUNDARY_RADIUS, FIELDING, RELEASE_HEIGHT, RELEASE_TIME,
  RELEASE_Z, RESULT_DELAY, RULES, STEP, type Difficulty,
} from './config';
import {
  advanceBall, ballAt, castAnalyticWicket, createDelivery, measureLaunch, mixPoint, seededRandom,
  WICKET_CENTER, WICKET_EXTENTS, wicketInRange,
  type Ball, type Delivery, type LaunchAngles, type Point, type WicketCast,
} from './physics';
import {
  canReachBall, classifyTiming, SHOT_PROFILES, SHOTS, strikeVelocity,
  type ContactQuality, type Handedness, type Range, type Shot, type ShotProfile,
} from './shots';

export {
  BALL_PHYSICS, BALL_RADIUS, BATTER_Z, BOUNDARY_RADIUS, BOWLER_Z, PITCH_LENGTH, RELEASE_TIME,
  STEP, WICKET_HEIGHT, WICKET_WIDTH, WICKET_Z,
} from './config';
export { advanceBall, ballAt, createDelivery, DELIVERY_TYPES, measureLaunch, seededRandom } from './physics';
export { SHOTS, SHOT_PROFILES, strikeVelocity } from './shots';
export type { Ball, Delivery, DeliveryType, Point };
export type { Difficulty, ContactQuality, Handedness, LaunchAngles, Range, Shot, ShotProfile };

type ActivePhase = 'bowling' | 'flight' | 'result';
type RunningPhase = 'ready' | ActivePhase | 'complete';
export type GamePhase = RunningPhase | 'paused';
type Outcome = 'bowled' | 'caught' | 'dot' | 'runs' | 'four' | 'six';
export type PhysicsBackend = 'analytic' | 'rapier';

export type DeliveryResult = {
  runs: number;
  wicket: boolean;
  quality: ContactQuality;
  shot: Shot;
  outcome?: Outcome;
};

export type GameSnapshot = {
  phase: GamePhase;
  time: number;
  contactTime: number;
  ball: Point;
  score: number;
  wickets: number;
  balls: number;
  target: number;
  history: DeliveryResult[];
  lastResult: DeliveryResult | null;
  shot: Shot;
  swingProgress: number;
  deliverySpeed: number;
  releaseTime?: number;
  timingWindow?: number;
  lateTimingWindow?: number;
  contactQuality?: ContactQuality | null;
  timingError?: number;
  wicketHit?: boolean;
  launchVelocity?: Point | null;
};

export type CricketOptions = {
  seed?: number;
  difficulty?: Difficulty;
  target?: number;
  handedness?: Handedness;
};

type Swing = {
  shot: Shot;
  power: number;
  inputTime: number;
  timingError: number;
  impactTime: number;
  quality: ContactQuality;
};

const DEFAULT_SEED = 0x43524541;
const INITIAL_BALL = { x: -0.2, y: RELEASE_HEIGHT, z: RELEASE_Z };
const STOPPED = { x: 0, y: 0, z: 0 };
const FOLLOW_THROUGH = 0.43;
const EPSILON = 1e-10;

function active(phase: GamePhase): phase is ActivePhase {
  return phase === 'bowling' || phase === 'flight' || phase === 'result';
}

/** `CricketGame` owns the over. Call `start()` for each delivery and `update()` with elapsed seconds. */
export class CricketGame {
  readonly physicsBackend: PhysicsBackend;
  private readonly seed: number;
  private readonly difficulty: Difficulty;
  private readonly target: number;
  private readonly handedness: Handedness;
  private readonly castWicket: WicketCast;
  private random: () => number;
  private phase: GamePhase = 'ready';
  private pausedPhase: RunningPhase = 'ready';
  private tick = 0;
  private remainder = 0;
  private resultTick = 0;
  private delivery: Delivery | null = null;
  private ball: Ball = ballAt(INITIAL_BALL, STOPPED);
  private previousBall = { ...INITIAL_BALL };
  private history: DeliveryResult[] = [];
  private score = 0;
  private wickets = 0;
  private shot: Shot = 'straight';
  private stroke: Swing | null = null;
  private contactQuality: ContactQuality | null = null;
  private hitOrigin: Point = { ...INITIAL_BALL };
  private launchVelocity: Point | null = null;

  constructor(options: CricketOptions = {}, castWicket?: WicketCast) {
    const seed = options.seed ?? DEFAULT_SEED;
    this.seed = Number.isFinite(seed) ? seed | 0 : DEFAULT_SEED;
    this.random = seededRandom(this.seed);
    this.difficulty = options.difficulty === 'practice' || options.difficulty === 'pro' ? options.difficulty : 'club';
    const target = options.target ?? RULES[this.difficulty].target;
    this.target = Number.isFinite(target) ? Math.max(0, Math.trunc(target)) : RULES[this.difficulty].target;
    this.handedness = options.handedness === 'left' ? 'left' : 'right';
    this.castWicket = castWicket ?? castAnalyticWicket;
    this.physicsBackend = castWicket ? 'rapier' : 'analytic';
  }

  start(): void {
    if (this.phase !== 'ready') return;
    this.delivery = createDelivery(this.random, this.history.length, this.difficulty);
    this.ball = ballAt(
      this.delivery.origin,
      this.delivery.velocity,
      this.delivery.swing,
      this.delivery.pitchDeviation,
    );
    this.previousBall = { ...this.ball.position };
    this.tick = 0;
    this.remainder = 0;
    this.stroke = null;
    this.contactQuality = null;
    this.launchVelocity = null;
    this.shot = 'straight';
    this.phase = 'bowling';
  }

  update(dt: number): void {
    if (!Number.isFinite(dt) || dt <= 0 || !active(this.phase)) return;
    this.remainder += dt;
    while (this.remainder + EPSILON >= STEP && active(this.phase)) {
      this.remainder = Math.max(0, this.remainder - STEP);
      this.tick += 1;
      this.step();
    }
    if (!active(this.phase)) this.remainder = 0;
  }

  swing(shot: Shot = 'straight', power = 0.74): boolean {
    const delivery = this.delivery;
    if (this.phase !== 'bowling' || !delivery || this.stroke) return false;
    if (!SHOTS.includes(shot) || !Number.isFinite(power)) return false;

    const inputTime = this.tick * STEP + this.remainder;
    if (inputTime < RELEASE_TIME || inputTime >= delivery.lastContactTime) return false;

    const timingError = inputTime - delivery.contactTime;
    const quality = classifyTiming(timingError, RULES[this.difficulty].early, delivery.lateWindow);
    this.shot = shot;
    this.stroke = {
      shot,
      power: Math.max(0, Math.min(1, power)),
      inputTime,
      timingError,
      quality,
      impactTime: quality === 'miss' ? inputTime + 0.115 : Math.max(delivery.contactTime, inputTime),
    };
    if (quality === 'miss') this.contactQuality = quality;
    return true;
  }

  pause(): void {
    if (this.phase === 'paused' || this.phase === 'complete') return;
    this.pausedPhase = this.phase;
    this.phase = 'paused';
  }

  resume(): void {
    if (this.phase === 'paused') this.phase = this.pausedPhase;
  }

  reset(): void {
    this.random = seededRandom(this.seed);
    this.phase = 'ready';
    this.pausedPhase = 'ready';
    this.tick = 0;
    this.remainder = 0;
    this.resultTick = 0;
    this.delivery = null;
    this.ball = ballAt(INITIAL_BALL, STOPPED);
    this.previousBall = { ...INITIAL_BALL };
    this.history = [];
    this.score = 0;
    this.wickets = 0;
    this.stroke = null;
    this.shot = 'straight';
    this.contactQuality = null;
    this.launchVelocity = null;
  }

  getSnapshot(): GameSnapshot {
    const runningPhase = this.phase === 'paused' ? this.pausedPhase : this.phase;
    const time = this.tick * STEP + this.remainder;
    const interpolate = runningPhase === 'bowling' || runningPhase === 'flight';
    const lastResult = this.history.at(-1);
    return {
      phase: this.phase,
      time,
      contactTime: this.delivery?.contactTime ?? 0,
      ball: interpolate ? mixPoint(this.previousBall, this.ball.position, this.remainder / STEP) : { ...this.ball.position },
      score: this.score,
      wickets: this.wickets,
      balls: this.history.length,
      target: this.target,
      history: this.history.map(result => ({ ...result })),
      lastResult: lastResult ? { ...lastResult } : null,
      shot: this.shot,
      swingProgress: this.getSwingProgress(time),
      deliverySpeed: this.delivery?.speed ?? 0,
      releaseTime: RELEASE_TIME,
      timingWindow: RULES[this.difficulty].early,
      lateTimingWindow: this.delivery?.lateWindow ?? RULES[this.difficulty].late,
      contactQuality: this.contactQuality,
      timingError: this.stroke?.timingError,
      wicketHit: lastResult?.outcome === 'bowled' && runningPhase === 'result',
      launchVelocity: this.launchVelocity ? { ...this.launchVelocity } : null,
    };
  }

  private getSwingProgress(time: number): number {
    const stroke = this.stroke;
    if (!stroke) return 0;
    if (time < stroke.impactTime) {
      return BATTING_CONTACT_PROGRESS * (time - stroke.inputTime) / (stroke.impactTime - stroke.inputTime);
    }
    const followThrough = (time - stroke.impactTime) / FOLLOW_THROUGH;
    return followThrough >= 1 ? 0 : BATTING_CONTACT_PROGRESS + (1 - BATTING_CONTACT_PROGRESS) * followThrough;
  }

  private step(): void {
    const time = this.tick * STEP;
    if (this.phase === 'result') {
      if ((this.tick - this.resultTick) * STEP >= RESULT_DELAY) {
        this.phase = this.history.length === BALLS_PER_OVER ? 'complete' : 'ready';
      }
      return;
    }

    this.previousBall = { ...this.ball.position };
    if (this.phase === 'flight') {
      this.advanceFlight(STEP, time);
    } else if (time > RELEASE_TIME) {
      this.advanceDelivery(Math.max(time - STEP, RELEASE_TIME), time);
    }
  }

  private advanceDelivery(from: number, to: number): void {
    const delivery = this.delivery;
    const stroke = this.stroke;
    if (!delivery || !stroke || stroke.quality === 'miss' || stroke.impactTime > to) {
      this.advanceUnstruckBall(to - from);
      return;
    }

    const beforeImpact = Math.max(0, stroke.impactTime - from);
    this.advanceUnstruckBall(beforeImpact);
    if (this.phase !== 'bowling') return;

    const remaining = Math.max(0, to - Math.max(stroke.impactTime, from));
    if (!canReachBall(stroke.shot, this.ball.position, RULES[this.difficulty].reach)) {
      stroke.quality = 'miss';
      this.contactQuality = 'miss';
      this.advanceUnstruckBall(remaining);
      return;
    }

    this.hitOrigin = { ...this.ball.position };
    const timingWindow = stroke.timingError <= 0 ? RULES[this.difficulty].early : delivery.lateWindow;
    const velocity = strikeVelocity(
      stroke.shot,
      stroke.quality,
      stroke.power,
      stroke.timingError,
      this.handedness,
      timingWindow,
    );
    this.launchVelocity = { ...velocity };
    this.ball = ballAt(this.hitOrigin, velocity);
    this.contactQuality = stroke.quality;
    this.phase = 'flight';
    this.advanceFlight(remaining, to);
  }

  private advanceUnstruckBall(seconds: number): void {
    const from = { ...this.ball.position };
    advanceBall(this.ball, seconds, true);
    if (this.hitWicket(from)) return;

    const speed = Math.hypot(this.ball.velocity.x, this.ball.velocity.z);
    if (this.ball.position.z >= FIELDING.deadBallZ || (this.ball.grounded && speed <= FIELDING.pickupSpeed)) {
      this.resolve('dot', 0);
    }
  }

  private advanceFlight(seconds: number, time: number): void {
    const from = { ...this.ball.position };
    const priorBounces = this.ball.bounces;
    const bounce = advanceBall(this.ball, seconds, false);
    if (this.hitWicket(from)) return;

    const to = this.ball.position;
    if (this.contactQuality === 'edge' && priorBounces === 0 && from.z < FIELDING.keeperZ && to.z >= FIELDING.keeperZ) {
      const catchPoint = mixPoint(from, to, (FIELDING.keeperZ - from.z) / (to.z - from.z));
      if (Math.abs(catchPoint.x) <= FIELDING.keeperReach &&
          catchPoint.y >= FIELDING.keeperHeight[0] && catchPoint.y <= FIELDING.keeperHeight[1]) {
        this.ball.position = catchPoint;
        this.resolve('caught', 0);
        return;
      }
    }

    if (Math.hypot(to.x, to.z) >= BOUNDARY_RADIUS) {
      const airborne = priorBounces === 0 && (!bounce || Math.hypot(bounce.x, bounce.z) >= BOUNDARY_RADIUS);
      this.resolve(airborne ? 'six' : 'four', airborne ? 6 : 4);
      return;
    }

    const speed = Math.hypot(this.ball.velocity.x, this.ball.velocity.z);
    if ((this.ball.grounded && speed <= FIELDING.pickupSpeed) || time - this.stroke!.impactTime >= FIELDING.maxFlightTime) {
      const distance = Math.hypot(to.x - this.hitOrigin.x, to.z - this.hitOrigin.z);
      const runs = FIELDING.runDistances.filter(threshold => distance >= threshold).length;
      this.resolve(runs === 0 ? 'dot' : 'runs', runs);
    }
  }

  private hitWicket(from: Point): boolean {
    const to = this.ball.position;
    if (!wicketInRange(from, to)) return false;
    const entry = this.castWicket(from, to);
    if (entry === null) return false;

    this.ball.position = mixPoint(from, to, entry);
    this.resolve('bowled', 0);
    return true;
  }

  private resolve(outcome: Outcome, runs: number): void {
    const wicket = outcome === 'bowled' || outcome === 'caught';
    this.contactQuality ??= 'miss';
    this.history.push({ runs, wicket, quality: this.contactQuality, shot: this.shot, outcome });
    this.score += runs;
    this.wickets += Number(wicket);
    this.resultTick = this.tick;
    this.phase = 'result';
  }
}

let rapierWicket: Promise<WicketCast> | undefined;

/** Initialize WASM for the swept-wicket query before constructing the browser game. */
export async function createCricketGame(options: CricketOptions = {}): Promise<CricketGame> {
  rapierWicket ??= import('@dimforge/rapier3d-compat').then(async ({ init, Cuboid, Ray }) => {
    await init();
    const wicket = new Cuboid(WICKET_EXTENTS.x, WICKET_EXTENTS.y, WICKET_EXTENTS.z);
    const identity = { x: 0, y: 0, z: 0, w: 1 };
    return (from: Point, to: Point) => {
      const ray = new Ray(from, { x: to.x - from.x, y: to.y - from.y, z: to.z - from.z });
      const entry = wicket.castRay(ray, WICKET_CENTER, identity, 1, true);
      return entry >= 0 && entry <= 1 ? entry : null;
    };
  }).catch((error: unknown) => {
    rapierWicket = undefined;
    throw error;
  });
  return new CricketGame(options, await rapierWicket);
}
