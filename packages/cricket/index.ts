/**
 * CREASE cricket engine (Simulation V2). ONE authoritative fixed-step simulation (STEP = 1/120 s) of the ball, the
 * live bat, the fielding side and both batters; the cricket rules reducer (rules.ts) scores each completed delivery.
 * Rendering reads snapshots and never feeds back. Deterministic for a seed and an input schedule.
 *
 * Lifecycle (stage): runup -> delivery (ball released) -> in-play (contact or ball past the striker; fielding and
 * running) -> dead (boundary, wicket, ball settled with batters home) -> result (display, fielders return) -> ready.
 * GamePhase keeps the earlier coarse names for the UI: bowling = runup+delivery, flight = in-play, result = dead.
 */
import {
  BALLS_PER_OVER, BALL_RADIUS, BATTING_CONTACT_PROGRESS, SIDE_STEP, beyondRope, BOWLER_CREASE_Z, HEAD_HEIGHT, RELEASE_TIME,
  RESULT_DELAY, RULES, STEP, STRIKER_CREASE_Z, WAIST_HEIGHT, WICKET_HEIGHT, WICKET_WIDTH, WICKET_Z, WIDE_GUIDE_X,
  type Difficulty,
} from './config';
import { sweptRopeTouch, castAnalyticBowlerWicket, slerpQuat, SWING_CS_DEFAULT,
  advanceBall, ballAt, castAnalyticWicket, castBox, copyBall, copyPoint, createDelivery, mixPoint, predictFirstBounce, resetBall, sanitizeBall,
  WICKET_EXTENTS, wicketInRange,
  type Ball, type Point, type Quat,
} from './physics';
import { contactVerdict, missVerdict, type VerdictInfo } from './verdict';
import { classicImpact, footing, type ManualImpact, type SwingShape } from './stroke';
import { BatterConfidence } from './confidence';
import { canLeave, type BattingClip, type BattingFormat } from './manualStroke';
import { meetingAt, type Meeting, judgeTiming, MANUAL_WIND_UP_MS, predictArrival, settledEase, timingError, type Arrival, type ManualTiming } from './timing';
import { aiBat, AI_BATTERS, type AiBatterLevel, type AiDecision } from './aiBatter';
import { BAT_GEOMETRY, batAt, batBodyPose, closestOnBat, crossCheckContact, estimateFace, respond, sampleDir, sweepContact, type BatCcdDisagreement, type BallSample, type BatSample, type ContactRegion, type LiveHit, type LiveQuality } from './livebat';
import { BAT_BOX_LENGTH, initJolt, JoltWorld, type WicketEnd, type WicketPoses } from './jolt';
import { canReachBall, classifyTiming, PERFECT_TIMING_FRACTION, SHOTS, type ContactQuality, type Handedness, type Range, type Shot, type ShotProfile } from './shots';
import { atDifficulty, atPace, bowlerFor, bowlerSideX, bowlingTimeline, chooseDelivery, releasePoint, PACE_BANDS, shotSide, solveDelivery, steady, type BowlingTimeline, type PaceBand, type BallMemory, type BowlerProfile, type BowlRequest, type LengthKind, type SolvedDelivery, type Variation } from './bowling';
import { OUTFIELDS, PITCHES, type OutfieldKind, type PitchKind } from './surfaces';
import { ROPE_LEAP, oacMemory, oacVelocity, type OacMemory,
  attemptProbability, cloneFielders, makeField, moveFielder, planIntercept, predictBall, reachContact, relocate, solveThrow,
  timeToReach, type Fielder, type InterceptPlan, type PredictedSample,
} from './fielding';
import { FIELD_POSITIONS, type FieldPreset } from './fieldPositions';
import { BACKING_UP, backUp, creaseZ, inGround, makeRunners, restZ, stepRunner, timeToGround, type Runner } from './running';
import { decideLbw, padContact, padsFor, type LbwDecision } from './lbw';
import { atTheStumps, checkSeconds, closeLbw, computerAsks, DECISION_SECONDS, judgeLbw, OFFER_SECONDS, partnerSays, REFER, THINKS, track, umpireLbw, type Appeal, type Review } from './review';
import { applyDelivery, createInnings, type BatterLine, type DeliveryEvent, type Dismissal, type InningsState } from './rules';
import { isMatchState, type MatchState } from './matchState';

export {
  BALL_PHYSICS, BALL_RADIUS, BATTER_Z, BOUNDARY, BOWLER_Z, PITCH_LENGTH, RELEASE_TIME, ropeDistance, insideRope,
  STEP, WICKET_HEIGHT, WICKET_WIDTH, WICKET_Z, STRIKER_CREASE_Z, BOWLER_CREASE_Z,
} from './config';
export { advanceBall, ballAt, createDelivery, DELIVERY_TYPES, measureLaunch, seededRandom } from './physics';
export { SHOTS, SHOT_PROFILES, strikeVelocity } from './shots';
export { BAT_GEOMETRY } from './livebat';
export { verdictLabel, type BatVerdict, type VerdictInfo } from './verdict';
export type { Ball, Delivery, DeliveryType, Point, Quat } from './physics';
export type { SwingShape } from './stroke';
export type { AiBatterLevel, AiDecision } from './aiBatter';
export type { MatchState } from './matchState';
export { BOWL_LINES, bowlerLimit, bowlingAttack, type BowlLine, type BowlRequest } from './bowling';
export type { Difficulty, ContactQuality, Handedness, Range, Shot, ShotProfile };
export type { LaunchAngles } from './physics';
export type { ContactRegion, Variation, LengthKind, Dismissal, PitchKind, OutfieldKind, FieldPreset };

type ActivePhase = 'bowling' | 'flight' | 'result';
type RunningPhase = 'ready' | ActivePhase | 'complete';
export type GamePhase = RunningPhase | 'paused';
export type Stage = 'between' | 'runup' | 'delivery' | 'in-play' | 'dead' | 'result';
export type Outcome = 'bowled' | 'caught' | 'lbw' | 'run-out' | 'stumped' | 'hit-wicket' | 'dot' | 'runs' | 'four' | 'six';
export type PhysicsBackend = 'analytic' | 'jolt';

export type DeliveryResult = {
  runs: number;
  wicket: boolean;
  quality: ContactQuality;
  shot: Shot;
  outcome?: Outcome;
  extra?: 'wide' | 'no-ball' | 'bye' | 'leg-bye' | null;
  legal?: boolean;
  freeHit?: boolean;
  dismissal?: Dismissal | null;
  runsCompleted?: number;
  reason?: string;
  /** Where a struck ball went (wagon wheel): angle (deg, 0 = straight back past the bowler, + = off side for this
   * batter) and distance from the batter (m) where it was fielded / stopped / crossed the rope. null when not hit. */
  shotDir?: { angleDeg: number; distance: number } | null;
};

export type GameEventType =
  | 'release' | 'bounce' | 'bat' | 'pad' | 'catch' | 'drop' | 'collect' | 'misfield' | 'throw' | 'dive'
  | 'wicket-broken' | 'boundary' | 'run' | 'dismissal' | 'wide' | 'no-ball' | 'dead' | 'correction' | 'not-out'
  /** Batting verdict for the player (detail: BatVerdict, value: timing error in s when known). Emitted once per ball. */
  | 'verdict'
  /** Law 19.5: a catch at the rope parried back into the field (it can still be caught). */
  | 'parry'
  /** The third umpire is asked (detail: batting, fielding or umpire), or has answered (detail: the verdict, value 1 for out). */
  | 'review' | 'decision';
export interface GameEvent { t: number; type: GameEventType; fielder?: number; end?: 'striker' | 'bowler'; x?: number; y?: number; z?: number; detail?: string; value?: number }

export interface FielderView {
  id: number; position: Fielder['position']; role: Fielder['role']; x: number; z: number; vx: number; vz: number; facing: number;
  state: Fielder['state']; stateTime: number; hasBall: boolean; homeX: number; homeZ: number; targetX: number; targetZ: number; action: Fielder['lastAction'];
}
export interface RunnerView { id: number; x: number; z: number; v: number; state: Runner['state']; ground: number; target: Runner['target']; striker: boolean }
export interface ContactDetail {
  time: number; point: Point; surface: Point; normal: Point; face: Point; axis: Point; grip: Point; region: ContactRegion;
  batVelocity: Point; exitVelocity: Point; restitution: number; effectiveMass: number; batSpeed: number; exitSpeed: number; quality: LiveQuality;
}

export type OfficialDecision = 'NewBall'|'ShortRun'|'TV'|'Cancel'|'DeadBall';
export type GameSnapshot = {
  officialDecision?: OfficialDecision;
  phase: GamePhase;
  stage?: Stage;
  batControl?: 'classic' | 'live';
  liveContact?: LiveContact | null;
  time: number;
  contactTime: number;
  ball: Point;
  ballSpin?: Point;
  ballOrientation?: Quat;
  /** Physics plan step 6 (rendering only): the ball interpolated between the last two fixed ticks, and its
   * orientation slerped; one tick behind snapshot.ball, which stays the authoritative ball at `time`. */
  ballRender?: Point;
  ballOrientationRender?: Quat;
  ballHeld?: number;
  score: number;
  wickets: number;
  balls: number;
  target: number;
  /** Positions in the batting order of the batter on strike and of the other one. */
  atCrease?: readonly [number, number];
  history: DeliveryResult[];
  lastResult: DeliveryResult | null;
  shot: Shot;
  swingProgress: number;
  /** When and where the ball passes the bat (classic control), for the feet of the batter. */
  arrival?: Arrival | null;
  /** Where and when (world time) the ball will meet his pads if the bat does not get to it first. For drawing only: his legs go there. */
  padsAhead?: { x: number; y: number; z: number; t: number } | null;
  /** The stroke he is playing, for the picture: when it began, when it meets the ball, and where. */
  stroke?: { input: number; impact: number; quality: ContactQuality; clip: BattingClip; meet: Meeting } | null;
  manualBatting?: {
    arrival: Arrival | null;
    difficulty: Difficulty;
    offsetMs: number;
    leftBall?: boolean;
    clip?: BattingClip;
    timing?: ManualTiming;
    feedback?: 'green' | 'yellow' | 'red';
    confidence: number;
    canRun: boolean;
    advance: number;
    /** How far the striker has moved across from his guard (m, + = the screen's right), and whether that suited the stroke. */
    shift: number;
    footwork?: 'good' | 'poor';
  };
  deliverySpeed: number;
  /** This delivery's length and variation (commentary, bowling HUD). */
  deliveryInfo: { length: LengthKind; variation: Variation } | null;
  releaseTime?: number;
  /** Stage 5.1: current bowler and run-up timeline (animation/timing only; see bowling.ts bowlingTimeline). */
  bowling?: { bowler: string; style: BowlerProfile['style']; pace: PaceBand; timeline: BowlingTimeline; /** Bowler's name for each over, when they change. */ order?: readonly string[] };
  timingWindow?: number;
  lateTimingWindow?: number;
  contactQuality?: ContactQuality | null;
  timingError?: number;
  wicketHit?: boolean;
  wicketPoses?: WicketPoses;
  launchVelocity?: Point | null;
  fielders?: FielderView[];
  runners?: RunnerView[];
  events?: GameEvent[];
  delivery?: { bowler: string; variation: Variation; length: LengthKind; speedKmh: number; pitch: Point | null; release: Point; freeHit: boolean } | null;
  /** Predicted first bounce of the current delivery (diagnostics; null for a full toss or before release). */
  pitchPrediction?: Point | null;
  /** Pitch indicator marker to draw now (null = no marker). Visual aid only. */
  pitchMarker?: Point | null;
  calls?: string[];
  contact?: ContactDetail | null;
  lbw?: LbwDecision | null;
  /** A decision that is being looked at again (review.ts); with it the ball's path up to the pad or the bat. */
  review?: Review | null;
  track?: Point[];
  /** Reviews left to the batting and the fielding side; not there when the match is played without them. */
  reviewsLeft?: { batting: number; fielding: number };
  runsThisBall?: number;
  extras?: InningsState['extras'];
  strikerId?: number;
  batters?: InningsState['batters'];
  result?: InningsState['result'];
  /** Debug: recent physics bat samples (sample time, grip, toe) and the free-ball prediction used by fielders. */
  debug?: { bat: { t: number; grip: Point; tip: Point; trusted: boolean }[]; rejects?: Record<BatRejectReason, number>; path: Point[]; plans: { fielder: number; x: number; z: number; t: number; catchable: boolean; dive: boolean }[] };
  overs?: number;
  freeHit?: boolean;
  /** Batting verdict for the current delivery (null until the evidence is final). */
  verdict?: VerdictInfo | null;
};

/** Physics plan step 6: the longest frame the app's loop feeds the fixed-step engine (s); a longer frame (tab switch,
 * hitch) loses the rest. Applied by the render loop; headless callers may fast-forward with larger steps. */
export const MAX_FRAME_DT = 0.25;

/**
 * Physics plan step 7, Law 19: the boundary call for one step of a ball not held by a fielder.
 * - touched: the ball touched the rope or something beyond it (boards) this step; beyond: its centre is past the rope.
 * - airborne: hit by the bat and not landed or fielded since; firstLanding: the bat's hit has just landed for the first
 *   time; landed: it has landed at least once since the bat; overRope: it crossed the rope line in the air earlier.
 * Six: airborne when it touches the rope, or its first landing is beyond the rope (or on it). Four: it reaches the rope
 * after landing inside or being fielded. A hit over the rope line that comes back and lands inside is still in play.
 */
export function boundaryDecision(s: { touched: boolean; beyond: boolean; overRope: boolean; airborne: boolean; firstLanding: boolean; landed: boolean }): { award: 0 | 4 | 6; overRope: boolean } {
  if (s.touched) return { award: s.airborne || (s.overRope && s.firstLanding) ? 6 : 4, overRope: false };
  if (s.overRope) {
    if (!s.landed) return { award: 0, overRope: true };
    return s.beyond ? { award: 6, overRope: false } : { award: 0, overRope: false };
  }
  if (s.beyond) return s.airborne ? { award: 0, overRope: true } : { award: 4, overRope: false };
  return { award: 0, overRope: false };
}

/** Physics plan step 8: seconds before a planned catch at which OAC steering hands over to the exact intercept. */
export const OAC_HANDOVER = 1.3;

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
  manualBatting?: { format?: BattingFormat; inputOffsetMs?: number };
  /** Live mode: widen the effective bat by this many metres (Easy-mode contact assistance, bounded). */
  assist?: number;
  /** Live mode: allow swing() as a fallback when the bat narrowly missed (Easy-mode shot assistance). Playability V4
   * "swing to hit": the camera's recognised swing strikes the ball by its timing, like keyboard play. */
  swingAssist?: boolean;
  /** Camera Beginner (Playability V4): a recognised swing from AUTO_HIT.early before the ball's arrival until
   * AUTO_HIT.late after it always connects ("coyote time" for swings); timing only sets the quality and power, and the
   * reach check is skipped (the bat meets the ball wherever the player stands). Needs swingAssist. */
  autoHit?: boolean;
  /** Round 3 player bowling: an AI batter at this level bats (classic strokes through the same physics). */
  aiBatter?: AiBatterLevel;
  /** Pace band a pace bowler starts at (overrides readablePace); the pace ladder climbs from it. */
  startPace?: PaceBand;
  /** Scale of the early / late timing windows (camera play: pose timing is quantised to ~100 ms frames). Default 1. */
  timingScale?: number;
  overs?: number;
  wickets?: number;
  /** Decision reviews (review.ts): how many each side may lose. Without it the umpire is always right and nobody asks. */
  reviews?: number;
  bowler?: string;
  /** Who bowls each over (ids in bowling.ts, see bowlingAttack). Without it `bowler` bowls every over. */
  attack?: readonly string[];
  pitch?: PitchKind;
  outfield?: OutfieldKind;
  fieldPreset?: FieldPreset | 'auto';
  /** Automatic running (default true). When false, runs only start on callRun('run'). */
  autoRun?: boolean;
  /** Legacy generator for deliveries (tests and keyboard baseline). Default false: physics bowling AI. */
  legacyDeliveries?: boolean;
  /** Ball pitch indicator (visual aid only; default true). Never changes the ball, scoring or random state. */
  pitchIndicator?: boolean;
  /** Readable pace (Easy camera mode): pace bowlers use the gentle speed band. In an attack the spinners do too; a
   * spinner bowling every over keeps their own speeds. Physics, line, length and variations are unchanged; only the
   * planned release speed range differs. */
  readablePace?: boolean;
  /** Bowler run-up (default 'natural'). 'none' keeps the pre-5.1 timeline (release RELEASE_TIME after start). */
  runup?: 'natural' | 'none';
  /** Wind (m/s, world x / z; default calm). Drag, swing and Magnus act on the ball's velocity relative to the air. */
  wind?: { x: number; z: number };
};

/** The pitch marker is shown only for a first bounce in front of this z (m): a ball reaching it unpitched is an
 * incoming full toss at the batter, so no marker. The striker's stumps are at WICKET_Z; the batter stands ~9.2-9.6. */
export const PITCH_MARKER_MAX_Z = WICKET_Z - 0.25;

export type LiveContact = { time: number; point: Point; batSpeed: number; quality: LiveQuality; exitSpeed: number; region?: ContactRegion };

type Swing = { shot: Shot; power: number; /** Physics V2: the measured swing (overrides the shot template). */ shape?: SwingShape; inputTime: number; timingError: number; impactTime: number; quality: ContactQuality; /** Timed but the ball was out of the stroke's reach (wide / too high): not a timing miss. */ outOfReach?: boolean;
  manual?: ManualImpact & { clip: BattingClip }; topEdge?: boolean; /** Where he meets it: worked out once, before the impact. */ meet?: Meeting };

const DEFAULT_SEED = 0x43524541;
const FOLLOW_THROUGH = 0.43;
const EPSILON = 1e-10;
/** Live mode: how long an unstruck outcome waits for latency-compensated bat samples (s). */
const LIVE_GRACE = 0.2;
const SWING_REPORT_GRACE = 0.45;
/** Wagon-wheel direction of a struck ball from where it was hit to where it ended up (round 3 presentation). */
export function shotDirOf(from: Point, to: Point, hand: 1 | -1): { angleDeg: number; distance: number } {
  const dx = to.x - from.x, dz = to.z - from.z;
  // Rounded (0.1 deg / 0.1 m): display data, and frame-schedule rounding noise must not make histories differ.
  const r1 = (v: number) => Math.round(v * 10) / 10;
  return { angleDeg: r1(Math.atan2(dx * hand, -dz) * 180 / Math.PI), distance: r1(Math.hypot(dx, dz)) };
}
/** A ball on its way to a fielder is taken this far in front of him (m). */
const HANDS_REACH = 0.5;
/** How far a charging striker advances down the pitch (m). */
export const CHARGE_M = 1.4;
/** Having hit the ball he stays there for the follow-through before he walks back (s). */
const CHARGE_FINISH = 0.9;
/** A fielder's time from the ball reaching the hands to the throw leaving (collect + prepare), as played out. */
const gatherDuration = (f: Fielder) => f.state === 'slide' ? 0.4 : 0.25;
const gatherToThrow = (f: Fielder) => gatherDuration(f) + 0.35 + (1 - f.params.throwAccuracy) * 0.4;
const WALK_IN_SPEED = 1.6;
/** The keeper (m behind the stumps): up to them for a spinner, whose ball is at his ankles 4 m back, and further back the
 * faster the bowler. A fast ball is still knee-high at 11.5 m; edges off pace first bounce a median 12.8 m behind the stumps, so
 * a keeper at 14 m let most of them fall short. The slow bands of Practice were at 2.5 m, which looked the same as for spin. */
const KEEPER_UP = .75;
const KEEPER_BACK: Record<PaceBand, number> = { crawl: 4, gentle: 4.5, slow: 5, medium: 8, 'fast-medium': 10, fast: 11.5 };
export const SPLIT_STEP_SECONDS = 0.25;
/** A measured swing shape only if every number is usable (it comes from sensors). */
const validShape = (s?: SwingShape): SwingShape | undefined =>
  s && [s.angleDeg, s.elevDeg, s.speed].every(Number.isFinite) && s.speed >= 0 ? { angleDeg: s.angleDeg, elevDeg: s.elevDeg, speed: s.speed } : undefined;
/** Beginner auto-hit window (s) around the ball's arrival at the bat. */
export const AUTO_HIT = { early: 0.6, late: 0.4 } as const;
/** Why the last swing() did not become a stroke (camera feedback: "too early", "too late"...). */
export type SwingReject = 'early' | 'late' | 'busy' | 'off';
/** Live mode: recorded ball path kept for rewinding (s). */
const LIVE_HISTORY = 0.6;
/** Largest camera delay the engine will compensate (seconds). Older samples are rejected. */
const MAX_INPUT_LAG = 0.5;
/** Fastest believable chord between two bat poses (m/s, grip or toe): elite bat-tip speeds are ~35-40 m/s. */
export const MAX_CHORD_SPEED = 55;
/** Largest believable grip (hands) acceleration (m/s^2): hands in a hard swing peak ~100-200 (the bat tip more, from
 * rotation); tracking noise at 30 poses/s adds ~20-40. A one-frame jump of 0.6 m onto the ball line from rest is ~545. */
export const MAX_GRIP_ACCEL = 450;
/** Longest interval between two bat samples that may be swept for contact (s). Tracking LOSS is marked explicitly
 * (batLost(): an untrusted sample breaks the sweep), so this only catches pathological inference stalls. Real pose
 * intervals on the dev laptop: median 107-173 ms, p95 up to 532 ms, max 705 ms; a 0.3 s cap would have blocked
 * 3-18 % of genuine intervals. Not an Easy-mode allowance. */
export const MAX_SWEEP_GAP = 0.6;
/** Blur bridge (Playability V4): one lost frame is swept across when the bat was swinging (tip >= minSpeed m/s) and
 * keeps going the same way (cosine >= minCos) within maxGap s between the trusted samples around it. Two lost frames,
 * a bat at rest or a change of direction still break the sweep. */
export const BLUR_BRIDGE = { maxGap: 0.26, minSpeed: 1.5, minCos: 0.5 } as const;
export type BatRejectReason = 'untrusted' | 'stale' | 'gap' | 'lost' | 'before-release' | 'out-of-order' | 'implausible';
const PLAN_INTERVAL = 1 / 15;
const MAX_PLAY_SECONDS = 40;
const WICKET_ENDS = ['striker', 'bowler'] as const;
type WicketImpact = 'bowled' | 'ball' | 'unfielded';
const BOWLER_WICKET_CENTER = { x: 0, y: WICKET_HEIGHT / 2, z: -WICKET_Z };
const RESULT_MAX = 6;

function active(phase: GamePhase): phase is ActivePhase {
  return phase === 'bowling' || phase === 'flight' || phase === 'result';
}

/** Seeded generator with an inspectable state (needed for rewind). Same mixer as physics.seededRandom. */
class Rng {
  constructor(public state: number) {}
  next(): number {
    this.state = (this.state + 0x6d2b79f5) | 0;
    let m = Math.imul(this.state ^ (this.state >>> 15), this.state | 1);
    m ^= m + Math.imul(m ^ (m >>> 7), m | 61);
    return ((m ^ (m >>> 14)) >>> 0) / 4294967296;
  }
}

interface ThrowInfo { thrower: number; end: 'striker' | 'bowler'; receiver: number; direct: boolean; t: number; /** Thrown to a relay fielder, not to the stumps. */ relay?: boolean }

