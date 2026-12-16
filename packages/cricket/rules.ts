/**
 * Rules source: Laws of Cricket, MCC 2017 Code, 4th edition (2026),
 * and the ICC limited-overs free-hit playing condition.
 * Implements only the listed gameplay subset of those rules. Full compliance is outside scope.
 */

export type Dismissal = 'bowled' | 'caught' | 'lbw' | 'run-out' | 'stumped' | 'hit-wicket';
export type End = 'striker-end' | 'bowler-end';

export interface MatchConfig {
  overs: number;
  ballsPerOver: number;
  wickets: number;
  target: number | null;
  wideRuns: number;
  noBallRuns: number;
  freeHit: boolean;
}

export interface DeliveryEvent {
  seq: number;
  wide?: boolean;
  noBall?: boolean;
  batTouched: boolean;
  bodyTouched?: boolean;
  legByeAttempt?: boolean;
  runsCompleted: number;
  /** Uncredited changes of end on an early turn. */
  shortRuns?: number;
  boundary: 0 | 4 | 6;
  /** Law 19.7: the batters had crossed on a run in progress when the boundary was scored. */
  crossedAtBoundary?: boolean;
  /** Law 19.8: the boundary came from an overthrow; `runs` = runs completed at the instant of the throw plus the run
   * in progress if the batters had crossed then. */
  overthrow?: { runs: number };
  dismissal?: { kind: Dismissal; batter: 'striker' | 'non-striker'; brokenEnd?: End };
}

export interface BatterLine {
  id: number;
  runs: number;
  balls: number;
  out: Dismissal | null;
}

export interface InningsState {
  config: MatchConfig;
  nextSeq: number;
  runs: number;
  wickets: number;
  legalBalls: number;
  extras: { wides: number; noBalls: number; byes: number; legByes: number };
  striker: number;
  nonStriker: number;
  nextBatter: number;
  batters: BatterLine[];
  bowler: { balls: number; runs: number; wickets: number };
  freeHitNext: boolean;
  complete: boolean;
  result: 'won' | 'lost' | 'tied' | null;
  log: DeliverySummary[];
}

export interface DeliverySummary {
  seq: number;
  legal: boolean;
  freeHit: boolean;
  runsToBatter: number;
  extras: number;
  extraType: 'wide' | 'no-ball' | 'bye' | 'leg-bye' | null;
  totalRuns: number;
  boundary: 0 | 4 | 6;
  dismissal: { kind: Dismissal; batterId: number } | null;
  rejectedDismissal: Dismissal | null;
  overComplete: boolean;
  inningsComplete: boolean;
}

type DeliveryRuns = Pick<DeliverySummary, 'runsToBatter' | 'extras' | 'extraType' | 'boundary'> & { /** Runs that decide the batters' ends (odd: they change ends). */ ends: number };

const extraKeys = {
  wide: 'wides',
  'no-ball': 'noBalls',
  bye: 'byes',
  'leg-bye': 'legByes',
} as const;

export function createInnings(config: Partial<MatchConfig> = {}): InningsState {
  return {
    config: {
      overs: config.overs ?? 1,
      ballsPerOver: config.ballsPerOver ?? 6,
      wickets: config.wickets ?? 10,
      target: config.target ?? null,
      wideRuns: config.wideRuns ?? 1,
      noBallRuns: config.noBallRuns ?? 1,
      freeHit: config.freeHit ?? true,
    },
    nextSeq: 0,
    runs: 0,
    wickets: 0,
    legalBalls: 0,
    extras: { wides: 0, noBalls: 0, byes: 0, legByes: 0 },
    striker: 0,
    nonStriker: 1,
    nextBatter: 2,
    batters: [
      { id: 0, runs: 0, balls: 0, out: null },
      { id: 1, runs: 0, balls: 0, out: null },
    ],
    bowler: { balls: 0, runs: 0, wickets: 0 },
    freeHitNext: false,
    complete: false,
    result: null,
    log: [],
  };
}

export function oversText(state: InningsState): string {
  const { ballsPerOver } = state.config;
  return `${Math.floor(state.legalBalls / ballsPerOver)}.${state.legalBalls % ballsPerOver}`;
}

export function canDismiss(
  kind: Dismissal,
  ctx: { wide: boolean; noBall: boolean; freeHit: boolean },
): boolean {
  if (ctx.noBall || ctx.freeHit) return kind === 'run-out';
  if (ctx.wide) return kind === 'stumped' || kind === 'run-out' || kind === 'hit-wicket';
  return true;
}

