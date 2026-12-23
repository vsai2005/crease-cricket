import type { CricketOptions, Difficulty, MatchState } from '../../../packages/cricket';
import type { ControlMode } from '../../../packages/bat-tracking';
import { battingSide, isFullMatch, targetNow, teamOf, type FullMatch } from './fullMatch';
import { MATCH_OVERS, type MatchOvers } from './matchLength';
import { LADDER_START, MAX_STEP, type Ladder } from './paceLadder';

/** What was chosen for a match, and what it started from (seed, bowlers, target). */
export interface MatchSetup {
  input: 'manual' | 'camera';
  role: 'bat' | 'bowl';
  difficulty: Difficulty;
  hand: 'left' | 'right';
  control: CameraControl;
  movement: 'compact' | 'full';
  overs: MatchOvers;
  target: number;
  seed: number;
  attack: string[];
  /** Set when this innings is one of the two of a whole match. */
  full?: FullMatch;
}

/** How the camera bats: the tracked bat itself, or ("swing") the batter's own strokes, played when the camera sees a swing. */
export type CameraControl = ControlMode | 'swing';

export function matchOptions(m: MatchSetup): CricketOptions {
  const camera = m.input === 'camera' && m.role !== 'bowl', live = camera && m.control !== 'swing', helped = live && m.control !== 'natural', beginner = live && m.control === 'beginner';
  return {
    // A side may lose one review in a match of an over or two, two in a longer one.
    reviews: m.overs < 3 ? 1 : 2,
    seed: m.seed, attack: m.attack, difficulty: m.difficulty, handedness: m.hand, overs: m.overs, target: m.target,
    batControl: live ? 'live' : 'classic', readablePace: camera && m.control !== 'natural' && !(m.control === 'swing' && m.difficulty === 'pro'), assist: helped ? 0.12 : 0, swingAssist: helped, autoHit: beginner,
    startPace: beginner ? 'crawl' : undefined, timingScale: live ? 1.5 : 1,
    aiBatter: m.role === 'bowl' ? ({ practice: 'club', club: 'good', pro: 'pro' } as const)[m.difficulty] : undefined,
  };
}

/**
 * The match in progress, kept on this device after every ball. Closing the game, a call or an empty battery costs at
 * most the ball being played.
 */
export interface SavedMatch {
  setup: MatchSetup; ladder: Ladder;
  /** Null between the innings of a whole match: the second has not begun. */
  state: MatchState | null;
}
type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

/** Change the number when a saved match of the old form can no longer be continued. */
const KEY = 'crease.match.v1';
const ALLOWED: { [K in keyof MatchSetup]?: readonly unknown[] } = {
  input: ['manual', 'camera'], role: ['bat', 'bowl'], difficulty: ['practice', 'club', 'pro'], hand: ['left', 'right'],
  control: ['swing', 'beginner', 'easy', 'natural'], movement: ['compact', 'full'], overs: MATCH_OVERS,
};
const whole = (v: unknown) => Number.isInteger(v) && (v as number) >= 0;

/** Null without a usable save. The ball-by-ball part is checked by the engine (CricketGame.restore). */
export function readMatch(store: Store | undefined): SavedMatch | null {
  try {
    const m = JSON.parse(store?.getItem(KEY) ?? 'null') as SavedMatch | null, s = m?.setup, i = m?.state?.innings;
    if (!m || !s || !(Object.keys(ALLOWED) as (keyof MatchSetup)[]).every(k => ALLOWED[k]!.includes(s[k]))) return null;
    if (!whole(s.target) || !Number.isInteger(s.seed) || !Array.isArray(s.attack) || s.attack.length !== s.overs || !s.attack.every(id => typeof id === 'string')) return null;
    if (s.full !== undefined && (!isFullMatch(s.full) || s.target !== targetNow(s.full))) return null;
    if (i ? ![i.runs, i.wickets, i.legalBalls].every(whole) : !s.full?.done) return null;
    const l = m.ladder, ladder = l && [l.step, l.hits, l.misses].every(whole) && l.step <= MAX_STEP ? l : LADDER_START;
    return { setup: s, ladder, state: i ? m.state : null };
  } catch { return null; }
}

export function writeMatch(store: Store | undefined, match: SavedMatch): void {
  try { store?.setItem(KEY, JSON.stringify(match)); } catch { /* No room or not allowed: the match goes on unsaved. */ }
}

export function clearMatch(store: Store | undefined): void {
  try { store?.removeItem(KEY); } catch { /* Not allowed. */ }
}

/** "23/1 after 2.3 of 10 overs" */
export function matchScore({ setup, state }: SavedMatch): string {
  const team = setup.full ? `${teamOf(battingSide(setup.full)).name} ` : '';
  if (!state) return `${team}need ${setup.target} in ${setup.overs} over${setup.overs === 1 ? '' : 's'}`;
  const i = state.innings;
  return `${team}${i.runs}/${i.wickets} after ${Math.floor(i.legalBalls / 6)}.${i.legalBalls % 6} of ${setup.overs} over${setup.overs === 1 ? '' : 's'}`;
}