/** Everything that changes during a delivery; cloned for rewind checkpoints. */
interface World {
  tick: number;
  stage: Stage;
  ball: Ball;
  prevBall: Point;
  /** Physics plan step 6: the ball's orientation at the previous tick (render interpolation slerps from it). */
  prevOrientation: Quat;
  /** Physics plan step 7: a hit crossed the rope line in the air and has not landed yet (Law 19: the six is decided
   * where it first lands, or when it touches the rope). */
  overRope: boolean;
  /** Physics plan step 8: OAC gaze memory per fielder chasing a skier. */
  oac: Record<number, OacMemory>;
  /** Fielder holding the ball, -1 none, -2 the bowler's hand during the run-up. */
  held: number;
  fielders: Fielder[];
  runners: [Runner, Runner];
  rng: number;
  batTouched: boolean;
  bodyTouched: boolean;
  fielderTouched: boolean;
  bouncesAtBat: number;
  /** A fielder has had the ball in hand since the bat (a throw resets the ball's bounce count, so this is what ends
   * the catch chance for a ball that never bounced: a throw taken on the full is not a catch). */
  possessed: boolean;
  contactT: number;
  passedT: number;
  releasedT: number;
  wide: boolean;
  noBall: boolean;
  calls: string[];
  pitchPoint: Point | null;
  /** Predicted first bounce, computed once at release from the real ball state (null: full toss / no prediction). */
  pitchPrediction: Point | null;
  lbw: LbwDecision | null;
  dismissal: { kind: Dismissal; runner: 0 | 1; end: 'striker' | 'bowler'; reason: string } | null;
  appeal: Appeal | null;
  review: Review | null;
  /** The computer has made up its mind to ask. */
  asks: boolean;
  /** Nothing (more) to look at: the ball can be scored. */
  reviewed: boolean;
  track: Point[];
  boundary: 0 | 4 | 6;
  shortRuns?: number;
  interrupted?: boolean;
  revoked?: boolean;
  runsCompleted: number;
  runActive: boolean;
  runDecisionT: number;
  /** Next in-run reassessment time. */
  runCheckT: number;
  /** Law 19.7: the batters had crossed on a run in progress when the boundary was scored. */
  crossedAtBoundary: boolean;
  /** Law 19.8: runs completed at the instant of the last throw plus the run in progress if crossed then; null once a
   * fielder holds the ball again (a boundary is an overthrow only if it came from that throw). */
  throwRuns: number | null;
  runsDeclined: boolean;
  throwInfo: ThrowInfo | null;
  /** The run in progress was turned back (it must not count when the batters are home again). */
  runReturned: boolean;
  broken: { striker: boolean; bowler: boolean };
  wicketImpacts: Partial<Record<WicketEnd, WicketImpact>>;
  deadT: number;
  deadReason: string;
  primary: number;
  primaryT: number;
  secondary: number;
  nextPlanT: number;
  heldSinceT: number;
  events: GameEvent[];
  strikerBody: { x: number; z: number };
  stroke: Swing | null;
  manualArrival: Arrival | null;
  manualLeave: boolean;
  contactQuality: ContactQuality | null;
  shot: Shot;
  launchVelocity: Point | null;
  liveContact: LiveContact | null;
  contact: ContactDetail | null;
  hitOrigin: Point;
  strokeAttempted: boolean;
  creaseChecked: boolean;
  keeperCollectedT: number;
  verdict: VerdictInfo | null;
  /** Classic swing that came after the last possible contact (verdict only; never a stroke for the rules). */
  lateSwing: number | null;
}

function cloneWorld(w: World): World {
  const ball = ballAt(w.ball.position, w.ball.velocity);
  copyBall(ball, w.ball);
  return {
    ...w,
    ball,
    prevBall: { ...w.prevBall },
    prevOrientation: { ...w.prevOrientation },
    oac: Object.fromEntries(Object.entries(w.oac).map(([k, m]) => [k, { t: [...m.t], tan: [...m.tan], bearing: [...m.bearing] }])),
    fielders: cloneFielders(w.fielders),
    runners: [{ ...w.runners[0] }, { ...w.runners[1] }],
    calls: [...w.calls],
    pitchPoint: w.pitchPoint ? { ...w.pitchPoint } : null,
    pitchPrediction: w.pitchPrediction ? { ...w.pitchPrediction } : null,
    broken: { ...w.broken },
    wicketImpacts: { ...w.wicketImpacts },
    events: [...w.events],
    strikerBody: { ...w.strikerBody },
    stroke: w.stroke ? { ...w.stroke } : null,
    launchVelocity: w.launchVelocity ? { ...w.launchVelocity } : null,
    hitOrigin: { ...w.hitOrigin },
    throwInfo: w.throwInfo ? { ...w.throwInfo } : null,
    dismissal: w.dismissal ? { ...w.dismissal } : null,
    track: [...w.track],
    verdict: w.verdict ? { ...w.verdict } : null,
  };
}

/** `CricketGame` owns the innings. Call `start()` for each delivery and `update()` with elapsed seconds. */
export class CricketGame {
  readonly physicsBackend: PhysicsBackend;
  private readonly seed: number;
  private readonly difficulty: Difficulty;
  private readonly target: number;
  private readonly handedness: Handedness;
  private readonly hand: 1 | -1;
  private jolt?: JoltWorld;
  private joltBatPose: ReturnType<typeof batBodyPose> | null = null;
  private readonly joltCheckpoints = new Map<World, NonNullable<ReturnType<JoltWorld['save']>>>();
  private readonly batControl: 'classic' | 'live';
  private readonly assist: number;
  private readonly swingAssist: boolean;
  private readonly timingScale: number;
  /** Diagnostics (tests / labs only): when set, every fielding attempt is appended. */
  static attemptLog: { catching: boolean; throw: boolean; p: number; ok: boolean; dive: boolean; stretch: number; speed: number; height: number; role: string; position: string }[] & { batContacts?: BatCcdDisagreement[] } | null = null;
  private readonly autoHit: boolean;
  private readonly aiBatter: AiBatterLevel | null;
  private readonly reviews: number;
  private reviewsLeft = { batting: 0, fielding: 0 };
  /** The AI batter's decision for the current delivery (decided at release). */
  private aiPlan: AiDecision | null = null;
  /** Player bowling: the next delivery's requested length / line / variation (used once). */
  private bowlRequest: BowlRequest | null = null;
  /** The AI batter's decision for the last delivery (for the bowling HUD / tests). */
  lastAiDecision: AiDecision | null = null;
  /** Engine time the ball reached the pads this delivery (kept across replays), or -1. */
  private padT = -1;
  /** Held by the player: move across to the screen's left (-1) or right (1). */
  private sideWay = 0;
  /** The striker charged down the pitch this delivery (round 3 footwork). */
  private charged = false;
  private readonly battingConfidence = new BatterConfidence();
  /** The last swing() refused this delivery and how far from the ball's arrival it was (s); reset each delivery. */
  swingReject: { reason: SwingReject; timing: number | null } | null = null;
  private get earlyWin() { return RULES[this.difficulty].early * this.timingScale; }
  private get lateWin() { return RULES[this.difficulty].late * this.timingScale; }
  /** How long an unstruck ball waits for late input before the miss is decided. Swing to hit: a camera swing is
   * reported after its follow-through plus inference (~0.3-0.4 s after its peak), so it waits longer. */
  private get graceWin() { return this.batControl === 'live' && this.swingAssist ? (this.autoHit ? AUTO_HIT.late + SWING_REPORT_GRACE : SWING_REPORT_GRACE) : LIVE_GRACE; }
  /** Replay history (s): Beginner's coyote-time swings strike up to ~0.9 s in the past. */
  private get historyWin() { return this.autoHit ? 1.2 : LIVE_HISTORY; }
  private autoRun: boolean;
  private readonly wind: Point;
  private readonly legacy: boolean;
  private readonly options: CricketOptions;
  /** This over's bowler, and the same bowler before the pace ladder (giveBall). */
  private bowler!: BowlerProfile;
  private ownBowler!: BowlerProfile;
  private readonly bowlers?: readonly string[];
  /** Pace band the pace ladder steps up from, never below (null: the bowler's own speeds). */
  private basePace: PaceBand | null = null;
  private paceStep = 0;
  /** Run-up / action timeline of the current bowler; `releaseT` is this delivery's release time (s from start()). */
  private timeline!: BowlingTimeline;
  private releaseT = RELEASE_TIME;
  private pitchKind: PitchKind;
  private outfieldKind: OutfieldKind;
  private deliveryRng: Rng;
  /** deliveryRng before the ball now being bowled was chosen (save). */
  private rngBefore = 0;
  private phase: GamePhase = 'ready';
  private pausedPhase: RunningPhase = 'ready';
  private remainder = 0;
  private resultClock = 0;
  private innings: InningsState;
  private history: DeliveryResult[] = [];
  private memory: BallMemory[] = [];
  private delivery: (SolvedDelivery & { legacySwing?: number; legacyPitchDeviation?: number }) | null = null;
  private world: World;
  private checkpoints: World[] = [];
  private batSamples: BatSample[] = [];
  private batSource: 'camera' | 'phone' = 'camera';

  /** Calibration changes the coordinate frame. No collision segment spans that boundary. */
  resetBatSweep(): void {
    this.batSamples = [];
    this.pendingLost = null;
  }
  /**
   * Game seconds per real second right now (app slow motion, Playability V4 Beginner: 0.5 near the bat). A player's
   * real movement then spans fewer game seconds, so it looks faster: the implausible-movement limits scale with it
   * (speed / k, acceleration / k^2), or real swings in slow motion would be rejected as tracking jumps.
   */
  inputTimeScale = 1;
  /** A processed camera frame without a usable bat, not yet settled (batLost / settleLost). */
  private pendingLost: { t: number; count: number; counted: boolean } | null = null;
  /** Lost frames bridged inside a continuing swing (diagnostics). */
  bridged = 0;
  private ballHistory: BallSample[] = [];
  private predicted: PredictedSample[] = [];
  private plans: InterceptPlan[] = [];
  private readonly scratch: Ball = ballAt({ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 0 });
  private readonly throwScratch: Ball = ballAt({ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 0 });
  /** Beyond this distance from the stumps (m) a throw goes through a relay fielder. */
  static readonly RELAY_DIST = 45;
  private readonly scratch2: Ball = ballAt({ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 0 });
  private manualRun: 'run' | 'stop' | null = null;
  private displayOffset: Point = { x: 0, y: 0, z: 0 };
  private deliveryCount = 0;
  /** Optional shot label from the motion classifier, recorded with live hits for feedback only. */
  liveShot: Shot = 'straight';
  /** Bat samples rejected for contact during the current delivery, by reason (tracking loss vs a genuine miss). */
  private rejects: Record<BatRejectReason, number> = { untrusted: 0, stale: 0, gap: 0, lost: 0, 'before-release': 0, 'out-of-order': 0, implausible: 0 };
  /** Pitch indicator on/off (visual aid only). Takes effect from the next release. */
  pitchIndicator: boolean;
  private readonly predictBall = ballAt({ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 0 });

  constructor(options: CricketOptions = {}, jolt?: JoltWorld) {
    this.options = options;
    const seed = options.seed ?? DEFAULT_SEED;
    this.seed = Number.isFinite(seed) ? seed | 0 : DEFAULT_SEED;
    this.difficulty = options.difficulty === 'practice' || options.difficulty === 'pro' ? options.difficulty : 'club';
    const target = options.target ?? RULES[this.difficulty].target;
    this.target = Number.isFinite(target) ? Math.max(0, Math.trunc(target)) : RULES[this.difficulty].target;
    this.handedness = options.handedness === 'left' ? 'left' : 'right';
    this.hand = this.handedness === 'left' ? -1 : 1;
    this.jolt = jolt;
    this.physicsBackend = jolt ? 'jolt' : 'analytic';
    this.batControl = options.batControl === 'live' ? 'live' : 'classic';
    this.assist = Math.max(0, Math.min(0.2, options.assist ?? 0));
    this.swingAssist = options.swingAssist === true;
    this.autoHit = options.autoHit === true && options.swingAssist === true;
    this.aiBatter = options.aiBatter && AI_BATTERS[options.aiBatter] ? options.aiBatter : null;
    this.reviews = Math.max(0, Math.trunc(options.reviews ?? 0));
    this.reviewsLeft = { batting: this.reviews, fielding: this.reviews };
    this.timingScale = Number.isFinite(options.timingScale) ? Math.max(0.5, Math.min(2.5, options.timingScale!)) : 1;
    this.autoRun = options.autoRun !== false;
    this.wind = { x: options.wind?.x ?? 0, y: 0, z: options.wind?.z ?? 0 };
    this.legacy = options.legacyDeliveries === true;
    this.pitchIndicator = options.pitchIndicator !== false;
    this.innings = this.newInnings();
    const attack = options.attack;
    if (attack?.length) this.bowlers = Array.from({ length: this.innings.config.overs }, (_, over) => bowlerFor(this.difficulty, attack[over % attack.length]).name);
    this.giveBall();
    this.releaseT = this.legacy ? RELEASE_TIME : this.timeline.release;
    // One pitch for the match, whoever bowls.
    this.pitchKind = options.pitch && PITCHES[options.pitch] ? options.pitch : attack?.length || this.bowler.style === 'pace' ? 'flat' : 'dry';
    this.outfieldKind = options.outfield && OUTFIELDS[options.outfield] ? options.outfield : 'standard';
    this.deliveryRng = new Rng(this.seed);
    this.world = this.freshWorld();
  }

  /** Hand the ball to this over's bowler: the next one of the attack, or the match's only bowler. */
  private giveBall(): void {
    const { attack, bowler, startPace, readablePace, runup } = this.options, rotate = !!attack?.length;
    let own = bowlerFor(this.difficulty, rotate ? attack[Math.floor(this.innings.legalBalls / BALLS_PER_OVER) % attack.length] : bowler);
    if (rotate) {
      own = atDifficulty(own, this.difficulty);
      if (this.difficulty === 'practice' || startPace || readablePace) own = steady(own);
    }
    this.timeline = runup === 'none'
      ? { runup: 0, action: RELEASE_TIME, release: RELEASE_TIME, runupDistance: 0, actionDistance: 0, topSpeed: 0, walkBack: 0 }
      : bowlingTimeline(own);
    this.ownBowler = own;
    // Playability V4: camera Easy always starts at the gentle pace (the pace ladder, setPaceStep, climbs from there).
    this.basePace = own.style !== 'pace' && !rotate ? null
      : startPace && PACE_BANDS[startPace] ? startPace : readablePace ? 'gentle' : own.style === 'pace' || own.speed ? own.pace : null;
    this.setPaceStep(this.paceStep);
  }

  private newInnings(): InningsState {
    return createInnings({ overs: Math.max(1, Math.trunc(this.options.overs ?? 1)), wickets: Math.max(1, Math.trunc(this.options.wickets ?? 10)), target: this.target > 0 ? this.target : null });
  }

  private keeperDistance(): number {
    return this.bowler.style === 'pace' ? KEEPER_BACK[this.bowler.pace] : KEEPER_UP;
  }

  private presetFor(): FieldPreset {
    const spin = this.bowler.style !== 'pace', p = this.options.fieldPreset;
    const limited = this.innings.config.overs > 1;
    if (this.fieldChoice) return limited && spin && this.fieldChoice === 'defend' ? 'spin-spread' : `${spin ? 'spin' : 'pace'}-${this.fieldChoice}`;
    if (p && p !== 'auto') return p;
    const ballsLeft = this.innings.config.overs * this.innings.config.ballsPerOver - this.innings.legalBalls;
    const need = this.target > 0 ? this.target - this.innings.runs : 0;
    if (limited) {
      // As in a T20: the first three tenths of the innings with two men out, then five men out; at the end, or after a
      // six, the men on the rope go where lofted shots land.
      const gone = 1 - ballsLeft / (this.innings.config.overs * this.innings.config.ballsPerOver);
      if (gone < 0.3) return spin ? 'spin-powerplay' : 'pace-powerplay';
      if (spin) return 'spin-spread';
      return gone > 0.8 || this.memory.slice(-6).some(m => m.runs >= 6) ? 'death-overs' : 'pace-defend';
    }
    if (!spin && this.target > 0 && ballsLeft <= 3 && need > ballsLeft) return 'death-overs';
    const scoring = this.memory.slice(-4).reduce((s, m) => s + m.runs, 0) >= 7;
    // Hit for six recently: deep fielders down the ground and on the leg side (long-on, long-off, deep midwicket / deep
    // square), where lofted shots land; a mistimed loft can then be caught on the rope instead of dropping into space.
    const cleared = this.memory.slice(-6).some(m => m.runs >= 6);
    if (cleared) return spin ? 'spin-defend' : 'death-overs';
    if (spin) return scoring ? 'spin-defend' : 'spin-attack';
    return scoring ? 'pace-defend' : 'pace-attack';
  }

  private freshWorld(): World {
    const fielders = makeField(this.presetFor(), this.handedness, this.keeperDistance(), bowlerSideX(this.bowler), this.difficulty === 'practice' ? 'club' : this.difficulty === 'pro' ? 'pro' : 'good');
    for (const f of fielders) { this.sendToSpot(f); f.x = f.targetX; f.z = f.targetZ; }
    const release = this.bowlerRelease();
    return {
      tick: 0, stage: 'between', ball: Object.assign(ballAt(release, { x: 0, y: 0, z: 0 }), { wind: { ...this.wind } }), prevBall: { ...release }, prevOrientation: { x: 0, y: 0, z: 0, w: 1 }, overRope: false, oac: {}, held: -2,
      fielders, runners: makeRunners(this.handedness, bowlerSideX(this.bowler)),
      // Fielding luck (catches, throws, run calls) is new for each ball. It used to restart from the same number, so one
      // match dropped nearly every catch and the next held them all.
      rng: ((this.seed ^ 0x5f3759df) + Math.imul(this.deliveryCount, 0x9e3779b9)) | 0,
      batTouched: false, bodyTouched: false, fielderTouched: false, bouncesAtBat: 0, possessed: false, contactT: -1, passedT: -1, releasedT: -1,
      wide: false, noBall: false, calls: [], pitchPoint: null, pitchPrediction: null, lbw: null, dismissal: null, appeal: null, review: null, asks: false, reviewed: false, track: [], boundary: 0,
      runsCompleted: 0, runActive: false, runDecisionT: 0, runCheckT: 0, crossedAtBoundary: false, throwRuns: null, runsDeclined: false, throwInfo: null, runReturned: false,
      broken: { striker: false, bowler: false }, wicketImpacts: {}, deadT: -1, deadReason: '', primary: -1, primaryT: Infinity, secondary: -1,
      nextPlanT: 0, heldSinceT: -1, events: [], strikerBody: { x: -0.65 * this.hand, z: 9.5 },
      stroke: null, manualArrival: null, manualLeave: false, contactQuality: null, shot: 'straight', launchVelocity: null, liveContact: null, contact: null,
      hitOrigin: { ...release }, strokeAttempted: false, creaseChecked: false, keeperCollectedT: -1,
      verdict: null, lateSwing: null,
    };
  }

  /**
   * Where a fielder waits for the ball. Ring and outer fielders used to start at home and walk 3-6 m in with every
   * bowler, then back: the whole field moved on every ball. They now wait at the end of that walk.
   */
  private waitingSpot(f: Fielder): { x: number; z: number } {
    if (f.role !== 'fielder' || FIELD_POSITIONS[f.position].ring === 'close') return { x: f.homeX, z: f.homeZ };
    const release = this.legacy ? RELEASE_TIME : this.timeline.release;
    const dz = f.homeZ - WICKET_Z, scale = Math.max(2.5, Math.min(3.5, (release - 0.3) * WALK_IN_SPEED)) / Math.hypot(f.homeX, dz);
    return { x: f.homeX * (1 - scale), z: f.homeZ - dz * scale };
  }

  private sendToSpot(f: Fielder): void {
    const spot = this.waitingSpot(f);
    f.targetX = spot.x; f.targetZ = spot.z; f.runThrough = false;
  }

  private bowlerRelease(): Point {
    return this.legacy ? { x: -0.2, y: 1.95, z: -9.9 } : releasePoint(this.bowler);
  }

  /** Strike-rotation aware striker hand: the rules reducer tracks ids; handedness is per game (both batters alike). */
  start(): void {
    if (this.phase !== 'ready') return;
    const ballsLeft = this.innings.config.overs * this.innings.config.ballsPerOver - this.innings.legalBalls;
    const wear = Math.min(1, (this.innings.legalBalls + 6 * (this.deliveryCount > 30 ? 1 : 0)) / 60);
    const pitch = PITCHES[this.pitchKind], outfield = OUTFIELDS[this.outfieldKind];
    const w = this.freshWorld();
    // Keep the same fielders (they walked to this plan's spots during the result phase, see finishDelivery). relocate()
    // is idempotent for an unchanged plan and resets every target to home, so nobody walks toward a stale target.
    // Anyone not yet there keeps walking (never placed): they normally arrive during the result phase or 'ready'.
    if (this.world.fielders.length === w.fielders.length) {
      relocate(this.world.fielders, this.presetFor(), this.handedness, this.keeperDistance(), bowlerSideX(this.bowler));
      w.fielders = this.world.fielders.map(f => {
        return { ...f, hasBall: false, targetX: f.homeX, targetZ: f.homeZ, runThrough: false, state: f.role === 'keeper' ? 'keep' : f.role === 'bowler' ? 'bowl' : 'ready', stateTime: 0, lastAction: '' };
      });
    }
    this.rngBefore = this.deliveryRng.state;
    const plan = chooseDelivery({
      hand: this.handedness, difficulty: this.difficulty, bowler: this.bowler, history: this.memory, score: this.innings.runs,
      wickets: this.innings.wickets, ballsRemaining: ballsLeft, target: this.target > 0 ? this.target : null, wear, pitchKind: this.pitchKind,
      request: this.bowlRequest,
    }, () => this.deliveryRng.next());
    this.bowlRequest = null;
    let roughSeed = (this.seed * 31 + this.deliveryCount * 7919) | 0 || 1;
    if (this.legacy) {
      // Legacy V1 generator (classic shot-profile tests): same release/line/length scheme as before V2.
      const old = createDelivery(() => this.deliveryRng.next(), this.innings.nextSeq, this.difficulty);
      roughSeed = 0x2545f491;
      this.delivery = {
        ...plan, release: { ...old.origin }, velocity: { ...old.velocity }, spin: { x: 0, y: 0, z: 0 }, seamAngle: 0, seamKick: 0, wear: 0,
        frontFootZ: BOWLER_CREASE_Z - 0.2, variation: 'seam-up', length: 'good', pitch: null, contactTime: old.contactTime,
        lastContactTime: old.lastContactTime, creaseHeight: 0, creaseX: 0, bouncedBeforeCrease: true,
        legacySwing: old.swing, legacyPitchDeviation: old.pitchDeviation,
      };
      w.ball.pitch = PITCHES.flat;
    } else {
      this.delivery = solveDelivery(plan, pitch, outfield, roughSeed, this.timeline.release, this.wind);
    }
    const d = this.delivery;
    this.releaseT = this.legacy ? RELEASE_TIME : this.timeline.release;
    // Already standing where the walk-in used to end, so at release the field is the same. Only a new bowler's longer
    // or shorter approach, or a late return, leaves a few steps to take.
    for (const f of w.fielders) {
      if (f.role !== 'fielder' || FIELD_POSITIONS[f.position].ring === 'close') continue;
      this.sendToSpot(f);
      f.state = Math.hypot(f.targetX - f.x, f.targetZ - f.z) > 3.5 ? 'return' : 'walk-in';
    }
    resetBall(w.ball, d.release, { x: 0, y: 0, z: 0 });
    w.ball.pitch = this.legacy ? PITCHES.flat : pitch; w.ball.outfield = outfield; w.ball.roughSeed = roughSeed;
    copyPoint(w.prevBall, d.release);
    w.stage = 'runup';
    w.held = -2;
    w.runners[1].state = 'set';
    this.world = w;
    this.deliveryCount += 1;
    this.remainder = 0;
    this.resultClock = 0;
    this.rejects = { untrusted: 0, stale: 0, gap: 0, lost: 0, 'before-release': 0, 'out-of-order': 0, implausible: 0 };
    this.ballHistory = [];
    // Each delivery restarts the world clock at 0 (fresh world), so bat samples from the previous timeline must go:
    // kept, they were all "out of order" until the clock passed the previous ball's end (~5-10 s), i.e. through the
    // whole contact window, so in camera play only an innings' first ball could ever register contact.
    this.batSamples = []; this.pendingLost = null; this.swingReject = null; this.padT = -1; this.aiPlan = null; this.charged = false;
    this.resetJolt();
    this.predicted = [];
    this.plans = [];
    this.manualRun = null;
    this.displayOffset = { x: 0, y: 0, z: 0 };
    this.phase = 'bowling';
  }