function scoreDelivery(
  config: MatchConfig,
  event: DeliveryEvent,
  wide: boolean,
  noBall: boolean,
  dismissal: Dismissal | undefined,
): DeliveryRuns {
  const batTouched = !wide && event.batTouched;
  const boundary = event.boundary === 6 && !batTouched ? 4 : event.boundary;
  let running = dismissal && dismissal !== 'run-out' ? 0 : event.runsCompleted;
  // Law 19.7: a boundary scores the allowance or the runs completed plus the run in progress if the batters have
  // crossed, whichever is greater. 19.7.4: when those runs exceed the allowance "they shall replace the boundary
  // allowance for the purposes of Law 18.12.2", so the batters' ends follow those runs; otherwise they return to the
  // ends they started from.
  // Law 19.8: a boundary from an overthrow scores the allowance PLUS the runs completed and the run in progress if the
  // batters had crossed at the instant of the throw; the ends follow those runs.
  let ends = boundary ? 0 : running + (event.shortRuns ?? 0);
  if (boundary && event.overthrow) { running = boundary + event.overthrow.runs; ends = event.overthrow.runs; }
  else if (boundary) { const r = running + (event.crossedAtBoundary ? 1 : 0); if (r > boundary) { running = r; ends = r; } }

  const credited = Math.max(boundary, running);
  if (wide) {
    return { runsToBatter: 0, extras: config.wideRuns + credited, extraType: 'wide', boundary, ends };
  }
  if (noBall) {
    return {
      runsToBatter: batTouched ? credited : 0,
      extras: config.noBallRuns + (batTouched ? 0 : credited),
      extraType: 'no-ball',
      boundary,
      ends,
    };
  }
  if (batTouched) {
    return { runsToBatter: credited, extras: 0, extraType: null, boundary, ends };
  }
  if (event.bodyTouched && !event.legByeAttempt) {
    return { runsToBatter: 0, extras: 0, extraType: null, boundary: 0, ends: 0 };
  }
  return {
    runsToBatter: 0,
    extras: credited,
    extraType: credited === 0 ? null : event.bodyTouched ? 'leg-bye' : 'bye',
    boundary,
    ends,
  };
}

export function applyDelivery(
  state: InningsState,
  event: DeliveryEvent,
): { state: InningsState; summary: DeliverySummary | null } {
  if (
    state.complete || event.seq !== state.nextSeq ||
    !Number.isInteger(event.runsCompleted) || event.runsCompleted < 0
  ) {
    return { state, summary: null };
  }

  const { config } = state;
  const noBall = event.noBall === true;
  const wide = !noBall && event.wide === true;
  const legal = !wide && !noBall;
  const freeHit = state.freeHitNext;
  const attemptedDismissal = event.dismissal;
  const acceptedDismissal = attemptedDismissal && canDismiss(attemptedDismissal.kind, { wide, noBall, freeHit })
    ? attemptedDismissal
    : undefined;
  const scoring = scoreDelivery(config, event, wide, noBall, acceptedDismissal?.kind);
  const totalRuns = scoring.runsToBatter + scoring.extras;
  const runs = state.runs + totalRuns;
  const legalBalls = state.legalBalls + Number(legal);
  const wickets = state.wickets + Number(acceptedDismissal !== undefined);
  const overComplete = legal && legalBalls % config.ballsPerOver === 0;
  const complete = wickets === config.wickets || legalBalls === config.overs * config.ballsPerOver ||
    (config.target !== null && runs >= config.target);
  let result: InningsState['result'] = null;
  if (complete && config.target !== null) {
    result = runs >= config.target ? 'won' : runs === config.target - 1 ? 'tied' : 'lost';
  }

  let striker = state.striker;
  let nonStriker = state.nonStriker;
  // Only a run-out uses the ends reached by crossing on a wicket delivery.
  if ((!acceptedDismissal || acceptedDismissal.kind === 'run-out') && scoring.ends % 2 === 1) {
    [striker, nonStriker] = [nonStriker, striker];
  }
  let dismissal: DeliverySummary['dismissal'] = null;
  let nextBatter = state.nextBatter;
  if (acceptedDismissal) {
    const brokenEnd = acceptedDismissal.kind === 'run-out'
      ? acceptedDismissal.brokenEnd ?? (acceptedDismissal.batter === 'striker' ? 'striker-end' : 'bowler-end')
      : 'striker-end';
    dismissal = {
      kind: acceptedDismissal.kind,
      batterId: brokenEnd === 'striker-end' ? striker : nonStriker,
    };
    if (!complete) {
      if (brokenEnd === 'striker-end') striker = nextBatter;
      else nonStriker = nextBatter;
      nextBatter += 1;
    }
  }
  if (overComplete) [striker, nonStriker] = [nonStriker, striker];

  const batters = state.batters.map(batter => ({
    id: batter.id,
    runs: batter.runs + (batter.id === state.striker ? scoring.runsToBatter : 0),
    balls: batter.balls + Number(batter.id === state.striker && !wide),
    out: dismissal?.batterId === batter.id ? dismissal.kind : batter.out,
  }));
  if (nextBatter !== state.nextBatter) {
    batters.push({ id: state.nextBatter, runs: 0, balls: 0, out: null });
  }

  const extras = { ...state.extras };
  if (scoring.extraType) extras[extraKeys[scoring.extraType]] += scoring.extras;
  const bowler = {
    balls: state.bowler.balls + Number(legal),
    runs: state.bowler.runs + (scoring.extraType === 'bye' || scoring.extraType === 'leg-bye' ? 0 : totalRuns),
    wickets: state.bowler.wickets + Number(dismissal !== null && dismissal.kind !== 'run-out'),
  };
  const summary: DeliverySummary = {
    seq: event.seq,
    legal,
    freeHit,
    ...scoring,
    totalRuns,
    dismissal,
    rejectedDismissal: acceptedDismissal ? null : attemptedDismissal?.kind ?? null,
    overComplete,
    inningsComplete: complete,
  };
  const log = state.log.map(delivery => ({
    ...delivery,
    dismissal: delivery.dismissal && { ...delivery.dismissal },
  }));
  log.push(summary);
  return {
    state: {
      config,
      nextSeq: state.nextSeq + 1,
      runs,
      wickets,
      legalBalls,
      extras,
      striker,
      nonStriker,
      nextBatter,
      batters,
      bowler,
      freeHitNext: (config.freeHit && noBall) || (freeHit && !legal),
      complete,
      result,
      log,
    },
    summary,
  };
}
