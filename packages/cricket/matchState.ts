import type { DeliveryResult } from './index';
import type { BallMemory } from './bowling';
import type { InningsState, MatchConfig } from './rules';

/** What a match needs to go on after the game was closed. Plain JSON, taken after the last finished ball. */
export interface MatchState {
  innings: InningsState;
  history: DeliveryResult[];
  /** What the bowlers remember of the balls so far. */
  memory: BallMemory[];
  /** Random state from which the next ball is chosen: the ball that was coming still comes. */
  rng: number;
  confidence: [batter: number, level: number][];
  paceStep: number;
  field: 'attack' | 'defend' | null;
  /** Reviews left to the batting and the fielding side, in a match that has them. */
  reviews?: [batting: number, fielding: number];
}

type Fields = Record<string, unknown>;
const fields = (v: unknown): v is Fields => typeof v === 'object' && v !== null && !Array.isArray(v);
const count = (v: unknown, max = Number.MAX_SAFE_INTEGER): v is number => Number.isInteger(v) && (v as number) >= 0 && (v as number) <= max;
const DISMISSALS: unknown[] = ['bowled', 'caught', 'lbw', 'run-out', 'stumped', 'hit-wicket'];

/**
 * Whether a stored match can go on in a game with this set-up. The store is outside our control (cut off, edited, or
 * written by another version), so the score has to follow from its own ball-by-ball log.
 */
export function isMatchState(value: unknown, config: MatchConfig): value is MatchState {
  if (!fields(value) || !fields(value.innings)) return false;
  const { innings: i, history, memory, confidence } = value, own = i.config;
  const { log, batters, extras, bowler } = i;
  if (!fields(own) || !(Object.keys(config) as (keyof MatchConfig)[]).every(k => own[k] === config[k])) return false;
  if (!Array.isArray(log) || !Array.isArray(history) || !Array.isArray(memory) || !Array.isArray(batters) || !Array.isArray(confidence)) return false;
  if (!log.length || history.length !== log.length || memory.length !== log.length || i.nextSeq !== log.length) return false;

  let runs = 0, wickets = 0, legal = 0;
  for (let n = 0; n < log.length; n++) {
    const d: unknown = log[n], h: unknown = history[n], m: unknown = memory[n];
    if (!fields(d) || !fields(h) || !fields(m) || d.seq !== n || !count(d.totalRuns) || typeof d.legal !== 'boolean') return false;
    const out = d.dismissal === null ? false : fields(d.dismissal) && DISMISSALS.includes(d.dismissal.kind);
    if (d.dismissal !== null && !out) return false;
    if (h.runs !== d.totalRuns || h.wicket !== out || h.legal !== d.legal || typeof h.shot !== 'string' || !count(m.runs)) return false;
    runs += d.totalRuns; wickets += Number(out); legal += Number(d.legal);
  }
  if (i.runs !== runs || i.wickets !== wickets || i.legalBalls !== legal) return false;
  // Over, or with nothing left to play: there is no next ball.
  if (i.complete !== false || i.result !== null || wickets >= config.wickets || legal >= config.overs * config.ballsPerOver) return false;
  if (config.target !== null && runs >= config.target) return false;

  if (i.nextBatter !== batters.length || !batters.every((b: unknown, id) => fields(b) && b.id === id && count(b.runs) && count(b.balls) && (b.out === null || DISMISSALS.includes(b.out)))) return false;
  const batting = (id: unknown) => count(id, batters.length - 1) && batters[id].out === null;
  if (!batting(i.striker) || !batting(i.nonStriker) || i.striker === i.nonStriker) return false;
  if (!fields(extras) || !['wides', 'noBalls', 'byes', 'legByes'].every(k => count(extras[k]))) return false;
  if (!fields(bowler) || !['balls', 'runs', 'wickets'].every(k => count(bowler[k])) || typeof i.freeHitNext !== 'boolean') return false;

  if (value.reviews !== undefined && !(Array.isArray(value.reviews) && value.reviews.length === 2 && value.reviews.every(n => count(n, 9)))) return false;
  return Number.isInteger(value.rng) && count(value.paceStep, 2) && (value.field === null || value.field === 'attack' || value.field === 'defend')
    && confidence.every((c: unknown) => Array.isArray(c) && count(c[0], batters.length - 1) && typeof c[1] === 'number' && c[1] >= 0 && c[1] <= 1);
}