  update(dt: number): void {
    if (!Number.isFinite(dt) || dt <= 0) return;
    if (this.phase === 'ready') { if(this.world.interrupted)this.resultClock+=dt; this.settleField(dt); return; }
    if (!active(this.phase)) return;
    this.remainder += dt;
    const decay = Math.exp(-dt / 0.09);
    this.displayOffset.x *= decay; this.displayOffset.y *= decay; this.displayOffset.z *= decay;
    while (this.remainder + EPSILON >= STEP && active(this.phase)) {
      this.remainder = Math.max(0, this.remainder - STEP);
      if (this.aiBatter) this.aiBatStep();
      this.tick();
      this.syncPhase();
    }
    if (!active(this.phase)) this.remainder = 0;
  }

  /** Latest point in the run-up at which the batter can still stop the bowler (s before release). */
  static readonly COMMIT_BEFORE_RELEASE = 0.25;

  /**
   * Stop the bowler (batter not ready). Allowed only during the run-up before the commitment point; the ball stays in
   * the bowler's hand, no delivery is consumed and the score is unchanged. Returns true when the run-up was stopped.
   */
  holdBowler(): boolean {
    const w = this.world;
    if (this.phase !== 'bowling' || w.stage !== 'runup') return false;
    if (w.tick * STEP + this.remainder > this.releaseT - CricketGame.COMMIT_BEFORE_RELEASE) return false;
    this.deliveryCount = Math.max(0, this.deliveryCount - 1);
    const fielders = w.fielders;
    this.world = this.freshWorld();
    this.world.interrupted = true;
    this.world.fielders = fielders.map(f => ({ ...f, targetX: f.homeX, targetZ: f.homeZ, state: f.role === 'keeper' ? 'keep' : 'ready', stateTime: 0 }));
    this.delivery = null;
    this.phase = 'ready';
    this.remainder = 0;
    return true;
  }

  /**
   * Playability V4 pace ladder: `step` bands above the starting pace (0..2), from the next delivery.
   * @returns the band now in use, or null for a spinner at their own speeds.
   */
  setPaceStep(step: number): PaceBand | null {
    this.paceStep = Math.max(0, Math.min(2, Math.trunc(Number.isFinite(step) ? step : 0)));
    this.bowler = this.ownBowler;
    if (!this.basePace) return null;
    const bands = Object.keys(PACE_BANDS) as PaceBand[];
    const band = bands[Math.min(bands.length - 1, bands.indexOf(this.basePace) + this.paceStep)];
    this.bowler = atPace(this.ownBowler, band);
    return band;
  }

  /**
   * Beginner auto-hit: any swing in [arrival - AUTO_HIT.early, arrival + AUTO_HIT.late] connects. A late swing past
   * the last moment the bat can reach the ball strikes at that last moment ("coyote time"); timing only changes the
   * quality (perfect inside the perfect band, otherwise good) and takes power off a mistimed swing.
   */
  private autoStroke(shot: Shot, power: number, inputTime: number, shape?: SwingShape): boolean {
    const w = this.world, d = this.delivery!;
    const timingError = inputTime - d.contactTime;
    if (timingError < -AUTO_HIT.early) { this.swingReject = { reason: 'early', timing: timingError }; return false; }
    if (inputTime > d.lastContactTime + AUTO_HIT.late) { this.swingReject = { reason: 'late', timing: timingError }; return false; }
    const late = Math.max(1e-3, Math.min(this.lateWin, d.lastContactTime - d.contactTime));
    const frac = timingError <= 0 ? -timingError / this.earlyWin : timingError / late;
    const quality: ContactQuality = frac <= PERFECT_TIMING_FRACTION ? 'perfect' : 'good';
    const p = Math.max(0, Math.min(1, power)) * (frac <= 1 ? 1 : Math.max(0.45, 1 - (frac - 1) * 0.35));
    // Never after the ball reached the pads (a coyote-time swing replays from before them: its bat is in front).
    const impactTime = Math.min(Math.max(d.contactTime, inputTime), d.lastContactTime - STEP, this.padT >= 0 ? this.padT - STEP : Infinity);
    // The impact model sees the timing inside its window (a coyote-time swing reads as "late", not as a wild error).
    const shown = Math.max(-this.earlyWin, Math.min(late, timingError));
    const stroke = { shot, power: p, inputTime, timingError: shown, quality, impactTime, shape: validShape(shape) };
    w.shot = shot; w.strokeAttempted = true; this.swingReject = null;
    const now = w.tick * STEP;
    if (impactTime < now - 1e-9) {
      w.stroke = null;
      const ok = this.replayFrom(impactTime, () => { this.world.stroke = { ...stroke }; this.world.shot = shot; this.world.strokeAttempted = true; });
      if (!ok) { this.swingReject = { reason: 'late', timing: timingError }; return false; }
    } else if (w.stage !== 'delivery') { this.swingReject = { reason: 'busy', timing: null }; return false; }
    else w.stroke = stroke;
    return true;
  }

  /** Player bowling (round 3): the captain's field - attack (slips, close catchers), defend (ring + sweepers) or auto
   * (the AI captain), from the next delivery. Maps to the bowler's pace / spin presets. */
  setField(kind: 'auto' | 'attack' | 'defend'): void { this.fieldChoice = kind === 'auto' ? null : kind; }
  private fieldChoice: 'attack' | 'defend' | null = null;
  /** Player bowling (round 3): ask for the next delivery's length, line and variation (the bowler's accuracy applies). */
  requestDelivery(req: BowlRequest | null): void { this.bowlRequest = req ? { ...req } : null; }

  /** A limited innings is batted at a pace: a look at the bowling first, then faster, and everything at the end. Fewer
   * wickets in hand slows it down. A match of a single over is all hitting; a small target in it is knocked off in singles.
   * The engine's bare tests name no format, and that has no tempo of its own. */
  private aiTempo(ballsLeft: number): number {
    const { overs, ballsPerOver, wickets } = this.innings.config, balls = overs * ballsPerOver;
    if (this.options.overs === undefined) return 0;
    if (overs < 2) return this.target > 0 ? Math.max(0.5, Math.min(1, (this.target - this.innings.runs) / Math.max(1, ballsLeft))) : 1;
    const gone = 1 - ballsLeft / balls, lost = this.innings.wickets / Math.max(1, wickets);
    return Math.max(0.15, Math.min(1, 0.42 + 0.5 * gone * gone - 0.5 * Math.max(0, lost - gone * 0.7)));
  }

  /** The AI batter: decide at release, swing at the decided moment. */
  private aiBatStep(): void {
    const w = this.world, d = this.delivery;
    if (!d || this.phase !== 'bowling' || w.stage !== 'delivery') return;
    const time = w.tick * STEP;
    if (time < this.releaseT) return;
    if (!this.aiPlan) {
      const ballsLeft = this.innings.config.overs * this.innings.config.ballsPerOver - this.innings.legalBalls;
      const need = this.target > 0 ? (this.target - this.innings.runs) / Math.max(1, ballsLeft) : 0;
      const r = new Rng((this.seed * 7349 + this.deliveryCount * 104729) | 0 || 1);
      this.aiPlan = aiBat({ length: d.length, variation: d.variation, offX: d.creaseX * this.hand, height: d.creaseHeight, needRate: need, tempo: this.aiTempo(ballsLeft),
        ring: w.fielders.filter(f => f.role !== 'keeper').map(f => ({ a: Math.atan2(f.x * this.hand, WICKET_Z - f.z) * 180 / Math.PI, r: Math.hypot(f.x, f.z - WICKET_Z) })).filter(f => f.r > 12 && f.r < 36).map(f => f.a) }, AI_BATTERS[this.aiBatter!], () => r.next());
      this.lastAiDecision = this.aiPlan;
      // Footwork: an attacking batter sometimes charges a spinner pitched up (round 3).
      const p0 = this.aiPlan;
      if (p0.action === 'swing' && p0.shot !== 'defend' && this.bowler.style !== 'pace' && (d.length === 'good' || d.length === 'full') && r.next() < 0.3) this.charge();
    }
    const p = this.aiPlan;
    if (p.action === 'swing' && !w.stroke && time >= d.contactTime + p.timingError) this.swing(p.shot, p.power, 0, p.shape);
  }

  /** Engine time of a committed stroke that has not struck yet (Physics V2: the drawn bat bends to meet it), or null. */
  get pendingImpactTime(): number | null {
    const st = this.world.stroke;
    return st && !this.world.batTouched && st.quality !== 'miss' ? st.impactTime : null;
  }
  /**
   * Physics V2: a stroke committed early (phone gyro swing start) gets the swing's final measured shape when it
   * arrives before the impact. False when there is nothing to refine (already struck, no stroke).
   */
  refineSwing(shape: SwingShape): boolean {
    const st = this.world.stroke, v = validShape(shape);
    if (!st || this.world.batTouched || !v) return false;
    st.shape = v;
    return true;
  }
  /** This delivery's timed swing could not reach the ball (Easy camera feedback: "out of reach"). */
  /**
   * Round 3 running: how safe a run is right now (the next run when standing, the current one while running), from the
   * same margin the batters judge by: fielding side's time to the danger end minus the slower batter's time to ground.
   * null when no run is possible (ball dead, not in play). The manual-running cue in the HUD.
   */
  runRisk(): { level: 'safe' | 'risky' | 'danger'; margin: number } | null {
    const w = this.world;
    if (w.stage !== 'in-play' || w.dismissal || w.boundary) return null;
    const m = this.runMargin(w.tick * STEP, !w.runActive);
    if (!Number.isFinite(m)) return null;
    return { level: m > 0.45 ? 'safe' : m > -0.05 ? 'risky' : 'danger', margin: m };
  }
  /** The current bowler's variations (player bowling picker). */
  /** Who is batting and what each of them has made (positions in the batting order). */
  get battingCard(): { batters: readonly BatterLine[]; striker: number; nonStriker: number } {
    const { batters, striker, nonStriker } = this.innings;
    return { batters, striker, nonStriker };
  }

  /** Batting position of the batter the last ball got out; null when it took no wicket. */
  get lastOut(): number | null { return this.innings.log.at(-1)?.dismissal?.batterId ?? null; }

  get bowlerVariations(): Variation[] { return [...this.bowler.variations]; }
  get strokeOutOfReach(): boolean { return !!this.world.stroke?.outOfReach; }

  /** Manual running control: 'run' asks for (another) run, 'stop' refuses / sends the batters back. */
  callRun(call: 'run' | 'stop'): void { this.manualRun = call; }
  /** Auto Running (default) or Manual Running (only callRun starts or stops runs). Takes effect at once. */
  setAutoRun(on: boolean): void { this.autoRun = on; }
  get autoRunning(): boolean { return this.autoRun; }

  private manualCanRun(): boolean {
    const w = this.world;
    return this.phase === 'flight' && w.batTouched && !w.boundary && !w.dismissal && !(this.reviews && w.stage === 'dead');
  }

  callManualRun(call: 'run' | 'stop'): boolean {
    if (!this.options.manualBatting || !this.manualCanRun()) return false;
    this.callRun(call);
    return true;
  }

  /** Did moving across suit the stroke he played? Nothing to say for a batter who stood still. */
  private footwork(): 'good' | 'poor' | undefined {
    const { stroke, manualArrival } = this.world, m = stroke?.manual;
    if (!m || !manualArrival || Math.abs(m.shift ?? 0) < 0.08) return undefined;
    if (stroke.outOfReach) return 'poor';
    const k = footing(m.angle, manualArrival.x * this.hand, m.shift!);
    return k > 1.02 ? 'good' : k < 0.98 ? 'poor' : undefined;
  }

  /** Move the striker across his crease for as long as this is held: -1 the screen's left, 1 its right, 0 stand. From the run-up
   * until the stroke; every ball begins at his guard. */
  moveStriker(way: number): void { this.sideWay = Number.isFinite(way) ? Math.sign(way) : 0; }
  /** Metres from his guard, along x. The camera bat stands where the player stands. */
  private get shift(): number {
    return this.options.manualBatting && this.batControl === 'classic' ? this.world.strikerBody.x + 0.65 * this.hand : 0;
  }
  private stepAcross(): void {
    const w = this.world, home = -0.65 * this.hand;
    if (!this.sideWay || !this.options.manualBatting || this.batControl !== 'classic' || (w.stage !== 'runup' && w.stage !== 'delivery')
      || w.stroke || w.manualLeave || w.batTouched || w.bodyTouched) return;
    w.strikerBody.x = Math.max(home - SIDE_STEP.reach, Math.min(home + SIDE_STEP.reach, w.strikerBody.x + this.sideWay * SIDE_STEP.speed * STEP));
  }

  leaveBall(): boolean {
    const w = this.world, manual = this.options.manualBatting;
    if (!manual || !canLeave(manual.format ?? 'open') || this.phase !== 'bowling'
      || w.stage !== 'delivery' || w.stroke || w.manualLeave) return false;
    w.manualLeave = true;
    return true;
  }

  private get manualOffsetMs(): number {
    const offset = this.options.manualBatting?.inputOffsetMs;
    return Number.isFinite(offset) ? offset! : 0;
  }

  /** Commit a button stroke using the original event time, converted to seconds on this delivery's clock. */
  swingManual(shot: Shot, clip: BattingClip, angle: number, press: number, power = 1): boolean {
    const w = this.world, arrival = w.manualArrival;
    if (!this.options.manualBatting || this.batControl !== 'classic' || !arrival || !SHOTS.includes(shot)
      || !Number.isFinite(angle) || !Number.isFinite(power) || !Number.isFinite(press) || press < this.releaseT
      || (this.phase !== 'bowling' && this.phase !== 'flight') || w.stroke || w.manualLeave
      || w.batTouched || w.bodyTouched || w.verdict || press > arrival.last + 0.25) return false;
    const error = timingError(press * 1000, MANUAL_WIND_UP_MS, this.manualOffsetMs, arrival.contact * 1000);
    const confidence = this.battingConfidence.get(this.innings.striker), timing = judgeTiming(error, this.difficulty, settledEase(confidence));
    const requestedImpact = arrival.contact + error / 1000;
    const lastImpact = arrival.last - 1e-6;
    const time = w.tick * STEP;
    const impact = Math.min(Math.max(arrival.contact, requestedImpact), lastImpact);
    // Within the timing window the bat can meet the ball as it approaches or passes the ideal plane.
    // A press after the reachable plane still animates and gets feedback, but cannot strike the ball.
    // A negative offset is the delay of this screen: the finger was down that much earlier than the press says.
    const down = press + Math.min(0, this.manualOffsetMs) / 1000;
    const quality = down > lastImpact ? 'miss' : timing.quality;
    const stroke: Swing = {
      shot, power, inputTime: press, timingError: error / 1000, quality,
      impactTime: quality === 'miss' ? press + MANUAL_WIND_UP_MS / 1000 : impact,
      manual: { angle, timing, clip, confidence, shift: this.shift * this.hand },
    };
    const commit = () => {
      this.world.stroke = stroke;
      this.world.shot = shot;
      if (down <= lastImpact) this.world.strokeAttempted = true;
      else this.world.lateSwing = stroke.timingError;
      if (quality === 'miss') this.world.contactQuality = 'miss';
    };
    if (quality !== 'miss' && impact < time && !this.replayFrom(impact, commit)) return false;
    if (quality === 'miss' || impact >= time) commit();
    return true;
  }

  /**
   * Classic (keyboard) stroke, or Easy-mode assistance in live mode.
   * @param lagSeconds how long ago the swing actually happened (camera capture-to-detection delay).
   */
  swing(shot: Shot = 'straight', power = 0.74, lagSeconds = 0, shape?: SwingShape): boolean {
    const w = this.world, d = this.delivery;
    if ((this.phase !== 'bowling' && this.phase !== 'flight') || !d || w.stroke || w.batTouched || w.stage === 'dead' || w.stage === 'result') { this.swingReject = { reason: 'busy', timing: null }; return false; }
    if (this.batControl === 'live' && !this.swingAssist) { this.swingReject = { reason: 'off', timing: null }; return false; }
    if (!SHOTS.includes(shot) || !Number.isFinite(power)) return false;
    // Camera swings are reported when they end (peak + follow-through + inference): allow the full replay history.
    // A negative lag (up to 0.15 s) is a predicted swing peak still ahead (Physics V2: phone swing start, committed early).
    const lag = Number.isFinite(lagSeconds) ? Math.max(this.batControl === 'live' ? -0.15 : 0, Math.min(this.batControl === 'live' ? LIVE_HISTORY : MAX_INPUT_LAG, lagSeconds)) : 0;
    const inputTime = w.tick * STEP + this.remainder - lag;
    if (inputTime < this.releaseT) { this.swingReject = { reason: 'early', timing: inputTime - d.contactTime }; return false; }
    if (this.autoHit) return this.autoStroke(shot, power, inputTime, shape);
    if (inputTime >= d.lastContactTime) {
      this.swingReject = { reason: 'late', timing: inputTime - d.contactTime };
      // Too late to reach the ball. Not a stroke for the Laws (LBW / leg byes already decided), but the player did swing:
      // the verdict must say "late", not "left alone".
      if (!w.verdict && w.lateSwing === null) w.lateSwing = inputTime - d.contactTime;
      return false;
    }
    const lateWindow = Math.min(this.lateWin, d.lastContactTime - d.contactTime);
    const timingError = inputTime - d.contactTime;
    const quality = classifyTiming(timingError, this.earlyWin, lateWindow);
    // Camera swings: an early movement (backlift, waggle, a swing detected too soon) must not use up the delivery; the
    // real swing that follows still counts. Only a swing at or after the ball's arrival can be a (late) miss.
    if (this.batControl === 'live' && quality === 'miss' && timingError < 0) { this.swingReject = { reason: 'early', timing: timingError }; return false; }
    w.shot = shot;
    w.strokeAttempted = true;
    w.stroke = {
      shot, power: Math.max(0, Math.min(1, power)), inputTime, timingError, quality, shape: validShape(shape),
      impactTime: quality === 'miss' ? inputTime + 0.115 : Math.max(d.contactTime, inputTime),
    };
    if (quality === 'miss') w.contactQuality = 'miss';
    // A lagged swing whose impact is already in the past is replayed from a checkpoint (same as late bat samples).
    const now = w.tick * STEP;
    const stroke = w.stroke;
    if (stroke.quality !== 'miss' && stroke.impactTime < now - 1e-9) {
      w.stroke = null;
      const ok = this.replayFrom(stroke.impactTime, () => { this.world.stroke = { ...stroke }; this.world.shot = shot; this.world.strokeAttempted = true; });
      if (!ok) { w.stroke = stroke; }
    } else if (w.stage !== 'delivery') {
      w.stroke = null; return false;
    }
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
    this.resetJolt();
    this.deliveryRng = new Rng(this.seed);
    this.phase = 'ready';
    this.pausedPhase = 'ready';
    this.remainder = 0;
    this.resultClock = 0;
    this.delivery = null;
    this.innings = this.newInnings();
    this.giveBall();
    this.reviewsLeft = { batting: this.reviews, fielding: this.reviews };
    this.battingConfidence.reset();
    this.history = [];
    this.memory = [];
    this.deliveryCount = 0;
    this.batSamples = []; this.pendingLost = null; this.swingReject = null; this.padT = -1; this.aiPlan = null; this.charged = false;
    this.world = this.freshWorld();
  }

  /** The match after its last finished ball: a ball still being played is bowled again. Null before the first ball and
   * once the innings is over. */
  save(): MatchState | null {
    if (!this.history.length || this.innings.complete) return null;
    const phase = this.phase === 'paused' ? this.pausedPhase : this.phase, live = phase === 'bowling' || phase === 'flight';
    return {
      innings: this.innings, history: [...this.history], memory: [...this.memory], rng: live ? this.rngBefore : this.deliveryRng.state,
      confidence: this.battingConfidence.entries(), paceStep: this.paceStep, field: this.fieldChoice,
      ...(this.reviews ? { reviews: [this.reviewsLeft.batting, this.reviewsLeft.fielding] as [number, number] } : {}),
    };
  }

  /** Go on with a match from save(), in a game made with the same options. False (and nothing changes) when it does not
   * fit this game or is damaged. */
  restore(saved: unknown): boolean {
    if (!isMatchState(saved, this.newInnings().config)) return false;
    this.reset();
    this.innings = saved.innings;
    this.history = [...saved.history];
    this.memory = [...saved.memory];
    this.deliveryCount = saved.history.length;
    this.deliveryRng.state = saved.rng;
    this.battingConfidence.reset(saved.confidence);
    this.paceStep = saved.paceStep;
    this.fieldChoice = saved.field;
    if (this.reviews && saved.reviews) this.reviewsLeft = { batting: Math.min(this.reviews, saved.reviews[0]), fielding: Math.min(this.reviews, saved.reviews[1]) };
    this.giveBall();
    this.world = this.freshWorld();
    return true;
  }

  private officialDecision(time:number):OfficialDecision|undefined {
    const w=this.world;
    if(w.interrupted && this.resultClock<1.35)return 'DeadBall';
    if(w.stage==='runup' && this.deliveryCount===1 && time<Math.min(1.3,this.releaseT))return 'NewBall';
    if(w.review&&!w.reviewed)return w.review.by==='umpire'&&w.review.stage==='check'&&w.review.clock<1.6?'TV':w.review.stage==='done'&&w.review.verdict==='overturned'&&w.review.clock<1.25?'Cancel':undefined;
    if(w.stage!=='result')return;
    if(w.revoked)return this.resultClock<1.3?'TV':this.resultClock<2.55?'Cancel':undefined;
    if(!this.reviews && (w.dismissal?.kind==='run-out'||w.dismissal?.kind==='stumped') && this.resultClock<1.3)return 'TV';
    if(w.shortRuns && !w.boundary && this.resultClock<1.25)return 'ShortRun';
    if(w.deadReason==='timeout' && this.resultClock<1.3)return 'DeadBall';
  }

