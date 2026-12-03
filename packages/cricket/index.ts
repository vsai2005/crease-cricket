import {
  BALLS_PER_OVER, BATTING_CONTACT_PROGRESS, BOUNDARY_RADIUS, FIELDING, RELEASE_HEIGHT, RELEASE_TIME,
  RELEASE_Z, RESULT_DELAY, RULES, STEP, type Difficulty,
} from './config';
import {
  advanceBall, ballAt, castAnalyticWicket, copyPoint, createDelivery, measureLaunch, mixPoint, mixPointInto,
  resetBall, seededRandom, WICKET_CENTER, WICKET_EXTENTS, wicketInRange,
  type Ball, type Delivery, type DeliveryType, type LaunchAngles, type Point, type WicketCast,
} from './physics';
import { respond, sweepContact, batAt, type BallSample, type BatSample, type LiveQuality } from './livebat';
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
  batControl?: 'classic' | 'live';
  liveContact?: LiveContact | null;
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
  /**
   * 'classic': swing() with a shot label launches the ball (keyboard / legacy). 'live': the tracked bat is a kinematic
   * collider fed through batSample(); only real bat-ball contact strikes the ball.
   */
  batControl?: 'classic' | 'live';
  /** Live mode: widen the effective blade by this many metres (Easy-mode contact assistance, bounded). */
  assist?: number;
  /** Live mode: allow swing() as a fallback when the bat narrowly missed (Easy-mode shot assistance). */
  swingAssist?: boolean;
};