  getSnapshot(): GameSnapshot {
    const w = this.world;
    const runningPhase = this.phase === 'paused' ? this.pausedPhase : this.phase;
    const time = w.tick * STEP + this.remainder;
    const interpolate = (runningPhase === 'bowling' || runningPhase === 'flight') && w.held < 0 && w.stage !== 'runup';
    const lastResult = this.history.at(-1);
    const d = this.delivery;
    const base = interpolate ? this.ballAtNow() : { ...w.ball.position };
    const ball = { x: base.x + this.displayOffset.x, y: Math.max(BALL_RADIUS, base.y + this.displayOffset.y), z: base.z + this.displayOffset.z };
    const lateWindow = d ? Math.min(this.lateWin, d.lastContactTime - d.contactTime) : this.lateWin;
    const strikerId = this.innings.striker;
    return {
      phase: this.phase,
      officialDecision:this.officialDecision(time),
      stage: w.stage,
      time,
      contactTime: d?.contactTime ?? 0,
      ball,
      ballSpin: { ...w.ball.spin },
      ballOrientation: { ...w.ball.orientation },
      ballRender: (() => { const r = interpolate ? this.renderBallAtNow() : { ...w.ball.position }; return { x: r.x + this.displayOffset.x, y: Math.max(BALL_RADIUS, r.y + this.displayOffset.y), z: r.z + this.displayOffset.z }; })(),
      ballOrientationRender: interpolate ? this.orientationAtNow() : { ...w.ball.orientation },
      ballHeld: w.held,
      score: this.innings.runs,
      wickets: this.innings.wickets,
      balls: this.innings.legalBalls,
      target: this.target,
      atCrease: [this.innings.striker, this.innings.nonStriker],
      history: this.history.map(result => ({ ...result })),
      lastResult: lastResult ? { ...lastResult } : null,
      shot: w.shot,
      manualBatting: this.options.manualBatting ? {
        arrival: w.manualArrival,
        difficulty: this.difficulty,
        offsetMs: this.manualOffsetMs,
        leftBall: w.manualLeave,
        clip: w.stroke?.manual?.clip,
        timing: w.stroke?.manual?.timing,
        feedback: w.stroke?.manual && w.verdict ? w.stroke.topEdge || w.contactQuality === 'miss' ? 'red'
          : w.contactQuality === 'edge' ? 'yellow' : 'green' : undefined,
        // Show the confirmed contact now and commit it once when the delivery is scored.
        shift: this.shift,
        footwork: this.footwork(),
        confidence: this.battingConfidence.get(strikerId, w.stroke?.manual && w.batTouched && runningPhase === 'flight' ? w.contactQuality : null),
        canRun: this.manualCanRun(),
        advance: this.charged ? Math.max(0, restZ('striker') - w.runners[0].z) : 0,
      } : undefined,
      verdict: w.verdict ? { ...w.verdict } : null,
      swingProgress: this.getSwingProgress(time),
      arrival: this.batControl === 'classic' ? w.manualArrival : null,
      padsAhead: this.padsAhead(time),
      stroke: w.stroke?.meet ? { input: w.stroke.inputTime, impact: w.stroke.impactTime, quality: w.stroke.quality, clip: w.stroke.manual?.clip ?? w.stroke.shot, meet: w.stroke.meet } : null,
      deliverySpeed: d ? Math.hypot(d.velocity.x, d.velocity.y, d.velocity.z) : 0,
      deliveryInfo: d ? { length: d.length, variation: d.variation } : null,
      releaseTime: this.releaseT,
      bowling: { bowler: this.bowler.name, style: this.bowler.style, pace: this.bowler.pace, timeline: { ...this.timeline }, order: this.bowlers },
      timingWindow: this.earlyWin,
      lateTimingWindow: lateWindow,
      contactQuality: w.contactQuality,
      timingError: w.stroke?.timingError,
      wicketHit: runningPhase === 'result' && (lastResult?.outcome === 'bowled'),
      wicketPoses: this.jolt?.getWicketPoses(),
      launchVelocity: w.launchVelocity ? { ...w.launchVelocity } : null,
      batControl: this.batControl,
      liveContact: w.liveContact ? { ...w.liveContact, point: { ...w.liveContact.point } } : null,
      fielders: w.fielders.map(f => ({ id: f.id, position: f.position, role: f.role, x: f.x, z: f.z, vx: f.vx, vz: f.vz, facing: f.bodyYaw ?? f.facing, state: f.state, stateTime: f.stateTime, hasBall: f.hasBall, homeX: f.homeX, homeZ: f.homeZ, targetX: f.targetX, targetZ: f.targetZ, action: f.lastAction })),
      runners: w.runners.map(r => ({ id: r.id, x: r.x, z: r.z, v: r.v, state: r.state, ground: r.ground, target: r.target, striker: r.id === 0 })),
      events: w.events.map(e => ({ ...e })),
      pitchPrediction: w.pitchPrediction ? { ...w.pitchPrediction } : null,
      pitchMarker: this.pitchMarker(),
      delivery: d ? { bowler: d.bowler.name, variation: d.variation, length: d.length, speedKmh: Math.round(Math.hypot(d.velocity.x, d.velocity.y, d.velocity.z) * 3.6), pitch: w.pitchPoint ? { ...w.pitchPoint } : null, release: { ...d.release }, freeHit: this.innings.freeHitNext } : null,
      calls: [...w.calls],
      contact: w.contact ? { ...w.contact } : null,
      lbw: w.lbw,
      review: w.review && runningPhase !== 'ready' ? { ...w.review } : null,
      ...(w.review && runningPhase !== 'ready' ? { track: w.track } : {}),
      ...(this.reviews ? { reviewsLeft: { ...this.reviewsLeft } } : {}),
      runsThisBall: w.runsCompleted,
      extras: { ...this.innings.extras },
      strikerId,
      batters: this.innings.batters.map(b => ({ ...b })),
      result: this.innings.result,
      overs: this.innings.config.overs,
      freeHit: this.innings.freeHitNext,
      debug: {
        bat: this.batSamples.slice(-4).map(s => ({ t: s.t, grip: { ...s.grip }, tip: { ...s.tip }, trusted: s.trusted })),
        rejects: { ...this.rejects },
        path: this.predicted.filter((_, i) => i % 3 === 0).map(s => ({ x: s.x, y: s.y, z: s.z })),
        plans: this.plans.filter(p => p.feasible).map(p => ({ fielder: p.fielder, x: p.x, z: p.z, t: p.t, catchable: p.catchable, dive: p.dive })),
      },
    };
  }

  /**
   * The visible pitch marker: the predicted first bounce, from release until the ball pitches, is struck or touches the
   * batter, or the delivery ends. Null for a full toss, when disabled, and between deliveries.
   */
  private pitchMarker(): Point | null {
    const w = this.world;
    if (!this.pitchIndicator || !w.pitchPrediction || w.stage !== 'delivery') return null;
    if (w.pitchPoint || w.ball.bounces > 0 || w.batTouched || w.bodyTouched || w.held >= 0) return null;
    if (this.phase !== 'bowling' && this.phase !== 'flight') return null;
    return { ...w.pitchPrediction };
  }

  private getSwingProgress(time: number): number {
    const stroke = this.world.stroke;
    if (!stroke) return 0;
    if (time < stroke.impactTime) return BATTING_CONTACT_PROGRESS * Math.max(0, time - stroke.inputTime) / Math.max(1e-6, stroke.impactTime - stroke.inputTime);
    const followThrough = (time - stroke.impactTime) / FOLLOW_THROUGH;
    return followThrough >= 1 ? 0 : BATTING_CONTACT_PROGRESS + (1 - BATTING_CONTACT_PROGRESS) * followThrough;
  }

  private rand(): number { const r = new Rng(this.world.rng); const v = r.next(); this.world.rng = r.state; return v; }
  private event(e: Omit<GameEvent, 't'>, t = this.world.tick * STEP): void { this.world.events.push({ t, ...e }); if (this.world.events.length > 64) this.world.events.shift(); }

  // ------------------------------------------------------------------------------------------------------------
  // Fixed step
  // ------------------------------------------------------------------------------------------------------------

  private tick(): void {
    const w = this.world;
    w.tick += 1;
    const time = w.tick * STEP;
    if (this.phase === 'result') { this.stepJolt(time); this.stepResult(); return; }
    if (w.review && !w.reviewed) { this.stepJolt(time); this.runOn(); this.stepReview(); return; } // the bails come down while it is looked at
    if ((w.stage === 'runup' && time > this.releaseT - 0.1) || w.stage === 'delivery' || (w.stage === 'in-play' && !w.batTouched && time - w.passedT < this.historyWin)) this.checkpoint();
    this.stepAcross();
    if (w.stage === 'runup') {
      // Ball in the bowler's hand: no physics until release.
      backUp(w.runners[1], this.releaseT - time);
      if (time >= this.releaseT - 1e-9) this.release(time);
      this.stepJolt(time);
      this.stepFielders(STEP);
      return;
    }
    { const o = w.ball.orientation, p = w.prevOrientation; p.x = o.x; p.y = o.y; p.z = o.z; p.w = o.w; }
    this.stepBall(time);
    if (this.reviews && !w.bodyTouched && !w.batTouched && w.held < 0 && w.stage !== 'dead' && w.tick % 3 === 0) w.track.push(copyPoint({ x: 0, y: 0, z: 0 }, w.ball.position));
    this.stepJolt(time);
    // Unstruck verdict once no late (latency-compensated) contact can still arrive: batSample accepts contact until
    // passedT + LIVE_GRACE + 0.05.
    if (!w.verdict && !w.batTouched && w.passedT >= 0 && time - w.passedT > this.graceWin + 0.06) this.decideMiss(time);
    if (w.stage === 'dead') { this.finishDelivery(); return; }
    this.stepFielders(STEP);
    this.stepRunning(STEP);
    this.chargeReturn(STEP);
    this.checkDead(time);
    if ((w.stage as Stage) === 'dead') this.finishDelivery();
  }

  /** Coarse UI phase from the lifecycle stage. */
  private syncPhase(): void {
    if (this.phase === 'bowling' && this.world.stage === 'in-play') this.phase = 'flight';
  }

  private clearCheckpoints(): void {
    for (const checkpoint of this.checkpoints) this.jolt?.recycle(this.joltCheckpoints.get(checkpoint) ?? null);
    this.checkpoints = [];
    this.joltCheckpoints.clear();
  }

  private resetJolt(): void {
    this.clearCheckpoints();
    this.jolt?.restore(null);
    this.joltBatPose = null;
  }

  dispose(): void {
    this.clearCheckpoints();
    this.jolt?.dispose();
    this.jolt = undefined;
  }

  private checkpoint(): void {
    const world = cloneWorld(this.world);
    this.checkpoints.push(world);
    const state = this.jolt?.save();
    if (state) this.joltCheckpoints.set(world, state);
    const t = this.world.tick * STEP;
    while (this.checkpoints.length > 2 && t - this.checkpoints[0].tick * STEP > this.historyWin + 0.1) {
      const old = this.checkpoints.shift()!;
      this.jolt?.recycle(this.joltCheckpoints.get(old) ?? null);
      this.joltCheckpoints.delete(old);
    }
  }

  private stepJolt(time: number): void {
    const jolt = this.jolt;
    if (!jolt) return;
    if (this.joltBatPose) jolt.moveBat(this.joltBatPose.centre, this.joltBatPose.rotation);
    jolt.step();
    const w = this.world;
    if (w.stage === 'dead' || w.stage === 'result') return;
    for (const end of WICKET_ENDS) {
      const impact = w.wicketImpacts[end];
      if (!impact) continue;
      if (!w.broken[end] && jolt.isWicketDown(end)) this.wicketBroken(end, impact, time);
      if (w.broken[end] || !jolt.isWicketMoving(end)) delete w.wicketImpacts[end];
    }
  }

  private release(time: number): void {
    const w = this.world, d = this.delivery!;
    w.stage = 'delivery';
    w.held = -1;
    w.releasedT = this.releaseT;
    resetBall(w.ball, d.release, d.velocity, d.legacySwing ?? 0, d.legacyPitchDeviation ?? 0, d.spin);
    w.ball.seamAngle = d.seamAngle; w.ball.wear = d.wear; w.ball.swingCs = d.swingCs ?? SWING_CS_DEFAULT; w.ball.seamKick = d.seamKick;
    // Physics plan step 3: the pitch wears over the innings (full wear after 40 overs): more grip, more variable bounce.
    w.ball.pitchWear = Math.min(1, this.innings.legalBalls / 240);
    copyPoint(w.prevBall, d.release);
    // Stamped with the true release time (the ball is advanced from it exactly), not the 1/120 s tick that processed it.
    this.event({ type: 'release', x: d.release.x, y: d.release.y, z: d.release.z, value: Math.hypot(d.velocity.x, d.velocity.y, d.velocity.z) }, this.releaseT);
    // Front-foot no-ball (Law 21.5): no part of the front foot behind the popping crease.
    if (d.frontFootZ - 0.15 > BOWLER_CREASE_Z) { w.noBall = true; w.calls.push('no-ball'); this.event({ type: 'no-ball', detail: 'front foot' }); }
    w.runners[1].state = 'backing-up';
    w.runners[1].z = w.runners[1].ground = BACKING_UP.z; // out of his ground at the bowler's end, where backUp() walked him
    w.runners[1].v = 0;
    // Follow-through away from the pitch on the bowler's own side (bowlerSideX: arm AND over/around).
    const side = bowlerSideX(this.bowler);
    for (const f of w.fielders) {
      f.stateTime = 0;
      if (f.role === 'bowler') {
        f.state = 'follow-through';
        f.x = d.release.x + 0.4 * side; f.z = d.release.z; f.vz = 4;
        f.targetX = f.x + 0.6 * side; f.targetZ = -5.5;
      } else {
        f.state = 'split';
        f.facing = Math.atan2(-f.x, WICKET_Z - f.z);
        f.vx = 0; f.vz = 0;
        f.targetX = f.x; f.targetZ = f.z;
      }
    }
    // Advance the part of this step after release.
    const after = time - this.releaseT;
    if (after > 1e-9) { advanceBall(w.ball, after, true); this.recordBall(time); }
    else this.recordBall(time);
    if (this.options.manualBatting || this.aiBatter) w.manualArrival = predictArrival(w.ball, time);
    // Pitch indicator: step an independent copy on the engine's own schedule (next update advances one full STEP).
    // Always computed (diagnostics: predicted vs actual); the indicator setting only controls the visible marker.
    w.pitchPrediction = predictFirstBounce(w.ball, STEP, STEP, PITCH_MARKER_MAX_Z, 400, this.predictBall);
  }

  private setVerdict(v: VerdictInfo, t: number): void {
    this.world.verdict = v;
    this.event({ type: 'verdict', detail: v.kind, value: v.timing ?? undefined }, t);
  }

  /**
   * The ball passed (or the delivery ended) without bat contact. Tracking lost only when the bat path around the ball's
   * arrival is unknown; a swing (classic stroke, or a live bat moving fast near the arrival) is a miss; else a leave.
   */
  private decideMiss(time: number): void {
    const w = this.world, d = this.delivery;
    if (!d) return;
    let covered = true, attempted = w.strokeAttempted || w.lateSwing !== null;
    if (this.batControl === 'live') {
      const tArr = d.contactTime, s = this.batSamples;
      let bracket = false, recent = false;
      for (let i = 0; i < s.length; i++) {
        const b = s[i];
        if (b.trusted && Math.abs(b.t - tArr) <= 0.3) recent = true;
        if (i === 0) continue;
        const a = s[i - 1];
        if (!a.trusted || !b.trusted || b.t <= a.t || b.t - a.t > MAX_SWEEP_GAP) continue;
        if (a.t <= tArr && b.t >= tArr) bracket = true;
        if (b.t >= tArr - 0.35 && a.t <= tArr + 0.15) {
          const v = Math.hypot(b.tip.x - a.tip.x, b.tip.y - a.tip.y, b.tip.z - a.tip.z) / (b.t - a.t);
          if (v > 3) attempted = true;
        }
      }
      const r = this.rejects, lost = r.untrusted + r.stale + r.gap + r.lost + r.implausible;
      covered = bracket || (recent && lost === 0);
      if (covered && attempted) {
        const near = this.closestApproach(tArr);
        if (near) { this.setVerdict(missVerdict({ trackingCovered: true, attempted: true, timing: near.t - tArr, missBy: near.gap }), time); return; }
      }
    }
    this.setVerdict(missVerdict({ trackingCovered: covered, attempted, timing: w.stroke ? (w.stroke.outOfReach ? null : w.stroke.timingError) : w.lateSwing }), time);
  }

  /**
   * The ball at the engine's present time (last fixed step + the not-yet-simulated remainder, < 1 step). It used to be
   * interpolated between the previous and the current step, which shows the ball exactly one step (8.3 ms) late: ~20 cm
   * at 25 m/s, so a player swinging at the drawn ball was systematically late and a fast bat crossing the drawn ball's
   * position missed the authoritative one. Extrapolating over < 8.3 ms is exact apart from drag/curvature (sub-mm).
   */
  /** The authoritative ball at the snapshot time (between fixed ticks: advanced by velocity x remainder). */
  private ballAtNow(): Point {
    const b = this.world.ball, r = this.remainder;
    if (b.grounded || b.stopped) return { ...b.position };
    return { x: b.position.x + b.velocity.x * r, y: Math.max(BALL_RADIUS, b.position.y + b.velocity.y * r), z: b.position.z + b.velocity.z * r };
  }

  /** Physics plan step 6: the DRAWN ball, interpolated between the last two fixed ticks by alpha = remainder / STEP
   * (no overshoot through bounces and contacts; one tick, 8.3 ms, behind). A teleport (release, strike) sets prevBall
   * to the new position, so nothing is drawn across it. Rendering only: snapshot.ball stays authoritative. */
  private renderBallAtNow(): Point {
    const w = this.world, b = w.ball.position, a = Math.min(1, this.remainder / STEP), p = w.prevBall;
    return { x: p.x + (b.x - p.x) * a, y: Math.max(BALL_RADIUS, p.y + (b.y - p.y) * a), z: p.z + (b.z - p.z) * a };
  }

  private orientationAtNow(): Quat {
    const w = this.world;
    return slerpQuat(w.prevOrientation, w.ball.orientation, Math.min(1, this.remainder / STEP));
  }

  /**
   * Closest approach (m, bat surface to ball surface) of the MEASURED bat, swept between trusted samples exactly as the
   * collision does, to the recorded ball path near its arrival, and when it happened: the explanation for a camera miss
   * (the drawn bat may show an inferred continuation that never touched; only measured motion counts).
   */
  private closestApproach(tArr: number): { gap: number; t: number } | null {
    const s = this.batSamples, balls = this.ballHistory;
    if (balls.length < 2) return null;
    const ballAt = (t: number): Point | null => {
      if (t < balls[0].t || t > balls[balls.length - 1].t) return null;
      for (let i = 1; i < balls.length; i++) if (balls[i].t >= t) { const a = balls[i - 1], b = balls[i], k = b.t > a.t ? (t - a.t) / (b.t - a.t) : 0; return { x: a.position.x + (b.position.x - a.position.x) * k, y: a.position.y + (b.position.y - a.position.y) * k, z: a.position.z + (b.position.z - a.position.z) * k }; }
      return null;
    };
    let best: { gap: number; t: number } | null = null;
    for (let i = 1; i < s.length; i++) {
      const a = s[i - 1], b = s[i];
      if (!a.trusted || !b.trusted || b.t <= a.t || b.t - a.t > MAX_SWEEP_GAP || b.t < tArr - 0.35 || a.t > tArr + 0.2) continue;
      for (let k = 0; k <= 12; k++) {
        const t = a.t + (b.t - a.t) * k / 12, p = ballAt(t);
        if (!p) continue;
        const bat = batAt(a, b, t), frame = { grip: bat.grip, dir: bat.dir, face: estimateFace(bat.dir, { x: 0, y: 0, z: 0 }) };
        const gap = Math.max(0, closestOnBat(frame, p, this.hand).distance - BALL_RADIUS);
        if (!best || gap < best.gap) best = { gap, t };
      }
    }
    return best;
  }


  private recordBall(time: number): void {
    if (this.batControl !== 'live' || this.world.batTouched) return;
    this.ballHistory.push({ t: time, position: { ...this.world.ball.position }, velocity: { ...this.world.ball.velocity } });
    while (this.ballHistory.length > 2 && time - this.ballHistory[0].t > LIVE_HISTORY + 0.2) this.ballHistory.shift();
  }

  private stepBall(time: number): void {
    const w = this.world;
    if (w.held >= 0) {
      // In a fielder's hand.
      const f = w.fielders[w.held];
      copyPoint(w.prevBall, w.ball.position);
      w.ball.position.x = f.x + Math.sin(f.facing) * 0.3; w.ball.position.y = f.state === 'throw' ? 1.7 : 1.05; w.ball.position.z = f.z + Math.cos(f.facing) * 0.3;
      w.ball.velocity.x = f.vx; w.ball.velocity.y = 0; w.ball.velocity.z = f.vz;
      w.ball.grounded = false; w.ball.stopped = false;
      return;
    }
    const from = copyPoint(w.prevBall, w.ball.position);
    if (w.stroke && !w.stroke.meet && !w.batTouched && w.stage === 'delivery') w.stroke.meet = meetingAt(w.ball, w.stroke.impactTime - (time - STEP), p => this.autoHit || canReachBall(w.stroke!.shot, p, RULES[this.difficulty].reach, this.shift), this.charged ? CHARGE_M : 0);
    // Classic stroke: launch at the impact time if the ball is reachable.
    if (w.stroke && !w.batTouched && w.stroke.quality !== 'miss' && w.stroke.impactTime <= time && w.stage === 'delivery') {
      const before = Math.max(0, w.stroke.impactTime - (time - STEP));
      if (before > 0) advanceBall(w.ball, before, true);
      if (this.autoHit || canReachBall(w.stroke.shot, w.ball.position, RULES[this.difficulty].reach, this.shift)) { // Beginner: no reach check
        const d = this.delivery!;
        const lateWindow = Math.min(this.lateWin, d.lastContactTime - d.contactTime);
        const timingWindow = w.stroke.timingError <= 0 ? this.earlyWin : lateWindow;
        // Template swing through the bat-ball impulse model: exit speed and direction come from the contact (stroke.ts).
        const fraction = w.stroke.manual ? w.stroke.manual.timing.fraction : w.stroke.timingError / timingWindow * (this.autoHit ? 0.6 : this.batControl === 'live' && this.swingAssist ? 0.8 : 1);
        const imp = classicImpact(w.stroke.shot, w.stroke.quality, w.stroke.power, fraction, this.handedness,
          w.ball, w.stroke.impactTime, w.stroke.shape, w.stroke.manual);
        if (w.stroke.manual) w.stroke.topEdge = imp.topEdge;
        this.strike(w.stroke.impactTime, { ...w.ball.position }, imp.velocity, imp.spin, imp.quality);
        this.setVerdict(contactVerdict({ quality: imp.quality, timing: w.stroke.timingError, early: this.earlyWin, late: lateWindow, classicShot: w.stroke.shot, region: imp.region }), w.stroke.impactTime);
        const remaining = time - Math.max(w.stroke.impactTime, time - STEP) - (before > 0 ? 0 : 0);
        if (remaining > 0) advanceBall(w.ball, Math.min(STEP, remaining), true);
      } else {
        w.stroke.quality = 'miss'; w.stroke.outOfReach = true; w.contactQuality = 'miss';
        advanceBall(w.ball, STEP - before, true);
      }
    } else {
      const b = advanceBall(w.ball, STEP, true, this.scratchPoint);
      if (b) {
        if (!w.pitchPoint && !w.batTouched && w.stage === 'delivery') {
          w.pitchPoint = { ...b };
          if (this.options.manualBatting || this.aiBatter) w.manualArrival = predictArrival(w.ball, time, this.charged ? CHARGE_M : 0) ?? w.manualArrival;
        }
        if (w.ball.bounces <= 3) this.event({ type: 'bounce', x: b.x, y: b.y, z: b.z });
      }
    }
    if (!sanitizeBall(w.ball, from)) this.event({ type: 'correction', detail: 'non-finite ball state repaired' });
    if (w.stage === 'delivery') this.recordBall(time);
    const to = w.ball.position;

    let ropeTouched = false, boardsTouched = false;
    if (this.jolt) {
      const nearWicket = Math.min(Math.abs(from.z - WICKET_Z), Math.abs(from.z + WICKET_Z)) < 1.5
        && Math.abs(from.x) < 1.2 && Math.min(from.y, to.y) < 1;
      const nearRope = beyondRope(from.x, from.z, -1.0) || beyondRope(to.x, to.z, -1.0);
      const hit = w.ball.stopped || (!nearWicket && !nearRope) ? null
        : this.jolt.castBall(from, to, nearWicket, false, nearRope);
      if (hit && this.jolt.respond(w.ball, from, to, hit)) {
        const { kind } = hit.target;
        ropeTouched = kind === 'rope';
        boardsTouched = kind === 'boards'; // beyond the rope: the same as landing there
        if ((kind === 'striker' || kind === 'bowler') && !w.broken[kind]) {
          w.wicketImpacts[kind] = w.fielderTouched ? 'ball' : kind === 'striker' ? 'bowled' : 'unfielded';
        }
      }
    } else {
      if (!w.broken.striker && wicketInRange(from, to)) {
        const entry = castAnalyticWicket(from, to);
        if (entry !== null) { mixInto(to, from, entry); this.wicketBroken('striker', w.fielderTouched ? 'ball' : 'bowled', time); if (w.stage === 'dead') return; this.deflectOffStumps(); }
      }
      if (!w.broken.bowler && wicketInRange(from, to, -WICKET_Z)) {
        const entry = castAnalyticBowlerWicket(from, to);
        if (entry !== null) { mixInto(to, from, entry); this.wicketBroken('bowler', w.fielderTouched ? 'ball' : 'unfielded', time); if (w.stage === 'dead') return; this.deflectOffStumps(); }
      }
    }
    // Striker's pads (before any bat contact): leg-byes / LBW.
    if (w.stage === 'delivery' && !w.batTouched && !w.bodyTouched) this.padCheck(from, to, time);
    // Crossing the striker's popping crease: wide / height no-ball, and the ball has passed the bat.
    if (!w.creaseChecked && !w.batTouched && from.z < STRIKER_CREASE_Z && to.z >= STRIKER_CREASE_Z) this.creaseCheck(from, to);
    if (w.stage === 'delivery' && !w.batTouched && (to.z > WICKET_Z + 0.15 || w.ball.stopped)) { w.stage = 'in-play'; w.passedT = time; this.nonStrikerHome(); }
    // Fielders: catches / collections.
    if (!ropeTouched && (w.stage === 'in-play' || (w.stage === 'delivery' && w.batTouched))) {
      if (!this.fielderContacts(from, to, time)) this.fielderBodyContact(from, to, time);
    }
    // Boundary (physics plan step 7, Law 19). Touching the rope counts as beyond it. A hit crossing the rope line in the
    // air is not settled yet: it is six where it first lands beyond the rope (or if it touches the rope), and play goes
    // on if it comes back inside (a fielder's parry). A ball that has bounced inside, or been fielded, is four.
    if (w.held < 0 && w.stage !== 'dead') {
      if (!this.jolt && !ropeTouched && sweptRopeTouch(from, to) !== null) ropeTouched = true;
      const decision = boundaryDecision({
        touched: ropeTouched || boardsTouched, beyond: beyondRope(to.x, to.z), overRope: w.overRope,
        airborne: w.batTouched && w.ball.bounces === w.bouncesAtBat && !w.fielderTouched,
        firstLanding: w.batTouched && !w.fielderTouched && w.ball.bounces === w.bouncesAtBat + 1,
        landed: w.batTouched && w.ball.bounces > w.bouncesAtBat,
      });
      w.overRope = decision.overRope;
      const award = decision.award;
      if (award) {
        w.overRope = false;
        w.boundary = award;
        w.crossedAtBoundary = this.crossed();
        this.event({ type: 'boundary', x: to.x, y: to.y, z: to.z, value: w.boundary });
        this.makeDead(award === 6 ? 'six' : 'four');
      }
    }
  }
  private readonly scratchPoint: Point = { x: 0, y: 0, z: 0 };

  /** The backing-up non-striker walks back into the crease once the ball has passed the striker (unless a run starts). */
  private nonStrikerHome(): void {
    const r = this.world.runners[1];
    if (r.state === 'backing-up') { r.target = 'bowler'; r.state = 'running'; r.stateTime = 0; }
  }

  private deflectOffStumps(): void {
    const v = this.world.ball.velocity;
    v.x *= 0.5; v.z *= -0.25; v.y = Math.abs(v.y) * 0.3;
  }

  /** Classic (keyboard) batting has an abstract contact window up to z = 9.65: its pads sit just behind it. */
  private pads() {
    const w = this.world, bodyZ = this.batControl === 'classic' && !this.charged ? Math.max(w.strikerBody.z, 10.05) : w.strikerBody.z;
    return padsFor(w.strikerBody.x, bodyZ, this.hand);
  }

  private readonly padsScratch: Ball = ballAt({ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 0 });
  /** The ball as it flies now, followed to the pads. Reads the match and changes nothing. */
  private padsAhead(time: number): { x: number; y: number; z: number; t: number } | null {
    const w = this.world, a = w.manualArrival;
    if (this.batControl !== 'classic' || w.stage !== 'delivery' || !a || time < a.contact - 0.3 || w.batTouched || w.bodyTouched) return null;
    const probe = copyBall(this.padsScratch, w.ball), pads = this.pads(), from = { ...probe.position };
    for (let i = 0; i < 60 && probe.position.z < WICKET_Z + 0.4 && probe.velocity.z > 0; i++) {
      copyPoint(from, probe.position); advanceBall(probe, STEP, true);
      for (const pad of pads) { const k = padContact(pad, from, probe.position); if (k >= 0) return { ...mixPoint(from, probe.position, k), t: time + (i + k) * STEP }; }
    }
    return null;
  }

  private padCheck(from: Point, to: Point, time: number): void {
    const w = this.world, pads = this.pads();
    for (const pad of pads) {
      const k = padContact(pad, from, to);
      if (k < 0) continue;
      // Beginner auto-hit: a committed swing's bat is in front of the pads, so it meets the ball first. Bring the
      // impact forward to now (struck from where the ball is) instead of an LBW the player could not have avoided.
      const st = w.stroke;
      if (this.autoHit && st && !w.batTouched && st.quality !== 'miss' && st.impactTime > time - STEP) { st.impactTime = Math.min(st.impactTime, time - STEP); return; }
      const impact = mixPoint(from, to, k);
      copyPoint(w.ball.position, impact);
      // Decide LBW from the ball state at impact (predicted path ignores the batter).
      const atImpact = this.scratch2;
      copyBall(atImpact, w.ball);
      const strokeAttempted = w.strokeAttempted || this.batMoving();
      w.lbw = decideLbw({ pitch: w.pitchPoint, impact, ballAtImpact: atImpact, hand: this.hand, batFirst: w.batTouched, strokeAttempted }, this.scratch);
      w.bodyTouched = true;
      if (this.padT < 0) this.padT = time;
      w.strokeAttempted = strokeAttempted;
      this.event({ type: 'pad', x: impact.x, y: impact.y, z: impact.z, detail: w.lbw.reason });
      // Pad deflection: soft, mostly absorbs pace.
      const v = w.ball.velocity;
      const nx = impact.x - pad.x, nz = impact.z - pad.z, nl = Math.hypot(nx, nz) || 1;
      const vn = (v.x * nx + v.z * nz) / nl;
      if (vn < 0) { v.x -= 1.25 * vn * nx / nl; v.z -= 1.25 * vn * nz / nl; }
      v.x *= 0.35; v.z *= 0.35; v.y = Math.abs(v.y) * 0.2;
      if (this.reviews && !w.noBall && !w.wide && !this.innings.freeHitNext) {
        // The umpire says what he thinks he saw. What really happened is kept for a review.
        const at = atTheStumps(atImpact, this.scratch), out = umpireLbw(w.lbw, at, strokeAttempted, () => this.rand());
        w.track.push({ ...impact });
        w.appeal = { kind: 'lbw', onField: out, bat: w.batTouched, tracking: track(w.lbw, at), strokeAttempted, margin: 0, runner: 0, end: 'striker', reason: 'Out: LBW', t: time, close: out || closeLbw(w.lbw, at, strokeAttempted) };
        if (out) this.setDismissal('lbw', 0, 'striker', 'Out: LBW', time);
        else this.event({ type: 'not-out', detail: 'Not out' });
      }
      else if (w.lbw.out) this.setDismissal('lbw', 0, 'striker', w.lbw.reason, time);
      else this.event({ type: 'not-out', detail: w.lbw.reason });
      return;
    }
  }

  private batMoving(): boolean {
    const s = this.batSamples;
    if (s.length < 2) return false;
    const a = s[s.length - 2], b = s[s.length - 1];
    if (b.t <= a.t) return false;
    return Math.hypot(b.tip.x - a.tip.x, b.tip.y - a.tip.y, b.tip.z - a.tip.z) / (b.t - a.t) > 3;
  }

  private creaseCheck(from: Point, to: Point): void {
    const w = this.world;
    w.creaseChecked = true;
    const k = (STRIKER_CREASE_Z - from.z) / Math.max(1e-6, to.z - from.z);
    const x = from.x + (to.x - from.x) * k, y = from.y + (to.y - from.y) * k;
    const bounced = w.ball.bounces > 0;
    if (!bounced && y > WAIST_HEIGHT && !w.noBall) { w.noBall = true; w.calls.push('no-ball'); this.event({ type: 'no-ball', detail: 'full toss above waist height', value: y }); }
    if (bounced && y > HEAD_HEIGHT && !w.noBall) { w.noBall = true; w.calls.push('no-ball'); this.event({ type: 'no-ball', detail: 'over head height', value: y }); }
    if (w.noBall || w.bodyTouched) return;
    // Wide (Law 22 / limited-overs guideline): out of reach of the striker in a normal guard position.
    const side = x * this.hand;
    const batNear = this.batSamples.length > 0 && Math.abs(this.batSamples[this.batSamples.length - 1].grip.x - x) < 0.75;
    // A batter who has moved toward the ball brings it within reach; moving away from it does not make it a wide.
    const moved = this.shift * this.hand;
    const offWide = side > WIDE_GUIDE_X + Math.max(0, moved);
    const legWide = side < -(WICKET_WIDTH / 2 + BALL_RADIUS + 0.35) + Math.min(0, moved);
    if ((offWide || legWide) && !batNear && !w.strokeAttempted) { w.wide = true; w.calls.push('wide'); this.event({ type: 'wide', x, y, z: STRIKER_CREASE_Z }); }
  }

  /** Bat (live or classic) made contact: set the struck ball state. */
  private strike(t: number, point: Point, velocity: Point, spin: Point, quality: ContactQuality): void {
    const w = this.world;
    resetBall(w.ball, point, velocity, 0, 0, spin);
    w.ball.pitch = PITCHES[this.pitchKind]; w.ball.outfield = OUTFIELDS[this.outfieldKind];
    w.batTouched = true;
    w.bouncesAtBat = 0;
    w.contactT = t;
    w.contactQuality = quality;
    w.launchVelocity = { ...velocity };
    copyPoint(w.hitOrigin, point);
    w.stage = 'in-play';
    w.passedT = t;
    w.nextPlanT = 0;
    // The ball was hit: the backing-up non-striker stays out, ready to run (walking back in here threw away the start
    // real non-strikers rely on). He only walks back when the ball passes the striker unhit.
    this.event({ type: 'bat', x: point.x, y: point.y, z: point.z, value: Math.hypot(velocity.x, velocity.y, velocity.z), detail: quality });
  }

  // ------------------------------------------------------------------------------------------------------------
  // Live bat
  // ------------------------------------------------------------------------------------------------------------

  /**
   * Live mode: one tracked bat pose in world metres. `lagSeconds` is the camera capture-to-now delay; the sample is
   * placed at that past time and swept against the recorded ball path (latency compensation). Untrusted samples and
   * samples older than MAX_INPUT_LAG break the sweep (they can never create contact).
   */
  /**
   * Live mode: a camera frame was processed but gave no usable bat (hands hidden, another body, motion blur...).
   * Normally an untrusted marker goes in at the last bat position, so no contact can be swept across the moment
   * tracking was lost (a bat reappearing on the other side of the ball cannot "teleport" through it).
   * Playability V4: the marker is decided when the next sample arrives (nothing is swept before that). A single lost
   * frame inside a swing that continues on its path is bridged (see batSample: BLUR_BRIDGE), because on a laptop at
   * ~10 poses/s the fastest part of a real swing is exactly the frame that blurs out.
   */
  batLost(lagSeconds = 0): void {
    if (this.batControl !== 'live') return;
    const prev = this.batSamples.at(-1);
    if (!prev) return;
    const now = this.world.tick * STEP + this.remainder;
    const t = now - Math.min(MAX_INPUT_LAG, Math.max(0, Number.isFinite(lagSeconds) ? lagSeconds : 0));
    if (t <= prev.t) return;
    // Counted now (the verdict may be decided before another sample arrives); taken back if the frame is bridged.
    const counted = (this.phase === 'bowling' || this.phase === 'flight') && this.inContactWindow(t);
    if (counted) this.rejects.lost++;
    if (this.pendingLost) { this.pendingLost.count++; return; }
    this.pendingLost = { t, count: 1, counted };
  }

  /** Apply a pending tracking loss before `next` (a new bat sample): bridged, or an untrusted marker as before. */
  private settleLost(next: BatSample): void {
    const lost = this.pendingLost;
    if (!lost) return;
    this.pendingLost = null;
    const prev = this.batSamples.at(-1), pp = this.batSamples.length >= 2 ? this.batSamples[this.batSamples.length - 2] : null;
    if (prev && pp && lost.count === 1 && next.trusted && prev.trusted && pp.trusted && next.t - prev.t <= BLUR_BRIDGE.maxGap) {
      const d1 = prev.t - pp.t, d2 = next.t - prev.t;
      const vb = { x: (prev.tip.x - pp.tip.x) / d1, y: (prev.tip.y - pp.tip.y) / d1, z: (prev.tip.z - pp.tip.z) / d1 };
      const va = { x: (next.tip.x - prev.tip.x) / d2, y: (next.tip.y - prev.tip.y) / d2, z: (next.tip.z - prev.tip.z) / d2 };
      const sb = Math.hypot(vb.x, vb.y, vb.z), sa = Math.hypot(va.x, va.y, va.z);
      if (sb >= BLUR_BRIDGE.minSpeed && sa > 1e-6 && (vb.x * va.x + vb.y * va.y + vb.z * va.z) / (sb * sa) >= BLUR_BRIDGE.minCos) {
        this.bridged++;
        if (lost.counted) this.rejects.lost--;
        return; // a continuing swing: sweep straight across the blurred frame
      }
    }
    if (prev && lost.t > prev.t) {
      this.batSamples.push({ t: lost.t, grip: { ...prev.grip }, tip: { ...prev.tip }, trusted: false });
      if (this.batSamples.length > 32) this.batSamples.shift();
    }
  }

  /** Samples that matter for contact: from release until the latest possible (late-compensated) contact. */
  private inContactWindow(t: number): boolean {
    const w = this.world, d = this.delivery;
    if (w.releasedT < 0 || t < w.releasedT || !d) return false;
    return t <= d.lastContactTime + LIVE_GRACE && !w.batTouched;
  }

  batSample(grip: Point, tip: Point, lagSeconds = 0, trusted = true, body?: { x: number; z: number; ground: number },
    source: 'camera' | 'phone' = 'camera'): void {
    if (this.batControl !== 'live') return;
    const w = this.world;
    const now = w.tick * STEP + this.remainder;
    const okLag = Number.isFinite(lagSeconds) && lagSeconds >= 0 && lagSeconds <= MAX_INPUT_LAG;
    const lag = okLag ? lagSeconds : Math.min(MAX_INPUT_LAG, Math.max(0, Number.isFinite(lagSeconds) ? lagSeconds : 0));
    const valid = [grip.x, grip.y, grip.z, tip.x, tip.y, tip.z].every(Number.isFinite);
    if (!valid) return;
    const sample: BatSample = { t: now - lag, grip: { ...grip }, tip: { ...tip }, trusted: trusted && okLag };
    if (source !== this.batSource) {
      // A handoff is a new measurement, not a high-speed sweep from the
      // previous controller's blade. Ignore packets older than the last bat.
      if (sample.t <= (this.batSamples.at(-1)?.t ?? -Infinity)) return;
      this.resetBatSweep();
      this.batSource = source;
    }
    this.settleLost(sample);
    const prev = this.batSamples.at(-1);
    // Unsupported movement: a chord faster than any human swing (toe or grip > MAX_CHORD_SPEED between two poses) is a
    // tracking jump (hands swapped, another body, a misdetection), never a stroke: the sample cannot create contact.
    let implausible = false;
    if (prev && prev.trusted && sample.trusted && sample.t > prev.t) {
      const dt = sample.t - prev.t;
      const v = Math.max(Math.hypot(tip.x - prev.tip.x, tip.y - prev.tip.y, tip.z - prev.tip.z), Math.hypot(grip.x - prev.grip.x, grip.y - prev.grip.y, grip.z - prev.grip.z)) / dt;
      const k = Math.max(0.25, Math.min(1, Number.isFinite(this.inputTimeScale) ? this.inputTimeScale : 1));
      if (v > MAX_CHORD_SPEED / k) { sample.trusted = false; implausible = true; }
      // Impossible acceleration: the grip's velocity changing faster than any swing can (a tracking glitch out and back).
      const pp = this.batSamples.length >= 2 ? this.batSamples[this.batSamples.length - 2] : null;
      if (!implausible && pp && pp.trusted && prev.t > pp.t) {
        const d1 = prev.t - pp.t, v1x = (prev.grip.x - pp.grip.x) / d1, v1y = (prev.grip.y - pp.grip.y) / d1, v1z = (prev.grip.z - pp.grip.z) / d1;
        const v2x = (grip.x - prev.grip.x) / dt, v2y = (grip.y - prev.grip.y) / dt, v2z = (grip.z - prev.grip.z) / dt;
        if (Math.hypot(v2x - v1x, v2y - v1y, v2z - v1z) / ((d1 + dt) / 2) > MAX_GRIP_ACCEL / (k * k)) { sample.trusted = false; implausible = true; }
      }
    }
    if (prev && sample.t <= prev.t) { this.rejects['out-of-order']++; return; } // duplicate / out-of-order
    this.batSamples.push(sample);
    if (this.batSamples.length > 32) this.batSamples.shift();
    if (body && [body.x, body.z, body.ground].every(Number.isFinite)) {
      // Motion V3: the tracked body position (pads, LBW) and, while the striker is set, the crease position (stumping).
      w.strikerBody.x = Math.max(-1.4, Math.min(1.4, body.x));
      w.strikerBody.z = Math.max(8.0, Math.min(10.6, body.z));
      const r = w.runners[0];
      if (r.state === 'set') { r.z = w.strikerBody.z; r.ground = Math.max(7.5, Math.min(10.6, body.ground)); }
    } else {
      // The striker's body follows the bat (same rule the renderer uses) -> pads move with the player.
      const k = 0.5;
      w.strikerBody.x += (Math.max(-1.4, Math.min(1.4, grip.x - this.hand * 0.42)) - w.strikerBody.x) * k;
      w.strikerBody.z += (Math.max(9.0, Math.min(10.1, grip.z + 0.38)) - w.strikerBody.z) * k;
    }
    // A stall longer than MAX_SWEEP_GAP is never swept. It is counted when the unswept interval overlaps the contact
    // window, even if the late sample arrives after the delivery resolved (the player should hear it was a stall).
    if (prev && sample.t - prev.t > MAX_SWEEP_GAP && w.releasedT >= 0 && this.delivery
      && prev.t <= this.delivery.lastContactTime + LIVE_GRACE && sample.t >= w.releasedT) this.rejects.gap++;
    if (!prev || this.phase !== 'bowling' && this.phase !== 'flight') return;
    if (sample.t < w.releasedT || w.releasedT < 0) { this.rejects['before-release']++; return; } // before this delivery's release
    // Reasons are counted only inside the contact window, so a player turning to watch the ball after it passed is
    // not told "tracking lost" for an honest miss.
    const counted = this.inContactWindow(sample.t);
    if (counted && implausible) this.rejects.implausible++;
    else if (counted && !okLag) this.rejects.stale++;
    else if (counted && !sample.trusted) this.rejects.untrusted++;
    if (sample.t - prev.t > MAX_SWEEP_GAP) return; // stall: the path between is unknown (counted above)
    if (this.jolt && prev.trusted && sample.trusted) this.joltBatPose = batBodyPose(prev, sample, BAT_BOX_LENGTH);
    this.hitWicketCheck(sample);
    // A pending (not yet final) unstruck outcome can still be overturned by an earlier, late-arriving contact.
    if (w.batTouched || w.stroke || w.stage === 'dead' || w.stage === 'result') return;
    if (w.stage !== 'delivery' && !(w.stage === 'in-play' && now - w.passedT <= LIVE_GRACE + 0.05)) return;
    const jolt = this.jolt;
    const options = { assist: this.assist, hand: this.hand };
    const log = CricketGame.attemptLog;
    const hit = jolt
      ? crossCheckContact(prev, sample, this.ballHistory, options, (from, to) => jolt.castBat(from, to),
        log ? event => (log.batContacts ??= []).push(event) : undefined)
      : sweepContact(prev, sample, this.ballHistory, options);
    if (!hit || hit.t < w.releasedT) return;
    this.applyLiveHit(hit, now);
  }

  private hitWicketCheck(s: BatSample): void {
    const w = this.world;
    if (w.dismissal || w.stage === 'dead' || w.broken.striker || w.runActive || !s.trusted) return;
    if (w.batTouched && w.tick * STEP - w.contactT > 0.8) return;
    const dir = sampleDir(s);
    for (let i = 0; i <= 6; i++) {
      const l = BAT_GEOMETRY.shoulder + (BAT_GEOMETRY.toe - BAT_GEOMETRY.shoulder) * i / 6;
      const p = { x: s.grip.x + dir.x * l, y: s.grip.y + dir.y * l, z: s.grip.z + dir.z * l };
      if (Math.abs(p.x) <= WICKET_WIDTH / 2 + 0.03 && p.y <= WICKET_HEIGHT && p.y >= 0 && Math.abs(p.z - WICKET_Z) <= 0.05) {
        this.jolt?.removeBail('striker');
        this.event({ type: 'wicket-broken', end: 'striker', detail: 'bat' });
        w.broken.striker = true;
        this.setDismissal('hit-wicket', 0, 'striker', 'Bat broke the wicket', w.tick * STEP);
        return;
      }
    }
  }

  /**
   * One consistent correction for late input: restore the newest checkpoint at or before `t`, apply the input there,
   * then re-simulate in normal fixed steps up to the present. The displayed ball blends from where it was shown into
   * the corrected path (no visible teleport). Returns false when no checkpoint covers `t`.
   */
  private replayFrom(t: number, apply: () => void): boolean {
    let base: World | null = null;
    for (let i = this.checkpoints.length - 1; i >= 0; i--) {
      if (this.checkpoints[i].tick * STEP <= t + 1e-9) { base = this.checkpoints[i]; break; }
    }
    const nowTick = this.world.tick;
    if (!base || base.tick > nowTick) return false;
    const shown = this.ballAtNow();
    const rewound = base.tick < nowTick;
    if (rewound) {
      this.world = cloneWorld(base);
      this.jolt?.restore(this.joltCheckpoints.get(base) ?? null);
      while (this.checkpoints.length && this.checkpoints.at(-1)!.tick >= base.tick) {
        const old = this.checkpoints.pop()!;
        this.jolt?.recycle(this.joltCheckpoints.get(old) ?? null);
        this.joltCheckpoints.delete(old);
      }
      this.phase = this.world.stage === 'in-play' ? 'flight' : 'bowling';
    }
    apply();
    while (this.world.tick < nowTick && active(this.phase) && this.phase !== 'result') { this.tick(); this.syncPhase(); }
    this.syncPhase();
    if (rewound) {
      this.event({ type: 'correction', detail: 'latency rewind', value: (nowTick - base.tick) * STEP });
      const after = this.world.ball.position;
      this.displayOffset = { x: shown.x - after.x, y: shown.y - after.y, z: shown.z - after.z };
    }
    return true;
  }