export type LiveContact = { time: number; point: Point; batSpeed: number; quality: LiveQuality; exitSpeed: number };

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
/** Live mode: how long an unstruck outcome waits for latency-compensated bat samples (s). */
const LIVE_GRACE = 0.2;
/** Live mode: recorded ball path kept for rewinding (s). */
const LIVE_HISTORY = 0.4;
/** Largest camera delay the engine will compensate (seconds). */
const MAX_INPUT_LAG = 0.5;
const RESULT_TICKS = (() => {
  let ticks = Math.ceil(RESULT_DELAY / STEP);
  while (ticks * STEP < RESULT_DELAY) ticks += 1;
  while (ticks > 0 && (ticks - 1) * STEP >= RESULT_DELAY) ticks -= 1;
  return ticks;
})();
const BOUNDARY_RADIUS_CHECK_SQ = (BOUNDARY_RADIUS - 1e-6) * (BOUNDARY_RADIUS - 1e-6);
const PICKUP_SPEED_CHECK_SQ = (FIELDING.pickupSpeed + 1e-6) * (FIELDING.pickupSpeed + 1e-6);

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
  private readonly deliveryBuffer: Delivery = {
    origin: { ...INITIAL_BALL },
    velocity: { ...STOPPED },
    speed: 0,
    contactTime: 0,
    lastContactTime: 0,
    lateWindow: 0,
    type: 'straight',
    swing: 0,
    pitchDeviation: 0,
  };
  private readonly strokeBuffer: Swing = {
    shot: 'straight',
    power: 0,
    inputTime: 0,
    timingError: 0,
    impactTime: 0,
    quality: 'miss',
  };
  private readonly stepFrom: Point = { ...INITIAL_BALL };
  private readonly bouncePoint: Point = { x: 0, y: 0, z: 0 };
  private readonly catchPoint: Point = { x: 0, y: 0, z: 0 };
  private readonly launchVelocityBuffer: Point = { x: 0, y: 0, z: 0 };
  private ball: Ball = ballAt(INITIAL_BALL, STOPPED);
  private readonly previousBall: Point = { ...INITIAL_BALL };
  private history: DeliveryResult[] = [];
  private score = 0;
  private wickets = 0;
  private shot: Shot = 'straight';
  private stroke: Swing | null = null;
  private contactQuality: ContactQuality | null = null;
  private readonly hitOrigin: Point = { ...INITIAL_BALL };
  private launchVelocity: Point | null = null;
  private readonly batControl: 'classic' | 'live';
  private readonly assist: number;
  private readonly swingAssist: boolean;
  private batSamples: BatSample[] = [];
  private ballHistory: BallSample[] = [];
  /** Live mode: an unstruck outcome waits LIVE_GRACE for late (latency-compensated) bat samples before resolving. */
  private pending: { outcome: Outcome; runs: number; t: number } | null = null;
  private liveContact: LiveContact | null = null;
  /** Optional shot label from the motion classifier, recorded with live hits for feedback only. */
  liveShot: Shot = 'straight';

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
    this.batControl = options.batControl === 'live' ? 'live' : 'classic';
    this.assist = Math.max(0, Math.min(0.2, options.assist ?? 0));
    this.swingAssist = options.swingAssist === true;
  }

  start(): void {
    if (this.phase !== 'ready') return;
    this.delivery = createDelivery(this.random, this.history.length, this.difficulty, this.deliveryBuffer);
    resetBall(
      this.ball,
      this.delivery.origin,
      this.delivery.velocity,
      this.delivery.swing,
      this.delivery.pitchDeviation,
    );
    copyPoint(this.previousBall, this.ball.position);
    this.tick = 0;
    this.remainder = 0;
    this.stroke = null;
    this.contactQuality = null;
    this.launchVelocity = null;
    this.shot = 'straight';
    this.ballHistory = [];
    this.pending = null;
    this.liveContact = null;
    this.phase = 'bowling';
  }

  update(dt: number): void {
    if (!Number.isFinite(dt) || dt <= 0 || !active(this.phase)) return;
    this.remainder += dt;
    while (this.remainder + EPSILON >= STEP && active(this.phase)) {
      if (this.phase === 'result') {
        const remainingTicks = this.resultTick + RESULT_TICKS - this.tick;
        if (remainingTicks > 0 && this.remainder > remainingTicks * STEP + 1e-9) {
          this.tick = this.resultTick + RESULT_TICKS;
          this.phase = this.history.length === BALLS_PER_OVER ? 'complete' : 'ready';
          break;
        }
      }
      this.remainder = Math.max(0, this.remainder - STEP);
      this.tick += 1;
      this.step();
    }
    if (!active(this.phase)) this.remainder = 0;
  }

  /**
   * @param lagSeconds how long ago the swing actually happened (camera capture-to-detection delay). The swing is dated back
   * by this much (capped at MAX_INPUT_LAG) so slow camera pipelines are not always late. Keyboard input passes 0.
   */
  swing(shot: Shot = 'straight', power = 0.74, lagSeconds = 0): boolean {
    const delivery = this.delivery;
    if (this.phase !== 'bowling' || !delivery || this.stroke) return false;
    if (this.batControl === 'live' && (!this.swingAssist || this.pending)) return false;
    if (!SHOTS.includes(shot) || !Number.isFinite(power)) return false;

    const lag = Number.isFinite(lagSeconds) ? Math.max(0, Math.min(MAX_INPUT_LAG, lagSeconds)) : 0;
    const inputTime = this.tick * STEP + this.remainder - lag;
    if (inputTime < RELEASE_TIME || inputTime >= delivery.lastContactTime) return false;

    const timingError = inputTime - delivery.contactTime;
    const quality = classifyTiming(timingError, RULES[this.difficulty].early, delivery.lateWindow);
    this.shot = shot;
    const stroke = this.strokeBuffer;
    stroke.shot = shot;
    stroke.power = Math.max(0, Math.min(1, power));
    stroke.inputTime = inputTime;
    stroke.timingError = timingError;
    stroke.quality = quality;
    stroke.impactTime = quality === 'miss' ? inputTime + 0.115 : Math.max(delivery.contactTime, inputTime);
    this.stroke = stroke;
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
    resetBall(this.ball, INITIAL_BALL, STOPPED);
    copyPoint(this.previousBall, INITIAL_BALL);
    this.history.length = 0;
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
      batControl: this.batControl,
      liveContact: this.liveContact ? { ...this.liveContact, point: { ...this.liveContact.point } } : null,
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
      if (this.tick - this.resultTick >= RESULT_TICKS) {
        this.phase = this.history.length === BALLS_PER_OVER ? 'complete' : 'ready';
      }
      return;
    }

    if (this.phase === 'flight') {
      copyPoint(this.previousBall, this.ball.position);
      this.advanceFlight(STEP, time);
    } else if (this.pending) {
      if (time - this.pending.t >= LIVE_GRACE) { const p = this.pending; this.pending = null; this.resolve(p.outcome, p.runs); }
    } else if (time > RELEASE_TIME) {
      copyPoint(this.previousBall, this.ball.position);
      this.advanceDelivery(Math.max(time - STEP, RELEASE_TIME), time);
      if (this.batControl === 'live' && this.phase === 'bowling') this.recordBall(time);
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
    if (beforeImpact > 0) {
      this.advanceUnstruckBall(beforeImpact);
      if (this.phase !== 'bowling') return;
    }

    const remaining = Math.max(0, to - Math.max(stroke.impactTime, from));
    if (!canReachBall(stroke.shot, this.ball.position, RULES[this.difficulty].reach)) {
      stroke.quality = 'miss';
      this.contactQuality = 'miss';
      if (remaining > 0) this.advanceUnstruckBall(remaining);
      return;
    }

    copyPoint(this.hitOrigin, this.ball.position);
    const timingWindow = stroke.timingError <= 0 ? RULES[this.difficulty].early : delivery.lateWindow;
    const velocity = strikeVelocity(
      stroke.shot,
      stroke.quality,
      stroke.power,
      stroke.timingError,
      this.handedness,
      timingWindow,
      this.launchVelocityBuffer,
    );
    this.launchVelocity = velocity;
    resetBall(this.ball, this.hitOrigin, velocity);
    this.contactQuality = stroke.quality;
    this.phase = 'flight';
    if (remaining > 0) this.advanceFlight(remaining, to);
  }

  private isStoppedOnGround(): boolean {
    if (!this.ball.grounded) return false;
    const vx = this.ball.velocity.x;
    const vz = this.ball.velocity.z;
    return vx * vx + vz * vz <= PICKUP_SPEED_CHECK_SQ && Math.hypot(vx, vz) <= FIELDING.pickupSpeed;
  }

  private advanceUnstruckBall(seconds: number): void {
    const from = copyPoint(this.stepFrom, this.ball.position);
    advanceBall(this.ball, seconds, true, this.bouncePoint);
    if (this.hitWicket(from, true)) return;

    if (this.ball.position.z >= FIELDING.deadBallZ || this.isStoppedOnGround()) {
      this.resolveUnstruck('dot', 0);
    }
  }

  private advanceFlight(seconds: number, time: number): void {
    const from = copyPoint(this.stepFrom, this.ball.position);
    const priorBounces = this.ball.bounces;
    const bounce = advanceBall(this.ball, seconds, false, this.bouncePoint);
    if (this.hitWicket(from)) return;

    const to = this.ball.position;
    if (this.contactQuality === 'edge' && priorBounces === 0 && from.z < FIELDING.keeperZ && to.z >= FIELDING.keeperZ) {
      const catchPoint = mixPointInto(this.catchPoint, from, to, (FIELDING.keeperZ - from.z) / (to.z - from.z));
      if (Math.abs(catchPoint.x) <= FIELDING.keeperReach &&
          catchPoint.y >= FIELDING.keeperHeight[0] && catchPoint.y <= FIELDING.keeperHeight[1]) {
        copyPoint(this.ball.position, catchPoint);
        this.resolve('caught', 0);
        return;
      }
    }

    const distSq = to.x * to.x + to.z * to.z;
    if (distSq >= BOUNDARY_RADIUS_CHECK_SQ && Math.hypot(to.x, to.z) >= BOUNDARY_RADIUS) {
      const airborne = priorBounces === 0 && (!bounce || Math.hypot(bounce.x, bounce.z) >= BOUNDARY_RADIUS);
      this.resolve(airborne ? 'six' : 'four', airborne ? 6 : 4);
      return;
    }

    if (this.isStoppedOnGround() || time - this.stroke!.impactTime >= FIELDING.maxFlightTime) {
      const distance = Math.hypot(to.x - this.hitOrigin.x, to.z - this.hitOrigin.z);
      let runs = 0;
      const runDistances = FIELDING.runDistances;
      for (let i = 0; i < runDistances.length; i += 1) {
        if (distance >= runDistances[i]) runs += 1;
      }
      this.resolve(runs === 0 ? 'dot' : 'runs', runs);
    }
  }

  private hitWicket(from: Point, unstruck = false): boolean {
    const to = this.ball.position;
    if (!wicketInRange(from, to)) return false;
    const entry = this.castWicket(from, to);
    if (entry === null) return false;

    mixPointInto(this.ball.position, from, to, entry);
    if (unstruck) this.resolveUnstruck('bowled', 0);
    else this.resolve('bowled', 0);
    return true;
  }

  /** Unstruck outcomes resolve at once in classic mode; in live mode they wait LIVE_GRACE for late bat samples. */
  private resolveUnstruck(outcome: Outcome, runs: number): void {
    if (this.batControl !== 'live') { this.resolve(outcome, runs); return; }
    this.pending = { outcome, runs, t: this.tick * STEP };
  }

  private recordBall(time: number): void {
    this.ballHistory.push({ t: time, position: { ...this.ball.position }, velocity: { ...this.ball.velocity } });
    while (this.ballHistory.length > 2 && time - this.ballHistory[0].t > LIVE_HISTORY) this.ballHistory.shift();
  }

  /**
   * Live mode: one tracked bat pose in world metres. `lagSeconds` is the camera capture-to-now delay; the sample is
   * placed at that past time and swept against the recorded ball path, so slow cameras are not always late.
   * Untrusted samples break the sweep (no contact can be created from them).
   */
  batSample(grip: Point, tip: Point, lagSeconds = 0, trusted = true): void {
    if (this.batControl !== 'live') return;
    const now = this.tick * STEP + this.remainder;
    const lag = Number.isFinite(lagSeconds) ? Math.max(0, Math.min(MAX_INPUT_LAG, lagSeconds)) : 0;
    const sample: BatSample = { t: now - lag, grip: { ...grip }, tip: { ...tip }, trusted };
    const prev = this.batSamples.at(-1);
    if (prev && sample.t <= prev.t) return; // duplicate / out-of-order
    this.batSamples.push(sample);
    if (this.batSamples.length > 16) this.batSamples.shift();
    if (!prev || this.phase !== 'bowling' || this.stroke || !this.delivery) return;
    const hit = sweepContact(prev, sample, this.ballHistory, this.assist);
    if (!hit || (this.pending && hit.t > this.pending.t)) return;
    this.applyLiveHit(hit, prev, sample);
  }

  private applyLiveHit(hit: ReturnType<typeof sweepContact> & object, a: BatSample, b: BatSample): void {
    const delivery = this.delivery!;
    const now = this.tick * STEP;
    let ballVel = this.ballHistory[0].velocity;
    for (const h of this.ballHistory) if (h.t <= hit.t) ballVel = h.velocity;
    const timing = classifyTiming(hit.t - delivery.contactTime, RULES[this.difficulty].early, delivery.lateWindow);
    const bat = batAt(a, b, hit.t);
    const { velocity, quality } = respond(hit, bat.grip, bat.tip, ballVel, this.random() * 2 - 1, timing === 'perfect' ? 'perfect' : 'good');
    const stroke = this.strokeBuffer;
    const batSpeed = Math.hypot(hit.batVelocity.x, hit.batVelocity.y, hit.batVelocity.z);
    stroke.shot = this.liveShot;
    stroke.power = Math.min(1, batSpeed / 20);
    stroke.inputTime = hit.t;
    stroke.timingError = hit.t - delivery.contactTime;
    stroke.quality = quality;
    stroke.impactTime = hit.t;
    this.stroke = stroke;
    this.shot = this.liveShot;
    this.pending = null;
    copyPoint(this.hitOrigin, hit.point);
    this.launchVelocity = { ...velocity };
    resetBall(this.ball, hit.point, velocity);
    this.contactQuality = quality;
    this.liveContact = { time: hit.t, point: { ...hit.point }, batSpeed, quality, exitSpeed: Math.hypot(velocity.x, velocity.y, velocity.z) };
    this.phase = 'flight';
    // Re-simulate from the (past) contact time up to now in normal steps.
    let t = hit.t;
    while (t + 1e-9 < now && this.phase === 'flight') { const dt = Math.min(STEP, now - t); t += dt; copyPoint(this.previousBall, this.ball.position); this.advanceFlight(dt, t); }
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