  private applyLiveHit(hit: LiveHit, _now: number): void {
    const ok = this.replayFrom(hit.t, () => {
      const w = this.world;
      const d = this.delivery!;
      const lateWindow = Math.min(this.lateWin, d.lastContactTime - d.contactTime);
      const timing = classifyTiming(hit.t - d.contactTime, this.earlyWin, lateWindow);
      let ballVel = this.ballHistory[0]?.velocity ?? w.ball.velocity;
      for (const h of this.ballHistory) if (h.t <= hit.t) ballVel = h.velocity;
      const res = respond(hit, ballVel, w.ball.spin, timing === 'perfect' ? 'perfect' : 'good');
      const batSpeed = Math.hypot(hit.batVelocity.x, hit.batVelocity.y, hit.batVelocity.z);
      w.shot = this.liveShot;
      w.strokeAttempted = true;
      w.stroke = null;
      this.strike(hit.t, hit.point, res.velocity, res.spin, res.quality);
      // The world is at tick time T <= hit.t: place the struck ball as if launched (hit.t - T) earlier so the next fixed
      // step lands exactly on the true trajectory (linear back-extrapolation over < 1 step: sub-millimetre error).
      const back = hit.t - w.tick * STEP;
      w.ball.position.x -= res.velocity.x * back; w.ball.position.y -= res.velocity.y * back; w.ball.position.z -= res.velocity.z * back;
      copyPoint(w.prevBall, w.ball.position);
      w.liveContact = { time: hit.t, point: { ...hit.point }, batSpeed, quality: res.quality, exitSpeed: Math.hypot(res.velocity.x, res.velocity.y, res.velocity.z), region: res.region };
      w.contact = {
        time: hit.t, point: { ...hit.point }, surface: { ...hit.surface }, normal: { ...hit.normal }, face: { ...hit.face }, axis: { ...hit.axis }, grip: { ...hit.grip },
        region: res.region, batVelocity: { ...hit.batVelocity }, exitVelocity: { ...res.velocity }, restitution: res.restitution, effectiveMass: res.effectiveMass,
        batSpeed, exitSpeed: Math.hypot(res.velocity.x, res.velocity.y, res.velocity.z), quality: res.quality,
      };
      this.setVerdict(contactVerdict({ quality: res.quality, timing: hit.t - d.contactTime, early: this.earlyWin, late: lateWindow, region: res.region, batSpeed, exitSpeed: w.contact.exitSpeed }), hit.t);
    });
    if (!ok) this.event({ type: 'not-out', detail: 'late bat sample outside the rewind window ignored' });
  }

  // ------------------------------------------------------------------------------------------------------------
  // Fielding
  // ------------------------------------------------------------------------------------------------------------

  private ballInPlay(): boolean { const w = this.world; return w.stage === 'in-play' && w.held < 0; }

  private stepFielders(dt: number): void {
    const w = this.world;
    const time = w.tick * STEP;
    const struckOrPassed = w.stage === 'in-play';
    // Plan at 15 Hz while the ball is free in play.
    if (this.ballInPlay() && time >= w.nextPlanT) { this.plan(time); w.nextPlanT = time + PLAN_INTERVAL; }
    if (w.stage === 'delivery' && time >= w.nextPlanT) { this.keeperTrack(time); w.nextPlanT = time + PLAN_INTERVAL; }
    for (const f of w.fielders) {
      if (f.state === 'split' && f.stateTime >= SPLIT_STEP_SECONDS - 1e-9) { f.state = f.role === 'keeper' ? 'keep' : 'ready'; f.stateTime = 0; }
      if (f.state === 'follow-through' && f.stateTime > 0.8) { f.state = struckOrPassed ? 'cover-stumps' : 'ready'; f.stateTime = 0; }
      if (f.state === 'recover' && f.stateTime > 0.9) { f.state = 'ready'; f.stateTime = 0; }
      if (f.state === 'dive' && f.stateTime > 0.45) { f.state = 'recover'; f.stateTime = 0; }
      if (f.state === 'long-barrier' && !f.hasBall && f.stateTime > 0.55) { f.state = 'ready'; f.stateTime = 0; }
      if (f.state === 'catch' || f.state === 'collect' || f.state === 'slide' || (f.state === 'long-barrier' && f.hasBall)) {
        if (f.stateTime > gatherDuration(f)) {
          f.state = f.hasBall ? 'prepare-throw' : 'recover';
          f.stateTime = 0;
        }
      }
      // Round 3: a ring fielder with the batters mid-run picks up and throws in one motion (~0.3 s, the classic
      // direct-hit run out); otherwise the full set (0.35 s + accuracy term) before the throw.
      if (f.hasBall && f.state === 'prepare-throw' && f.stateTime > (this.quickRelease(f) ? 0.08 : 0.35 + (1 - f.params.throwAccuracy) * 0.4)) this.decideThrow(f, time);
      if (f.state === 'throw' && f.stateTime > 0.22 && f.hasBall) this.releaseThrow(f, time);
      if (f.state === 'throw' && !f.hasBall && f.stateTime > 0.6) { f.state = 'ready'; f.stateTime = 0; }
      if (f.state === 'bowl') { f.stateTime += dt; continue; }
      // Wicket at the stumps: a fielder holding the ball near a wicket breaks it if a batter is out of ground there.
      if (f.hasBall) this.tryBreakWicket(f, time);
      this.oacSteer(f, time);
      moveFielder(f, w.fielders, dt, f.state === 'walk-in' ? WALK_IN_SPEED : f.state === 'return' ? 5.5 : undefined, w.ball.position);
    }
  }

  /**
   * Physics plan step 8: the primary fielder under a skier runs by optical acceleration cancellation (fielding.ts
   * oacVelocity) until OAC_HANDOVER s before the planned catch; then the intercept plan's exact point takes over (hands
   * placement). The gaze memory lives in the world (cloned with checkpoints: rewinds stay deterministic).
   */
  private oacSteer(f: Fielder, time: number): void {
    const w = this.world, plan = this.plans[f.id];
    const skier = f.id === w.primary && !!plan?.catchable && w.batTouched && w.ball.bounces === w.bouncesAtBat && !w.fielderTouched && w.held < 0;
    if (!skier || f.state === 'dive' || f.state === 'slide' || f.state === 'long-barrier' || !(plan.t - time > OAC_HANDOVER)) { if (w.oac[f.id]) delete w.oac[f.id]; return; }
    const mem = (w.oac[f.id] ??= oacMemory());
    const v = oacVelocity(mem, f, w.ball.position, time);
    if (!v) return;
    f.targetX = f.x + v.vx * 0.5; f.targetZ = f.z + v.vz * 0.5; f.runThrough = false;
  }

  private keeperTrack(time: number): void {
    const w = this.world;
    const keeper = w.fielders.find(f => f.role === 'keeper');
    if (!keeper) return;
    predictBall(w.ball, time, this.scratch, this.predicted);
    // Move laterally to where the ball will pass the keeper's line.
    for (let i = 1; i < this.predicted.length; i++) {
      const a = this.predicted[i - 1], b = this.predicted[i];
      if (a.z < keeper.homeZ && b.z >= keeper.homeZ) {
        const k = (keeper.homeZ - a.z) / (b.z - a.z);
        keeper.targetX = Math.max(-2.5, Math.min(2.5, a.x + (b.x - a.x) * k));
        keeper.targetZ = keeper.homeZ;
        keeper.runThrough = false;
        break;
      }
    }
    void time;
  }

  /**
   * A throw on its way in, until it has gone past the stumps (or the relay man) or lost its pace. Only the man it is
   * thrown to takes it: the others let it go through instead of cutting it off (they stopped one throw in four).
   */
  private throwComing(): ThrowInfo | null {
    const w = this.world, ti = w.throwInfo;
    if (!ti || w.held >= 0) return null;
    const p = w.ball.position, v = w.ball.velocity, to = ti.relay ? w.fielders[ti.receiver] : null;
    const x = to ? to.x : 0, z = to ? to.z : ti.end === 'striker' ? WICKET_Z : -WICKET_Z;
    const speed = Math.hypot(v.x, v.z);
    if (speed < 5) return null;
    // Metres still to go along its path; a little past the line is still his to take.
    return ((x - p.x) * v.x + (z - p.z) * v.z) / speed > -1.2 ? ti : null;
  }

  /** The man who goes to an end's stumps: the keeper or bowler, or whoever gets there well before him. */
  private coverFor(end: 'striker' | 'bowler', busy: (f: Fielder) => boolean): Fielder | null {
    const z = end === 'striker' ? WICKET_Z : -WICKET_Z;
    let best: Fielder | null = null, bt = Infinity;
    for (const f of this.world.fielders) {
      if (busy(f) || f.hasBall) continue;
      const own = f.role === (end === 'striker' ? 'keeper' : 'bowler');
      if (!own && f.role !== 'fielder') continue;
      const t = timeToReach(f, 0, z, 0) + (own ? 0 : 0.6);
      if (t < bt) { bt = t; best = f; }
    }
    return best;
  }
  private goToStumps(f: Fielder, end: 'striker' | 'bowler'): void {
    f.state = 'cover-stumps'; f.runThrough = false;
    f.targetX = (end === 'striker' ? 0.4 : -0.5) * this.hand; f.targetZ = end === 'striker' ? WICKET_Z + 0.6 : -WICKET_Z - 0.6;
  }

  private plan(time: number): void {
    const w = this.world;
    predictBall(w.ball, time, this.scratch, this.predicted);
    const reactionFrom = w.batTouched ? w.contactT : w.passedT, coming = this.throwComing();
    this.plans = w.fielders.map(f => {
      if ((coming && f.id !== coming.receiver) || f.state === 'recover' || f.state === 'dive' || f.state === 'slide' || f.state === 'split' || f.state === 'bowl' || (f.state === 'follow-through' && f.stateTime < 0.5) || f.hasBall) {
        return { fielder: f.id, t: Infinity, x: f.x, z: f.z, y: 0, catchable: false, dive: false, feasible: false };
      }
      const reactionLeft = Math.max(0, f.params.reaction - (time - reactionFrom));
      return planIntercept(f, this.predicted, time, reactionLeft, w.batTouched && w.ball.bounces === w.bouncesAtBat && !w.fielderTouched);
    });
    // Primary: earliest feasible interception (not merely the closest fielder); else the fastest to the ball's end.
    let best = -1, bestT = Infinity;
    for (const p of this.plans) if (p.feasible && p.t < bestT) { bestT = p.t; best = p.fielder; }
    if (best < 0) {
      for (const p of this.plans) {
        if (!Number.isFinite(p.t)) continue;
        const f = w.fielders[p.fielder];
        const tt = timeToReach(f, p.x, p.z, 0);
        if (tt < bestT) { bestT = tt; best = p.fielder; }
      }
    }
    // Hysteresis: keep the current primary unless the new one is clearly better.
    if (w.primary >= 0 && best !== w.primary) {
      const cur = this.plans[w.primary];
      if (cur && Number.isFinite(cur.t) && (cur.feasible || !this.plans[best]?.feasible) && cur.t <= bestT + 0.25) best = w.primary;
    }
    w.primary = best;
    // A ball nobody touched on its way into the keeper's gloves is his alone: the slips stay down where they are. (They ran behind him, or in
    // to the stumps, at every ball that was left.) Should he miss it, the next plan sends them after it.
    const through = !w.batTouched && !w.bodyTouched && best >= 0 && w.fielders[best].role === 'keeper' && !!this.plans[best]?.feasible;
    // Secondary: back up behind the primary's interception when the ball is quick or the primary may not get there.
    let second = -1, secondT = Infinity;
    const pp = best >= 0 ? this.plans[best] : null;
    if (!coming && !through) for (const p of this.plans) {
      const f = w.fielders[p.fielder];
      if (p.fielder === best || f.role === 'keeper' || !Number.isFinite(p.t)) continue;
      const tt = timeToReach(f, pp ? pp.x : p.x, pp ? pp.z : p.z, 0);
      if (tt < secondT) { secondT = tt; second = p.fielder; }
    }
    w.secondary = second;
    const vx = w.ball.velocity.x, vz = w.ball.velocity.z, vh = Math.hypot(vx, vz) || 1;
    // Somebody is always over each set of stumps for the throw: when the keeper or the bowler goes for the ball, the
    // nearest free man runs in.
    const busy = (f: Fielder) => f.id === best || f.id === second || f.state === 'recover' || f.state === 'dive' || f.state === 'slide' || f.state === 'throw';
    const atStriker = through || coming?.end === 'striker' && !coming.relay ? null : this.coverFor('striker', busy);
    const atBowler = coming?.end === 'bowler' && !coming.relay ? null : this.coverFor('bowler', f => busy(f) || f === atStriker);
    for (const f of w.fielders) {
      if (f.hasBall || f.state === 'recover' || f.state === 'dive' || f.state === 'slide' || f.state === 'split' || f.state === 'long-barrier'
        || f.state === 'catch' || f.state === 'collect' || f.state === 'throw' || f.state === 'prepare-throw') continue;
      if (f.state === 'follow-through' && f.stateTime < 0.5) continue;
      const p = this.plans[f.id];
      // He waits over the stumps and lets the throw come to him; he moves only for one that is off line.
      if (coming && f.id === coming.receiver && !coming.relay) {
        this.goToStumps(f, coming.end);
        const z = coming.end === 'striker' ? WICKET_Z : -WICKET_Z;
        let q = null, near = 8;
        for (const o of this.predicted) { const d = Math.hypot(o.x, o.z - z); if (d < near && o.y < 2.2) { near = d; q = o; } }
        if (q && near > 0.6) { f.targetX = q.x; f.targetZ = q.z; }
        continue;
      }
      if (coming && f.state === 'back-up') {
        // Behind the stumps on the line the ball is really on.
        const x = 0, z = coming.end === 'striker' ? WICKET_Z : -WICKET_Z, b = w.ball.position;
        const on = Math.max(0, (x - b.x) * vx / vh + (z - b.z) * vz / vh) + 9;
        if (!coming.relay) { f.targetX = b.x + vx / vh * on; f.targetZ = b.z + vz / vh * on; }
        continue;
      }
      if (f.id === best && p) {
        if (this.tryLongBarrier(f, vh)) continue;
        f.state = p.feasible ? (p.catchable ? 'catch' : 'intercept') : 'chase';
        if (f.state === 'catch') f.state = 'intercept';
        // A catch with time to spare is taken settled (arrive and wait); run through only when it is a race.
        const slack = p.feasible ? p.t - time - timeToReach(f, p.x, p.z, 0) : -1;
        f.targetX = p.x; f.targetZ = p.z; f.runThrough = !p.feasible || (p.catchable && slack < 0.25); f.planTime = p.t;
        // Dive when the plan needs it and the ball is about to arrive; never at a throw coming in (it is taken standing).
        if (p.dive && p.t - time < 0.4 && !w.throwInfo) {
          const dx = p.x - f.x, dz = p.z - f.z, d = Math.hypot(dx, dz) || 1;
          f.state = 'dive'; f.stateTime = 0; f.diveX = dx / d; f.diveZ = dz / d; f.lastAction = 'dived';
          this.event({ type: 'dive', fielder: f.id, x: f.x, z: f.z });
        }
      } else if (f.id === second && pp && (vh > 10 || !pp.feasible)) {
        f.state = 'back-up'; f.targetX = pp.x + vx / vh * 6; f.targetZ = pp.z + vz / vh * 6; f.runThrough = false;
      } else if (f === atStriker || f === atBowler) {
        this.goToStumps(f, f === atStriker ? 'striker' : 'bowler');
      } else {
        if (f.state !== 'anticipate') { f.targetX = f.x; f.targetZ = f.z; }
        f.state = 'anticipate';
        f.runThrough = false;
      }
    }
  }

  private tryLongBarrier(f: Fielder, speed: number): boolean {
    const w = this.world, ball = w.ball;
    if (!w.batTouched || w.throwInfo || !ball.grounded || speed <= 12 || FIELD_POSITIONS[f.position].ring !== 'outer'
      || Math.hypot(f.vx, f.vz) > 3) return false;
    const dx = f.x - ball.position.x, dz = f.z - ball.position.z;
    const vx = ball.velocity.x / speed, vz = ball.velocity.z / speed;
    const ahead = dx * vx + dz * vz;
    if (ahead <= 0 || ahead > speed * 0.4 || Math.abs(dx * vz - dz * vx) > 0.6) return false;
    f.state = 'long-barrier'; f.stateTime = 0;
    f.targetX = f.x; f.targetZ = f.z; f.runThrough = false;
    f.vx = 0; f.vz = 0;
    f.facing = Math.atan2(-vx, -vz);
    return true;
  }

  private fielderContacts(from: Point, to: Point, time: number): boolean {
    const w = this.world;
    if (w.held >= 0) return true;
    const speed = Math.hypot(w.ball.velocity.x, w.ball.velocity.y, w.ball.velocity.z), coming = this.throwComing();
    // Catch chance (Law 33): struck ball not grounded since the bat and never yet held by a fielder. A ball that bounced
    // off a fielder's hands (a drop) is still catchable; a throw is not.
    const inAir = w.batTouched && w.ball.bounces === w.bouncesAtBat && !w.possessed;
    // Live grace: an unstruck ball cannot be finally taken by the keeper before late bat samples are in.
    for (const f of w.fielders) {
      if (f.hasBall || f.state === 'recover' || f.state === 'split' || f.state === 'slide' || f.state === 'bowl' || (f.state === 'follow-through' && f.stateTime < 0.3)) continue;
      if (w.throwInfo && w.throwInfo.thrower === f.id && time - w.throwInfo.t < 0.5) continue;
      if (coming && f.id !== coming.receiver) continue;
      const diving = f.state === 'dive';
      // Law 19.5 (physics plan step 8): at the rope a fielder can leap for a catch beyond the rope line.
      const nearRope = inAir && beyondRope(f.x, f.z, -1.5);
      const reach = f.params.reach + (diving ? f.params.diveReach * Math.min(1, f.stateTime / 0.25) : 0) + (nearRope ? ROPE_LEAP : 0);
      const centre = diving ? { x: f.x + f.diveX * 0.4, z: f.z + f.diveZ * 0.4 } : undefined;
      const maxH = inAir ? 2.45 : 1.6;
      const k = reachContact(f, from, to, reach, maxH, centre);
      if (k < 0) continue;
      // Still coming at him: he has it when it gets to his hands, or where it passes closest, not when it enters his
      // reach. A diving man used to own a fast ball 2.5 m in front of him.
      if (k === 1 && !w.ball.stopped && Math.hypot(to.x - (centre?.x ?? f.x), to.z - (centre?.z ?? f.z)) > HANDS_REACH) continue;
      const at = mixPoint(from, to, k);
      // A settled fielder under a dropping ball lets it come down to the hands (chest height) instead of snatching at
      // it overhead as it enters reach (round 2: every skier was taken at 2.3-2.45 m).
      if (inAir && at.y > 1.7 && w.ball.velocity.y < 0 && Math.hypot(f.vx, f.vz) < 2 && !diving) continue;
      const dx = at.x - (centre?.x ?? f.x), dz = at.z - (centre?.z ?? f.z);
      // Stretch = how far to the side of the fielder the ball's path passes (closest approach), not its distance when it
      // first enters reach: a ball rolling straight at a fielder enters reach ~0.85 m in front, which counted as a
      // full-stretch take (realism loop 1: 92 of 141 ground attempts were "full stretch").
      const bvx = w.ball.velocity.x, bvz = w.ball.velocity.z, bv = Math.hypot(bvx, bvz);
      const side = bv > 1 ? Math.abs(dx * bvz - dz * bvx) / bv : Math.hypot(dx, dz);
      const stretch = Math.min(Math.hypot(dx, dz), side) / Math.max(0.1, reach);
      const rel = Math.hypot(w.ball.velocity.x - f.vx, w.ball.velocity.z - f.vz);
      // Physics plan step 8: a catch's difficulty comes from the ball's speed relative to the hands (3D), not its
      // absolute speed (running with a skier makes it easier; running into a hot return catch harder).
      const relHands = Math.hypot(w.ball.velocity.x - f.vx, w.ball.velocity.y, w.ball.velocity.z - f.vz);
      const catching = inAir;
      // Realism loop 1: a throw coming in is taken with the hands like a catch (keeper / bowler at the stumps), standing:
      // it was fielded as a ground ball with a dive and fumbled again and again (the 'won't return the ball' bug).
      // Round 2: the keeper taking an unhit delivery off the ground is a take in the gloves (catching hands), not ground
      // fielding: 13 of 86 regulation takes were fumbled.
      const takingThrow = (!!w.throwInfo || (f.role === 'keeper' && !w.batTouched && at.y > 0.12)) && !catching;
      const barrier = f.state === 'long-barrier' && !catching && !takingThrow && at.y < 0.35;
      const sliding = !catching && !w.throwInfo && w.ball.grounded && (f.state === 'chase' || f.state === 'intercept')
        && FIELD_POSITIONS[f.position].ring === 'outer' && Math.hypot(f.vx, f.vz) >= 4 && beyondRope(f.x, f.z, -4);
      const skill = catching || takingThrow ? f.params.catchSkill : f.params.groundSkill;
      // Waiting over the stumps is not a hot return catch off his own bowling: any man there has safe hands.
      const p = takingThrow ? attemptProbability(Math.max(0.9, skill + 0.06), Math.min(speed, 20), stretch * 0.7, 0.9, false, true)
        : Math.min(0.985, attemptProbability(skill, catching ? relHands : rel, stretch, at.y, diving, catching) + (barrier ? 0.12 : 0));
      const ok = this.rand() < p;
      if (CricketGame.attemptLog) CricketGame.attemptLog.push({ catching, throw: takingThrow, p: +p.toFixed(2), ok, dive: diving, stretch: +stretch.toFixed(2), speed: +(catching ? speed : rel).toFixed(1), height: +at.y.toFixed(2), role: f.role, position: f.position });
      copyPoint(w.ball.position, at);
      w.fielderTouched = true;
      // Law 19.5: a catch taken beyond the rope line, or with the fielder's momentum carrying him over it, cannot be
      // completed inside the boundary: he parries the ball back into the field (it can still be caught, by anyone).
      const outward = (f.x * f.vx + f.z * f.vz) / Math.max(1e-6, Math.hypot(f.x, f.z));
      if (ok && catching && (beyondRope(at.x, at.z) || (beyondRope(f.x, f.z, -0.8) && outward > 2.5))) {
        const r = Math.max(1e-6, Math.hypot(at.x, at.z));
        w.ball.velocity.x = -at.x / r * 5; w.ball.velocity.z = -at.z / r * 5; w.ball.velocity.y = 3.5;
        w.ball.spin.x = 0; w.ball.spin.y = 0; w.ball.spin.z = 0;
        f.lastAction = 'parried';
        this.event({ type: 'parry', fielder: f.id, x: at.x, y: at.y, z: at.z });
        return false;
      }
      if (ok) {
        f.hasBall = true; w.held = f.id; w.heldSinceT = time; w.possessed = true; w.throwRuns = null;
        f.state = catching ? 'catch' : sliding ? 'slide' : barrier ? 'long-barrier' : 'collect';
        f.stateTime = 0; f.lastAction = catching ? 'caught' : 'collected';
        if (w.throwInfo) w.throwInfo = null;
        if (f.role === 'keeper' && !w.batTouched) w.keeperCollectedT = time;
        if (catching && w.batTouched) {
          this.event({ type: 'catch', fielder: f.id, x: at.x, y: at.y, z: at.z });
          // A catch is a dismissal only when the ball has not touched the ground since the bat and the delivery allows it.
          const behind = this.reviews > 0 && f.role === 'keeper' && w.contactQuality === 'edge' && !w.noBall && !this.innings.freeHitNext;
          // A thin edge is a small sound: now and then the umpire does not hear it.
          const heard = !behind || this.rand() > .16;
          if (behind) w.appeal = { kind: 'caught', onField: heard, bat: true, tracking: null, strokeAttempted: true, margin: 0, runner: 0, end: 'striker', reason: `Caught by ${f.position}`, t: w.contactT, close: true };
          if (heard) this.setDismissal('caught', 0, 'striker', `Caught by ${f.position}`, time);
          else this.event({ type: 'not-out', detail: 'Not out' });
        } else {
          this.event({ type: 'collect', fielder: f.id, x: at.x, y: at.y, z: at.z });
          // Beaten, taken by the keeper, everybody up: once in a while the umpire hears an edge that was not there.
          if (this.reviews && this.batControl === 'classic' && f.role === 'keeper' && w.stroke?.quality === 'miss' && !w.batTouched && !w.bodyTouched && !w.noBall && !w.wide && !this.innings.freeHitNext && w.ball.bounces <= 1 && at.y > .3 && this.rand() < .05) {
            w.appeal = { kind: 'caught', onField: true, bat: false, tracking: null, strokeAttempted: true, margin: 0, runner: 0, end: 'striker', reason: `Caught by ${f.position}`, t: w.passedT, close: true };
            this.setDismissal('caught', 0, 'striker', `Caught by ${f.position}`, time);
          }
        }
      } else {
        // Dropped / misfielded: the ball deflects off the hands and stays live.
        f.lastAction = catching ? 'dropped' : 'misfield';
        f.state = sliding ? 'slide' : 'recover'; f.stateTime = 0;
        this.event({ type: catching ? 'drop' : 'misfield', fielder: f.id, x: at.x, y: at.y, z: at.z });
        const v = w.ball.velocity;
        const r1 = this.rand() - 0.5, r2 = this.rand();
        v.x = v.x * 0.25 + r1 * 3; v.z = v.z * 0.2 + (r2 - 0.5) * 3; v.y = Math.abs(v.y) * 0.25 + 0.6;
        w.ball.grounded = false; w.ball.stopped = false;
        w.nextPlanT = 0;
      }
      return true;
    }
    return false;
  }

  /** Hands keep their existing fielding rules. A ball that goes past the hands can hit the body. */
  private fielderBodyContact(from: Point, to: Point, time: number): void {
    const jolt = this.jolt;
    const w = this.world;
    if (!jolt || w.ball.stopped || Math.min(from.y, to.y) > 1.8) return;
    let near = false;
    for (const f of w.fielders) {
      const eligible = !f.hasBall && f.state !== 'bowl' && !(f.state === 'follow-through' && f.stateTime < 0.3)
        && (w.throwInfo?.thrower !== f.id || time - w.throwInfo.t >= 0.5)
        && f.x > Math.min(from.x, to.x) - 0.28 && f.x < Math.max(from.x, to.x) + 0.28
        && f.z > Math.min(from.z, to.z) - 0.28 && f.z < Math.max(from.z, to.z) + 0.28;
      jolt.setFielder(f, eligible);
      near ||= eligible;
    }
    if (!near) return;
    const hit = jolt.castBall(from, to, false, true, false);
    if (!hit || !jolt.respond(w.ball, from, to, hit)) return;
    w.fielderTouched = true;
    w.nextPlanT = 0;
    this.event({ type: 'misfield', fielder: hit.target.fielder, x: to.x, y: to.y, z: to.z });
  }

  /**
   * Round 3 footwork: the striker charges down the pitch (CHARGE_M) before the ball pitches. The ball then reaches the bat
   * earlier and fuller (a good length becomes a half-volley; spin is smothered). If the ball beats him he walks back
   * and a keeper standing up can stump him. Returns false when too late (the ball has pitched) or already charged.
   */
  charge(): boolean {
    const w = this.world, d = this.delivery;
    if (!d || this.phase !== 'bowling' || this.charged || w.stroke || w.manualLeave || w.batTouched || w.ball.bounces > 0 || w.stage !== 'delivery') return false;
    const v = Math.max(8, Math.hypot(d.velocity.x, d.velocity.y, d.velocity.z));
    const shift = CHARGE_M / v;
    d.contactTime -= shift; d.lastContactTime -= shift;
    w.strikerBody.z -= CHARGE_M;
    w.runners[0].z -= CHARGE_M;
    this.charged = true;
    if (this.options.manualBatting || this.aiBatter) w.manualArrival = predictArrival(w.ball, w.tick * STEP, CHARGE_M);
    return true;
  }
  get hasCharged(): boolean { return this.charged; }

  /** After a charge, once the ball has gone past (unhit) or the stroke is done without a run, walk back in. */
  private chargeReturn(dt: number): void {
    const w = this.world, r = w.runners[0];
    if (!this.charged || r.state !== 'set' || w.runActive) return;
    const home = restZ('striker');
    if (r.z >= home - 1e-3) return;
    const time = w.tick * STEP, since = w.passedT >= 0 ? time - w.passedT : -1;
    // The moment of a miss: still stranded. After a hit he finishes the stroke first.
    if (since < (w.batTouched ? CHARGE_FINISH : 0.2)) return;
    r.z = Math.min(home, r.z + 3.2 * dt); w.strikerBody.z = Math.min(10.1, w.strikerBody.z + 3.2 * dt);
  }

  /** A ring fielder (within 30 m of either set of stumps) holding the ball while a batter is running: quick release. */
  private quickRelease(f: Fielder): boolean {
    if (f.role !== 'fielder') return false;
    const near = Math.min(Math.hypot(f.x, f.z - WICKET_Z), Math.hypot(f.x, f.z + WICKET_Z)) < 30;
    return near && this.world.runners.some(r => r.state === 'running' || r.state === 'turning');
  }

  private decideThrow(f: Fielder, time: number): void {
    const w = this.world;
    // Where is a run-out chance? Each runner heading to an end vs the throw flight to that end.
    const ends: ('striker' | 'bowler')[] = ['striker', 'bowler'];
    let bestEnd: 'striker' | 'bowler' = 'striker', bestMargin = Infinity;
    for (const end of ends) {
      const stumps = end === 'striker' ? WICKET_Z : -WICKET_Z;
      void stumps;
      const flight = this.throwFlight(f, f, end) + 0.25;
      let margin = Infinity;
      for (const r of w.runners) {
        if (r.state === 'out') continue;
        const heading = r.target === end && (r.state === 'running' || r.state === 'turning' || r.state === 'returning');
        if (heading) margin = Math.min(margin, timeToGround(r, end) - flight);
      }
      if (margin < bestMargin) { bestMargin = margin; bestEnd = end; }
    }
    if (!Number.isFinite(bestMargin)) {
      // No one running: the keeper / bowler (or anyone at the stumps) simply holds it; others return it to the keeper.
      if (f.role === 'keeper' || f.role === 'bowler' || this.nearStumps(f)) { f.state = 'ready'; f.stateTime = 0; return; }
      bestEnd = Math.hypot(f.x, f.z - WICKET_Z) <= Math.hypot(f.x, f.z + WICKET_Z) + 15 ? 'striker' : 'bowler';
    }
    const stumpsZ = bestEnd === 'striker' ? WICKET_Z : -WICKET_Z;
    // Long throw from the deep: relay through the infielder who can reach a point on the line ~45 % of the way in.
    const relay = this.relayFor(f, bestEnd);
    if (relay) {
      w.throwInfo = { thrower: f.id, end: bestEnd, receiver: relay.fielder.id, direct: false, t: time, relay: true };
      f.state = 'throw'; f.stateTime = 0;
      const r = relay.fielder; r.state = 'intercept'; r.targetX = relay.x; r.targetZ = relay.z; r.runThrough = false;
      return;
    }
    const receiver = this.coverFor(bestEnd, o => o.id === f.id);
    const receiverHome = receiver ? Math.hypot(receiver.x, receiver.z - stumpsZ) < 2.2 : false;
    // Go for the direct hit when it is close, nobody is at the stumps yet, and the fielder is within range.
    // Round 3: a ring fielder throwing on the run shies at the stumps for a close call (up to +0.6 s): throwing to the
    // keeper would lose the chance. Otherwise the safe throw to the man over the stumps.
    const shy = this.quickRelease(f) ? 0.6 : 0.25;
    const direct = Number.isFinite(bestMargin) && bestMargin > -0.4 && (!receiverHome || bestMargin < shy) && Math.hypot(f.x, f.z - stumpsZ) < 28;
    w.throwInfo = { thrower: f.id, end: bestEnd, receiver: receiver?.id ?? -1, direct, t: time };
    f.state = 'throw'; f.stateTime = 0;
    // A third fielder backs up the throw beyond the stumps.
    const backup = w.fielders.filter(o => o.id !== f.id && o.id !== receiver?.id && o.role === 'fielder' && !o.hasBall)
      .sort((a, b) => Math.hypot(a.x, a.z - stumpsZ) - Math.hypot(b.x, b.z - stumpsZ))[0];
    if (backup) {
      const dx = 0 - f.x, dz = stumpsZ - f.z, d = Math.hypot(dx, dz) || 1;
      backup.state = 'back-up'; backup.targetX = dx / d * 9; backup.targetZ = stumpsZ + dz / d * 9; backup.runThrough = false;
    }
    if (receiver) this.goToStumps(receiver, bestEnd);
  }

  /** Throw flight time (s) from a point to an end's stumps: the solved arc with drag, or a relay beyond RELAY_DIST. */
  private throwFlight(f: Fielder | null, from: { x: number; z: number }, end: 'striker' | 'bowler'): number {
    const sz = end === 'striker' ? WICKET_Z : -WICKET_Z, speed = f?.params.throwSpeed ?? 27;
    const d = Math.hypot(from.x, from.z - sz);
    const leg = (a: { x: number; z: number }, b: { x: number; z: number }, v: number) => solveThrow({ x: a.x, y: 1.85, z: a.z }, { x: b.x, y: 0.6, z: b.z }, v, this.throwScratch).flightTime;
    if (d <= CricketGame.RELAY_DIST) return leg(from, { x: 0, z: sz }, speed);
    const k = Math.min(32, Math.max(22, d * 0.45)) / d, p = { x: from.x * k, z: sz + (from.z - sz) * k };
    return leg(from, p, speed) + 0.45 + leg(p, { x: 0, z: sz }, 27);
  }

  /** Relay fielder for a long throw: an outfielder (not the thrower, keeper or bowler) who reaches the relay point soonest. */
  private relayFor(f: Fielder, end: 'striker' | 'bowler'): { fielder: Fielder; x: number; z: number } | null {
    const w = this.world, sz = end === 'striker' ? WICKET_Z : -WICKET_Z;
    const d = Math.hypot(f.x, f.z - sz);
    if (d <= CricketGame.RELAY_DIST) return null;
    const k = Math.min(32, Math.max(22, d * 0.45)) / d, x = f.x * k, z = sz + (f.z - sz) * k;
    let best: Fielder | null = null, bt = Infinity;
    for (const o of w.fielders) {
      if (o.id === f.id || o.role !== 'fielder' || o.hasBall) continue;
      const t = timeToReach(o, x, z, 0);
      if (t < bt) { bt = t; best = o; }
    }
    // Only if the relay man can be in place by the time the first leg arrives.
    return best && bt <= this.throwFlightLeg(f, x, z) + 0.6 ? { fielder: best, x, z } : null;
  }

  private throwFlightLeg(f: Fielder, x: number, z: number): number {
    return 0.25 + solveThrow({ x: f.x, y: 1.85, z: f.z }, { x, y: 1.4, z }, f.params.throwSpeed, this.throwScratch).flightTime;
  }

  private releaseThrow(f: Fielder, time: number): void {
    const w = this.world, ti = w.throwInfo;
    if (!ti) { f.state = 'ready'; return; }
    const stumpsZ = ti.end === 'striker' ? WICKET_Z : -WICKET_Z;
    const receiver = ti.receiver >= 0 ? w.fielders[ti.receiver] : null;
    const target = ti.direct || !receiver
      ? { x: 0, y: 0.42, z: stumpsZ }
      : ti.relay ? { x: receiver.targetX, y: 1.4, z: receiver.targetZ } : { x: receiver.targetX * 0.5, y: 0.9, z: stumpsZ + (receiver.targetZ - stumpsZ) * 0.5 }; // over the stumps, where he is running to
    const release = { x: f.x + Math.sin(f.facing) * 0.25, y: 1.85, z: f.z + Math.cos(f.facing) * 0.25 };
    const sol = solveThrow(release, target, f.params.throwSpeed, this.scratch);
    // Accuracy: seeded angular and speed error.
    const err = (1 - f.params.throwAccuracy) * (ti.direct ? 1.4 : 1);
    const g = () => { const u = Math.max(1e-9, this.rand()), v = this.rand(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); };
    const yaw = g() * err * 0.08, speedK = 1 + g() * err * 0.06;
    const c = Math.cos(yaw), s = Math.sin(yaw);
    const v = { x: (sol.velocity.x * c - sol.velocity.z * s) * speedK, y: sol.velocity.y * speedK, z: (sol.velocity.x * s + sol.velocity.z * c) * speedK };
    f.hasBall = false; w.held = -1; f.lastAction = 'threw';
    w.throwRuns = w.runsCompleted + (this.crossed() ? 1 : 0);
    resetBall(w.ball, release, v);
    w.ball.pitch = PITCHES[this.pitchKind]; w.ball.outfield = OUTFIELDS[this.outfieldKind];
    copyPoint(w.prevBall, release);
    w.fielderTouched = true;
    w.throwInfo = { ...ti, t: time };
    w.nextPlanT = time + 0.3;
    this.event({ type: 'throw', fielder: f.id, end: ti.end, x: release.x, y: release.y, z: release.z, value: Math.hypot(v.x, v.y, v.z), detail: ti.direct ? 'direct' : ti.relay ? 'relay' : 'to receiver' });
  }

  private tryBreakWicket(f: Fielder, time: number): void {
    const w = this.world;
    for (const end of ['striker', 'bowler'] as const) {
      if (w.broken[end]) continue;
      const stumpsZ = end === 'striker' ? WICKET_Z : -WICKET_Z;
      if (Math.hypot(f.x, f.z - stumpsZ) > 1.6) continue;
      if (time - w.heldSinceT < 0.12) continue;
      // Break only when it can dismiss someone (a batter out of ground at that end), or the striker is out for a stumping.
      const at = this.runnerForEnd(end);
      if (at === null) continue;
      const r = w.runners[at];
      if (inGround(r, end) && !this.justHome(r, end)) continue;
      this.jolt?.removeBail(end);
      w.broken[end] = true;
      this.event({ type: 'wicket-broken', end, fielder: f.id, detail: 'by hand' });
      if (inGround(r, end)) this.refer('run-out', end, at, 'Not out', time);
      else this.runOutOrStumping(end, at, f, time);
      return;
    }
  }

  /** The batter whose ground is `end` (Law 30): the one nearer to it. */
  private runnerForEnd(end: 'striker' | 'bowler'): 0 | 1 | null {
    const w = this.world;
    const live = w.runners.filter(r => r.state !== 'out');
    if (live.length === 0) return null;
    const stumpsZ = end === 'striker' ? WICKET_Z : -WICKET_Z;
    const a = w.runners[0], b = w.runners[1];
    return Math.abs(a.z - stumpsZ) <= Math.abs(b.z - stumpsZ) ? 0 : 1;
  }

  /** How far inside (above 0) or short of his ground a batter is (m). */
  private marginAt(r: Runner, end: 'striker' | 'bowler'): number { return end === 'striker' ? r.ground - creaseZ(end) : creaseZ(end) - r.ground; }

  /** He made his ground a moment ago and is still slowing down: the wicket is broken all the same, and the umpires ask. */
  private justHome(r: Runner, end: 'striker' | 'bowler'): boolean {
    return this.reviews > 0 && !this.world.runActive && Math.abs(r.v) > .8 && this.marginAt(r, end) < REFER.home + (r.diving ? .3 : 0);
  }

  /** Too close to call: the umpire draws the television in the air. The ball is dead until the answer comes. */
  private refer(kind: 'run-out' | 'stumped', end: 'striker' | 'bowler', runner: 0 | 1, reason: string, time: number): void {
    const w = this.world;
    if (w.appeal?.onField === null || w.dismissal) return;
    w.appeal = { kind, onField: null, bat: w.batTouched, tracking: null, strokeAttempted: w.strokeAttempted, margin: this.marginAt(w.runners[runner], end), runner, end, reason, t: time, close: true };
    w.stage = 'dead'; w.deadReason = kind; w.deadT = time;
    this.event({ type: 'dead', detail: 'referred' });
  }

  private runOutOrStumping(end: 'striker' | 'bowler', runner: 0 | 1, f: Fielder, time: number): void {
    const w = this.world;
    const r = w.runners[runner];
    const notRunning = !w.runActive && r.state !== 'running' && r.state !== 'returning' && r.state !== 'turning';
    const close = this.reviews > 0 && this.marginAt(r, end) > -REFER.short && !(this.batControl === 'live' && !w.batTouched);
    // Stumping (Law 25/39): keeper, striker out of ground at the striker's end, not attempting a run, legal ball or wide.
    if (end === 'striker' && runner === 0 && f.role === 'keeper' && notRunning && !w.noBall && !w.batTouched) {
      if (close && !this.innings.freeHitNext) this.refer('stumped', end, 0, 'Stumped', time);
      else this.setDismissal('stumped', 0, 'striker', 'Stumped', time);
      return;
    }
    const reason = `Run out at the ${end === 'striker' ? "striker's" : "bowler's"} end`;
    if (close) this.refer('run-out', end, runner, reason, time);
    else this.setDismissal('run-out', runner, end, reason, time);
  }

  private wicketBroken(end: 'striker' | 'bowler', how: 'bowled' | 'ball' | 'unfielded', time: number): void {
    const w = this.world;
    w.broken[end] = true;
    this.event({ type: 'wicket-broken', end, x: w.ball.position.x, y: w.ball.position.y, z: w.ball.position.z, detail: how });
    if (how === 'unfielded') return; // e.g. a straight drive onto the non-striker's stumps: not out
    if (how === 'bowled' && end === 'striker' && !w.fielderTouched) { this.setDismissal('bowled', 0, 'striker', 'Bowled', time); return; }
    // Direct hit after a fielder touched it: run-out if the batter is out of ground.
    const at = this.runnerForEnd(end);
    if (at !== null && !inGround(w.runners[at], end)) this.runOutOrStumping(end, at, w.fielders[w.throwInfo?.thrower ?? 0], time);
    else if (at !== null && this.justHome(w.runners[at], end)) this.refer('run-out', end, at, 'Not out', time);
  }

  private setDismissal(kind: Dismissal, runner: 0 | 1, end: 'striker' | 'bowler', reason: string, time: number): void {
    const w = this.world;
    if (w.dismissal) return; // one dismissal per delivery
    const freeHit = this.innings.freeHitNext;
    const allowed = (w.noBall || freeHit) ? kind === 'run-out' : w.wide ? (kind === 'stumped' || kind === 'run-out' || kind === 'hit-wicket') : true;
    if (!allowed) {
      // The apparent dismissal is overturned on checking the delivery's eligibility.
      w.revoked=true;
      this.event({ type: 'not-out', detail: `${kind} not allowed (${w.noBall ? 'no-ball' : freeHit ? 'free hit' : 'wide'})` }); return; }
    w.dismissal = { kind, runner, end, reason };
    w.runners[runner].state = 'out';
    this.event({ type: 'dismissal', detail: kind, end, value: runner });
    // Live mode: do not finalise before late bat samples could still arrive for an unstruck delivery.
    this.makeDead(kind);
    void time;
  }

  private makeDead(reason: string): void {
    const w = this.world;
    if (w.stage === 'dead') return;
    if (this.batControl === 'live' && !w.batTouched) {
      // Keep the world running through the grace window; checkDead finalises it.
      w.deadReason = reason; w.deadT = w.tick * STEP;
      return;
    }
    w.stage = 'dead'; w.deadReason = reason; w.deadT = w.tick * STEP;
    this.event({ type: 'dead', detail: reason });
  }

  // ------------------------------------------------------------------------------------------------------------
  // Running
  // ------------------------------------------------------------------------------------------------------------

  private stepRunning(dt: number): void {
    const w = this.world;
    const time = w.tick * STEP;
    const [a, b] = w.runners;
    if (w.stage !== 'in-play' || w.dismissal) { stepRunner(a, dt); stepRunner(b, dt); return; }
    // Batters watch the ball off the bat before calling (and the bowler is still in follow-through, not yet planned as a
    // fielder): the first call comes 0.45 s after contact.
    const canStart = w.batTouched ? time - w.contactT > 0.45 : (w.passedT >= 0 && time - w.passedT > 0.15);
    if (!w.runActive && canStart && time >= w.runDecisionT && !w.runsDeclined) {
      const want = this.wantRun(time);
      if (want) {
        w.runActive = true;
        for (const r of w.runners) { if (r.state === 'out') continue; r.target = r.target === 'striker' ? 'bowler' : 'striker'; r.state = 'running'; r.stateTime = 0; }
        w.runReturned = false;
        if (w.runners[1].state === 'running' && w.runners[1].target === 'striker' && w.runsCompleted === 0) { /* non-striker leaves the bowler's end */ }
      } else {
        w.runDecisionT = time + 0.25;
        // "No!": the backed-up non-striker goes back into his ground (he stayed out only to be ready for a call).
        this.nonStrikerHome();
        // Once the ball is held near the stumps with nobody running, the batters stay home.
        if (w.held >= 0 && this.nearStumps(w.fielders[w.held])) w.runsDeclined = true;
      }
    }
    // Overthrow: the ball got away again (loose, moving, away from both sets of stumps): running is back on.
    if (w.runsDeclined && w.held < 0 && Math.hypot(w.ball.velocity.x, w.ball.velocity.z) > 4
      && Math.hypot(w.ball.position.x, w.ball.position.z - WICKET_Z) > 4 && Math.hypot(w.ball.position.x, w.ball.position.z + WICKET_Z) > 4) w.runsDeclined = false;
    // Round 3: dive for the crease on a tight run (within 3 m, own margin under 0.3 s).
    if (w.runActive) for (const r of [a, b]) {
      if (r.diving || r.state !== 'running') continue;
      const toCrease = Math.abs(creaseZ(r.target) - r.z);
      if (toCrease < 3 && this.etaToEnd(r.target, time) - timeToGround(r, r.target) < 0.3) { r.diving = true; this.event({ type: 'dive', detail: 'batter' }); }
    }
    const madeA = stepRunner(a, dt), madeB = stepRunner(b, dt);
    if (w.runActive) {
      // Reassess continuously (every 0.15 s): if the run now looks clearly lost (> 0.25 s short), turn back only early in
      // the run and only when going back is clearly safer than going on; otherwise keep going and dive.
      let turnBack = this.manualRun === 'stop';
      // A call is committed for 0.3 s (batters do not flip yes-no within a stride; that produced instant reversals).
      if (!turnBack && this.autoRun && time >= w.runCheckT && a.state === 'running' && a.stateTime > 0.3) {
        w.runCheckT = time + 0.15;
        const on = this.runMargin(time, false);
        if (on < -0.25) {
          const progress = Math.min(...w.runners.filter(r => r.state !== 'out').map(r => 1 - Math.abs(restZ(r.target) - r.z) / 18.5));
          if (progress < 0.4 && this.backMargin(time) > on + 0.3) turnBack = true;
        }
      }
      if (turnBack && a.state === 'running') {
        this.manualRun = null;
        for (const r of w.runners) { r.target = r.target === 'striker' ? 'bowler' : 'striker'; r.state = 'returning'; }
        w.runReturned = true;
      }
      const homeA = inGround(a, a.target) && (madeA || a.state === 'stopped' || Math.abs(a.v) < 6.6);
      const homeB = inGround(b, b.target) && (madeB || b.state === 'stopped' || Math.abs(b.v) < 6.6);
      // A second manual call can hurry a turn just shy of the crease. Track
      // physical changes of end separately from the runs credited to the score.
      if(this.manualRun==='run' && !w.runReturned && !a.diving && !b.diving &&
        a.state==='running' && b.state==='running' && homeA!==homeB){
        const late=homeA?b:a;
        if(!inGround(late,late.target) && Math.abs(late.ground-creaseZ(late.target))<.18){
          this.manualRun=null;
          w.shortRuns=(w.shortRuns??0)+1;
          for(const r of w.runners){
            r.target=r.target==='striker'?'bowler':'striker';
            r.state='turning';r.stateTime=0;
          }
          return;
        }
      }
      if (homeA && homeB && (madeA || madeB || a.state === 'stopped' || b.state === 'stopped')) {
        // A run that was turned back is not a run, even once the batters have 'stopped' back home (realism loop 2: a
        // run abandoned at once was counted, a phantom single).
        const returned = w.runReturned || a.state === 'returning' || b.state === 'returning';
        w.runReturned = false;
        w.runActive = false;
        if (a.diving || b.diving) w.runsDeclined = true; // a batter on the ground after a dive: no further run
        a.diving = false; b.diving = false;
        if (!returned) {
          w.runsCompleted += 1;
          this.event({ type: 'run', value: w.runsCompleted });
        }
        // Another run? Decide now (turning costs time).
        if (!returned && !w.runsDeclined && this.wantRun(time)) {
          w.runActive = true;
          for (const r of w.runners) { if (r.state === 'out') continue; r.target = r.target === 'striker' ? 'bowler' : 'striker'; r.state = 'turning'; r.stateTime = 0; }
        } else {
          for (const r of w.runners) if (r.state !== 'out' && r.state !== 'stopped') r.state = 'stopping';
          w.runDecisionT = time + 0.6;
        }
      }
    }
  }

  /** The batters have crossed on the run in progress (the one heading for the bowler's end is past the other). */
  private crossed(): boolean {
    const w = this.world;
    if (!w.runActive) return false;
    const toBowler = w.runners.find(r => r.state !== 'out' && r.target === 'bowler' && r.state === 'running');
    const toStriker = w.runners.find(r => r.state !== 'out' && r.target === 'striker' && r.state === 'running');
    return !!toBowler && !!toStriker && toBowler.z < toStriker.z;
  }

  private nearStumps(f: Fielder): boolean { return Math.hypot(f.x, f.z - WICKET_Z) < 3 || Math.hypot(f.x, f.z + WICKET_Z) < 3; }

  /**
   * Earliest time (s from now) the fielding side can have the ball at one end's stumps, from where the ball really is:
   * held (gather, release, throw), in a throw's flight, or still loose (the planned interception, a pickup that takes
   * longer for a ball along the ground, then the throw). Breaking the wicket adds a moment at the stumps.
   */
  private etaToEnd(end: 'striker' | 'bowler', time: number): number {
    const w = this.world;
    if (w.stage !== 'in-play') return 0;
    const sz = end === 'striker' ? WICKET_Z : -WICKET_Z, BREAK = 0.15, RELEASE = 0.25;
    const dist = (x: number, z: number) => Math.hypot(x, z - sz);
    if (w.held >= 0) {
      const f = w.fielders[w.held], since = time - w.heldSinceT, d = dist(f.x, f.z);
      if (d < 2.5) return Math.max(0, 0.2 - since); // at the stumps: just break them
      return Math.max(0, gatherToThrow(f) - since) + RELEASE + this.throwFlight(f, f, end) + BREAK;
    }
    // A throw still carrying: it arrives at its speed. A throw that fell short and is rolling slowly is a loose ball
    // (the plan below: nearest fielder, pickup, throw). Dividing by its crawl speed gave 9-150 s and sent the batters
    // through for runs that ended in run-outs.
    if (w.throwInfo && Math.hypot(w.ball.velocity.x, w.ball.velocity.z) > 8) {
      const p = w.ball.position, v = Math.hypot(w.ball.velocity.x, w.ball.velocity.z);
      if (w.throwInfo.end === end) return dist(p.x, p.z) / v + BREAK;
      return dist(p.x, p.z) / v + 0.6 + (2 * WICKET_Z) / 22 + BREAK; // receiver gathers, relays to the other end
    }
    const p = w.primary >= 0 ? this.plans[w.primary] : null;
    if (!p || !Number.isFinite(p.t)) return 30;
    // Heading over the rope with nobody able to stop it: the predicted ball path itself reaches the rope. (The fallback
    // plan point is always pulled inside the rope, so testing it read every ball still rolling at the end of the
    // prediction near the bigger rope as a certain boundary: margins of ~26 s, then an abort 0.2 s later.)
    const f = w.fielders[w.primary];
    if (!p.feasible) {
      // The predicted path crosses the rope: a boundary only if no fielder can get to the crossing point in time.
      // (Returning "boundary" whenever the path reached the rope was 24-28 s too optimistic in plays where a fielder
      // ran the ball down: measured median, the main cause of run-outs.) Otherwise: chase to it, pick up, throw.
      const cross = this.predicted.find(q => beyondRope(q.x, q.z));
      if (cross) {
        let best = Infinity, bf: Fielder | null = null;
        for (const o of w.fielders) { if (o.hasBall) continue; const tt = timeToReach(o, cross.x, cross.z, 0); if (tt < best) { best = tt; bf = o; } }
        if (!bf || best > cross.t - time + 0.3) return 30;
        const q = { x: cross.x * 0.97, z: cross.z * 0.97 };
        return best + 0.4 + RELEASE + this.throwFlight(bf, q, end) + BREAK;
      }
    }
    const arrive = p.feasible ? Math.max(0, p.t - time) : timeToReach(f, p.x, p.z, 0);
    // The fielder's own gather + set time (the same timings the fielders play out: collect 0.25 s, prepare 0.35 s + an
    // accuracy term). It was 0.4 s against ~0.66 s played: batters overrated the fielding by ~0.25 s on every call
    // (realism loop 2: half of all placed shots were dots).
    const pickup = gatherToThrow(f);
    const d = dist(p.x, p.z);
    return arrive + pickup + (d < 2.5 ? 0 : RELEASE + this.throwFlight(f, p, end)) + BREAK;
  }

  /**
   * Run-out margin (s): over both batters, the fielding side's time to that batter's end minus the batter's time to make
   * ground there. `next` = for a run not yet started (both batters turn around; a standing start costs a moment).
   */
  private runMargin(time: number, next = !this.world.runActive): number {
    const w = this.world;
    let worst = Infinity;
    for (const r of w.runners) {
      if (r.state === 'out') continue;
      const end: 'striker' | 'bowler' = next ? (r.target === 'striker' ? 'bowler' : 'striker') : r.target;
      worst = Math.min(worst, this.etaToEnd(end, time) - (timeToGround({ ...r, target: end }, end) + (next ? 0.35 : 0)));
    }
    return worst;
  }

  /** Margin if the batters turned back now to the ends they just left. */
  private backMargin(time: number): number {
    const w = this.world;
    let worst = Infinity;
    for (const r of w.runners) {
      if (r.state === 'out') continue;
      const end: 'striker' | 'bowler' = r.target === 'striker' ? 'bowler' : 'striker';
      worst = Math.min(worst, this.etaToEnd(end, time) - timeToGround({ ...r, target: end }, end));
    }
    return worst;
  }

  /**
   * Should the batters take (another) run? Batters judge the margin with a small error (seeded, about 0.2 s), so a tight
   * run can still end in a run-out: automatic running is good judgement, not guaranteed safety. Chasing a steep target
   * accepts less margin.
   */
  private wantRun(time: number): boolean {
    const w = this.world;
    if (this.manualRun === 'run') { this.manualRun = null; return true; }
    if (this.manualRun === 'stop') { this.manualRun = null; return false; }
    if (!this.autoRun) return false;
    if (w.held >= 0 && this.nearStumps(w.fielders[w.held])) return false;
    if (w.boundary) return false;
    const chasing = this.target > 0;
    const ballsLeft = this.innings.config.overs * this.innings.config.ballsPerOver - this.innings.legalBalls;
    const need = this.target - this.innings.runs - w.runsCompleted;
    // Club batters take a single with ~0.3-0.4 s to spare (realism loop 2: 0.5 left half the placed shots as dots).
    // Beginner (auto-hit): the running partner judges well (small error) and takes every safe single, so a new player
    // scores off placed shots without being run out (realism loop 2: 4 % run-outs against club fielders).
    // A limited innings: a tight one is worth taking, because most throws from the ring miss or are not needed at that end.
    const caution = this.autoHit ? 0.3 : chasing && need > ballsLeft * 1.5 ? 0.05 : this.innings.config.overs > 1 ? 0.14 : 0.3;
    const judgement = (this.rand() + this.rand() + this.rand() - 1.5) * (this.autoHit ? 0.1 : 0.35);
    return this.runMargin(time, true) + judgement > caution;
  }

  // ------------------------------------------------------------------------------------------------------------
  // Dead ball and scoring
  // ------------------------------------------------------------------------------------------------------------

  private checkDead(time: number): void {
    const w = this.world;
    if (w.stage === 'dead') return;
    // Pending dead decisions (live grace for unstruck balls).
    if (w.deadT >= 0 && w.deadReason) {
      if (w.batTouched || time - Math.max(w.deadT, w.passedT) >= this.graceWin) { w.stage = 'dead'; this.event({ type: 'dead', detail: w.deadReason }); }
      return;
    }
    if (w.stage !== 'in-play') return;
    const runnersHome = w.runners.every(r => r.state === 'out' || ((r.state === 'set' || r.state === 'stopped' || r.state === 'backing-up') && inGround(r, r.target)));
    const notRunning = !w.runActive && w.runners.every(r => r.state !== 'running' && r.state !== 'turning' && r.state !== 'returning' && r.state !== 'stopping');
    if (w.held >= 0) {
      const f = w.fielders[w.held];
      const settled = (f.role === 'keeper' || f.role === 'bowler' || this.nearStumps(f)) && notRunning;
      // Law 20.1: not finally settled while a batter is out of his ground and the fielder with the ball can still break
      // that wicket (a stumping / run-out in progress): the keeper walking back to the stumps with the striker out of
      // ground used to have the ball called dead after 1.2 s.
      const attempt = w.runners.some(r => r.state !== 'out' && !inGround(r, r.target) && Math.hypot(f.x, f.z - (r.target === 'striker' ? WICKET_Z : -WICKET_Z)) < 30);
      const limit = attempt ? 4.0 : 1.2;
      if (settled && time - w.heldSinceT > 0.35 && (runnersHome || time - w.heldSinceT > limit)) { this.finalDead('settled', time); return; }
      if (notRunning && time - w.heldSinceT > Math.max(2.0, limit)) { this.finalDead('held', time); return; }
    }
    // Unstruck ball that stopped with nobody fielding it is still live; fielders will pick it up. Safety net:
    if (time - (w.releasedT >= 0 ? w.releasedT : 0) > MAX_PLAY_SECONDS) this.finalDead('timeout', time);
  }

  private finalDead(reason: string, time: number): void {
    const w = this.world;
    if (this.batControl === 'live' && !w.batTouched && time - w.passedT < this.graceWin) return;
    w.stage = 'dead'; w.deadReason = reason; w.deadT = time;
    this.event({ type: 'dead', detail: reason });
  }

  private finishDelivery(): void {
    const w = this.world;
    if (this.phase === 'result') return;
    if (this.reviews && !w.reviewed) { w.review ??= this.openReview(); if (w.review) return; w.reviewed = true; }
    if (!w.verdict && !w.batTouched && w.releasedT >= 0 && !w.review) this.decideMiss(w.tick * STEP);
    const d = this.delivery;
    const dismissal = w.dismissal;
    const event: DeliveryEvent = {
      seq: this.innings.nextSeq,
      wide: w.wide,
      noBall: w.noBall,
      batTouched: w.batTouched,
      bodyTouched: w.bodyTouched,
      legByeAttempt: w.strokeAttempted,
      runsCompleted: w.runsCompleted,
      shortRuns: w.shortRuns,
      boundary: w.boundary,
      crossedAtBoundary: w.crossedAtBoundary,
      overthrow: w.boundary && w.throwRuns !== null ? { runs: w.throwRuns } : undefined,
      dismissal: dismissal ? { kind: dismissal.kind, batter: dismissal.runner === 0 ? 'striker' : 'non-striker', brokenEnd: dismissal.kind === 'run-out' ? this.brokenEndForReducer(dismissal.runner) : undefined } : undefined,
    };
    const { state, summary } = applyDelivery(this.innings, event);
    if (w.stroke?.manual && w.batTouched && w.contactQuality) this.battingConfidence.record(this.innings.striker, w.contactQuality);
    this.innings = state;
    w.contactQuality ??= 'miss';
    let outcome: Outcome = 'dot';
    if (summary?.dismissal) outcome = summary.dismissal.kind;
    else if (w.boundary === 6 && w.batTouched) outcome = 'six';
    else if (w.boundary) outcome = 'four';
    else if ((summary?.totalRuns ?? 0) > 0) outcome = 'runs';
    this.history.push({
      runs: summary?.totalRuns ?? 0,
      wicket: !!summary?.dismissal,
      quality: w.contactQuality,
      shot: w.shot,
      outcome,
      extra: summary?.extraType ?? null,
      legal: summary?.legal ?? true,
      freeHit: summary?.freeHit ?? false,
      dismissal: summary?.dismissal?.kind ?? null,
      runsCompleted: w.runsCompleted,
      reason: dismissal?.reason ?? w.deadReason,
      shotDir: w.batTouched ? shotDirOf(w.hitOrigin, w.ball.position, this.hand) : null,
    });
    this.memory.push({ variation: d?.variation ?? 'seam-up', length: d?.length ?? 'good', side: w.batTouched ? shotSide(w.launchVelocity, this.handedness) : 'none', runs: summary?.runsToBatter ?? 0, wicket: !!summary?.dismissal });
    if (w.stage !== 'dead') { w.stage = 'dead'; }
    w.stage = 'result';
    this.resultClock = 0;
    this.phase = 'result';
    // Choose the next ball's field now (it depends on this result) so fielders walk to the new spots during the result
    // phase instead of being moved at the next start. relocate() also points every target at the new home.
    for (const f of w.fielders) { if (f.hasBall) f.hasBall = false; f.state = 'return'; }
    if (summary?.overComplete && !state.complete) this.giveBall();
    relocate(w.fielders, this.presetFor(), this.handedness, this.keeperDistance(), bowlerSideX(this.bowler));
    for (const f of w.fielders) this.sendToSpot(f);
  }

  // ------------------------------------------------------------------------------------------------------------
  // Reviews (review.ts)
  // ------------------------------------------------------------------------------------------------------------

  /** The ball is dead: is there anything to look at again, and does anybody ask? */
  private openReview(): Review | null {
    const w = this.world, a = w.appeal, left = { ...this.reviewsLeft };
    if (!a || !a.close) return null;
    if (a.onField === null) {
      this.event({ type: 'review', detail: 'umpire' });
      return { appeal: a, by: 'umpire', stage: 'check', clock: 0, limit: checkSeconds(a), out: a.margin < 0, verdict: 'stands', advice: 'not sure', left };
    }
    if (w.dismissal && (!a.onField || w.dismissal.kind !== a.kind)) return null; // out in another way
    const by = a.onField ? 'batting' : 'fielding';
    if (left[by] <= 0) return null;
    const impact = w.lbw?.impact, answer = a.kind === 'lbw'
      ? judgeLbw(a.tracking!, a.bat, a.onField, a.strokeAttempted, (impact?.x ?? 0) * this.hand > 0 ? 'off' : 'leg')
      : { out: a.bat, verdict: a.bat === a.onField ? 'stands' as const : 'overturned' as const };
    const wins = answer.verdict === 'overturned', call = answer.verdict === "umpire's call", player = (by === 'fielding') === !!this.aiBatter;
    const { config, wickets, legalBalls } = this.innings, balls = config.overs * config.ballsPerOver - legalBalls;
    // The last pair, or the last two overs with a review to spend.
    const last = config.wickets - wickets <= 2 || balls <= Math.min(12, config.ballsPerOver);
    w.asks = !player && computerAsks(wins, call, left[by], last, this.rand());
    if (!player && !w.asks) return null;
    if (w.asks) this.event({ type: 'review', detail: by });
    return { appeal: a, by, stage: 'offer', clock: 0, limit: player ? OFFER_SECONDS : THINKS, ...answer, advice: partnerSays(wins, call, this.rand()), left };
  }

  /** The player's answer to the offer of a review: ask for it, or accept the decision. */
  askReview(take: boolean): boolean {
    const w = this.world, r = w.review;
    if (!r || r.stage !== 'offer' || w.asks || w.reviewed || this.phase === 'paused') return false;
    if (take) { this.event({ type: 'review', detail: r.by }); this.startCheck(r); } else r.clock = r.limit;
    return true;
  }

  /** Go straight to the answer. */
  skipReview(): boolean {
    const r = this.world.review;
    if (!r || r.stage !== 'check' || this.phase === 'paused') return false;
    r.clock = r.limit;
    return true;
  }

  private startCheck(r: Review): void { r.stage = 'check'; r.clock = 0; r.limit = checkSeconds(r.appeal); }

  private stepReview(): void {
    const w = this.world, r = w.review!, a = r.appeal;
    r.clock += STEP;
    // Nobody stands frozen meanwhile: they stop running and walk to their places.
    for (const f of w.fielders) {
      if (f.state !== 'return') { f.state = 'return'; f.stateTime = 0; this.sendToSpot(f); }
      moveFielder(f, w.fielders, STEP, 2.2);
    }
    for (const b of w.runners) stepRunner(b, STEP);
    if (r.clock < r.limit) return;
    if (r.stage === 'offer') {
      if (w.asks) { this.startCheck(r); return; }
      w.reviewed = true; w.review = null; // the decision is accepted
    } else if (r.stage === 'check') {
      r.stage = 'done'; r.clock = 0; r.limit = DECISION_SECONDS;
      if (r.by !== 'umpire' && r.verdict === 'stands') this.reviewsLeft[r.by]--;
      r.left = { ...this.reviewsLeft };
      this.event({ type: 'decision', detail: r.verdict, value: r.out ? 1 : 0 });
      if (r.out && !w.dismissal) {
        // Given out after all: nothing that happened afterwards counts.
        if (a.kind === 'lbw' || a.kind === 'caught') { w.boundary = 0; w.runsCompleted = 0; w.shortRuns = 0; w.crossedAtBoundary = false; w.throwRuns = null; }
        this.setDismissal(a.kind, a.runner, a.end, a.reason, w.tick * STEP);
      } else if (!r.out && w.dismissal) {
        w.runners[w.dismissal.runner].state = 'stopped';
        w.dismissal = null; w.deadReason = 'review';
      }
      return;
    } else w.reviewed = true;
    this.finishDelivery();
  }

  /** Reducer convention: the run-out batter is the one at `brokenEnd` after rotating by completed runs. */
  private brokenEndForReducer(runner: 0 | 1): 'striker-end' | 'bowler-end' {
    const w = this.world;
    // After the completed runs, runner 0 (the striker at the start) is at the striker's end if runs are even.
    const runnerAtStrikerEnd = ((w.runsCompleted+(w.shortRuns??0)) % 2 === 0) === (runner === 0);
    return runnerAtStrikerEnd ? 'striker-end' : 'bowler-end';
  }

  /**
   * Between deliveries ('ready'): fielders still away from their spots keep walking there on the fixed step. Only
   * positions change; no ball, scoring or random state is touched.
   */
  private settleField(dt: number): void {
    const w = this.world, fs = w.fielders;
    // The world clock keeps running between deliveries. Bat samples are stamped "engine now - capture age"; with the
    // clock stopped, successive samples got non-increasing times and were rejected as out of order, so the engine's bat
    // (pads, crease, collider overlay) went stale between balls while the drawn bat kept tracking (measured: 3.5 cm
    // median, 17 cm p95 apart between deliveries vs 0.1 cm during them).
    this.remainder += Math.min(dt, 0.25);
    while (this.remainder + EPSILON >= STEP) {
      this.remainder = Math.max(0, this.remainder - STEP);
      w.tick += 1;
      if (fs.every(f => { const spot = this.waitingSpot(f); return Math.hypot(f.x - spot.x, f.z - spot.z) < 0.05; }) && fs.every(f => Math.hypot(f.vx, f.vz) < 0.05)) continue;
      for (const f of fs) { if (f.state !== 'keep' && f.state !== 'bowl') f.state = 'return'; this.sendToSpot(f); moveFielder(f, fs, STEP, 6); }
    }
  }

  /** The play is over, the ball is not: one over the rope, or that has just hit the stumps, goes on its way until it lies still. */
  private runOn(): void {
    const w = this.world, stumps = w.held < 0 && (w.deadReason === 'bowled' || w.deadReason === 'run-out');
    if (!this.jolt || w.ball.stopped || !(w.boundary || stumps)) return;
    const from = copyPoint(w.prevBall, w.ball.position);
    advanceBall(w.ball, STEP);
    const hit = this.jolt.castBall(from, w.ball.position, stumps, false, true);
    if (hit) this.jolt.respond(w.ball, from, w.ball.position, hit);
  }

  private stepResult(): void {
    const w = this.world;
    this.resultClock += STEP;
    this.runOn();
    for (const f of w.fielders) moveFielder(f, w.fielders, STEP, 6);
    // A batter left standing at the bowler's end after running walks across to the non-striker's side (makeRunners),
    // out of the bowler's walk-back and run-up lane.
    const laneX = -1.45 * bowlerSideX(this.bowler);
    for (const r of w.runners) {
      stepRunner(r, STEP);
      if (r.target === 'bowler' && r.dir === 0 && r.x !== laneX) { const d = laneX - r.x; r.x += Math.sign(d) * Math.min(Math.abs(d), 2.0 * STEP); }
    }
    const home = w.fielders.every(f => { const spot = this.waitingSpot(f); return Math.hypot(f.x - spot.x, f.z - spot.z) < 1.5; });
    const review=w.revoked||!this.reviews&&(w.dismissal?.kind==='run-out'||w.dismissal?.kind==='stumped');
    const hold=review?2.65:w.shortRuns||w.deadReason==='timeout'?1.35:RESULT_DELAY;
    if (this.resultClock >= hold && (home || this.resultClock >= RESULT_MAX)) {
      // Anyone still on the way (e.g. a close catcher moving to the deep after a field change) keeps walking during
      // 'ready' (settleField) and the run-up: never teleported.
      this.remainder = 0;
      this.phase = this.innings.complete || this.innings.legalBalls >= this.innings.config.overs * BALLS_PER_OVER ? 'complete' : 'ready';
      w.stage = 'between';
    }
  }
}

function mixInto(out: Point, from: Point, k: number): void {
  out.x = from.x + (out.x - from.x) * k; out.y = from.y + (out.y - from.y) * k; out.z = from.z + (out.z - from.z) * k;
}

/** Browser and Node use the same WASM world. The synchronous constructor remains available for analytic play. */
export async function createCricketGame(options: CricketOptions = {}): Promise<CricketGame> {
  const world = await initJolt().then(jolt => new JoltWorld(jolt)).catch(() => undefined);
  return new CricketGame(options, world);
}

export { estimateFace, closestOnBat, batAt };
export { REVIEWS, stepAt, stepsOf, checkSeconds, type Appeal, type Review, type ReviewKind, type Step, type Tracking } from './review';
