/**
 * Decision reviews: an umpire on the field who can be wrong when it is close, and the third umpire who looks again.
 *
 * Follows the ICC playing conditions for the Decision Review System (T20I, appendix D): a side asks for a review of a decision that
 * went against it; the third umpire checks the bat first, then where the ball pitched, where it hit the pad and whether it would
 * have hit the wicket; the centre of the ball decides, and where only a part of it is inside the line it stays "umpire's call",
 * which keeps the decision and does not cost the review. Close run-outs and stumpings are sent up by the umpire himself.
 * Not modelled: the exceptions for an impact three metres and more from the stumps.
 */
import { BALL_RADIUS, STEP, WICKET_HEIGHT, WICKET_WIDTH, WICKET_Z } from './config';
import { advanceBall, copyBall, type Ball, type Point } from './physics';
import type { LbwDecision } from './lbw';

export type ReviewKind = 'lbw' | 'caught' | 'run-out' | 'stumped';
export type Side = 'batting' | 'fielding';
export type Zone = 'in line' | 'outside off' | 'outside leg';
export interface Tracking {
  pitching: Zone | 'full toss';
  impact: Zone | "umpire's call";
  wickets: 'hitting' | "umpire's call" | 'missing';
  /** Where the ball would have reached the line of the stumps. */
  at: Point | null;
}
export type Verdict = 'stands' | "umpire's call" | 'overturned';

/** What the umpire was asked, and what really happened. Kept from the appeal until the ball is dead. */
export interface Appeal {
  kind: ReviewKind;
  /** The decision on the field. Not known yet for a run-out or stumping that goes straight to the third umpire. */
  onField: boolean | null;
  /** The bat touched the ball first. */
  bat: boolean;
  tracking: Tracking | null;
  strokeAttempted: boolean;
  /** Run-out and stumping: how far inside (above 0) or short of (below 0) the crease bat or foot was when the wicket was broken (m). */
  margin: number;
  runner: 0 | 1; end: 'striker' | 'bowler'; reason: string;
  /** World time of the moment that is looked at: pad, bat or broken wicket (s). */
  t: number;
  /** Would anybody ask? A ball that hit the pad a foot outside leg stump is not worth an appeal. */
  close: boolean;
}

export interface Review {
  appeal: Appeal;
  /** Whose review it is; the umpire's own for a run-out or stumping. */
  by: Side | 'umpire';
  stage: 'offer' | 'check' | 'done';
  /** Seconds in this stage, and how long it lasts. */
  clock: number; limit: number;
  /** The answer (out or not) and how it relates to the call on the field; the show tells it at the end. */
  out: boolean; verdict: Verdict;
  /** What the partner thinks, when the player has to choose. */
  advice: 'review it' | 'not sure' | 'leave it';
  /** Reviews left to the batting and the fielding side. */
  left: { batting: number; fielding: number };
}

const HALF = WICKET_WIDTH / 2, PART = HALF + BALL_RADIUS;

/** The path goes on from the pad, without the batter: where does it cross the line of the stumps? */
export function atTheStumps(from: Ball, scratch: Ball): Point | null {
  copyBall(scratch, from);
  for (let i = 0; i < 360; i++) {
    const { x, y, z } = scratch.position;
    advanceBall(scratch, STEP, true);
    const p = scratch.position;
    if (p.z >= WICKET_Z) { const k = (WICKET_Z - z) / Math.max(1e-9, p.z - z); return { x: x + (p.x - x) * k, y: y + (p.y - y) * k, z: WICKET_Z }; }
    if (p.z <= z + 1e-6) return null; // it will not get there
  }
  return null;
}

/** `d`: the engine's own LBW decision, for the places; `at`: the crossing at the stumps. */
export function track(d: Pick<LbwDecision, 'pitch' | 'impact' | 'hand'>, at: Point | null): Tracking {
  const hand = d.hand ?? 1, side = (x: number): Zone => (x * hand > 0 ? 'outside off' : 'outside leg');
  const pitching = !d.pitch ? 'full toss' : Math.abs(d.pitch.x) <= HALF ? 'in line' : side(d.pitch.x);
  const ix = d.impact!.x, impact = Math.abs(ix) <= HALF ? 'in line' : Math.abs(ix) < PART ? "umpire's call" : side(ix);
  let wickets: Tracking['wickets'] = 'missing';
  if (at) {
    if (Math.abs(at.x) <= HALF && at.y <= WICKET_HEIGHT) wickets = 'hitting';
    else if (Math.abs(at.x) < PART && at.y < WICKET_HEIGHT + BALL_RADIUS) wickets = "umpire's call";
  }
  return { pitching, impact, wickets, at };
}

/** The third umpire's answer to an LBW, given the call on the field (ICC 3.4.4 to 3.4.6). */
export function judgeLbw(t: Tracking, bat: boolean, onField: boolean, strokeAttempted: boolean, impactSide: 'off' | 'leg'): { out: boolean; verdict: Verdict } {
  const say = (out: boolean, call = false): { out: boolean; verdict: Verdict } => ({ out, verdict: out !== onField ? 'overturned' : call ? "umpire's call" : 'stands' });
  if (bat || t.pitching === 'outside leg') return say(false);
  // With no stroke offered it may also hit him outside off stump.
  const padOk = t.impact === 'in line' || (!strokeAttempted && impactSide === 'off');
  if (!padOk && t.impact !== "umpire's call") return say(false);
  if (t.wickets === 'missing') return say(false);
  if (!padOk || t.wickets === "umpire's call") return say(onField, true);
  return say(true);
}

/** `r`: a random number from 0 to 1. Two make one from the bell curve. */
const bell = (r: () => number) => Math.sqrt(-2 * Math.log(Math.max(1e-9, r()))) * Math.cos(2 * Math.PI * r());
/** How well the umpire sees (m, one standard deviation) and hears. */
const SEES = { pitch: .036, pad: .035, stumpsX: .055, stumpsY: .075 }, MISSES_EDGE = .28;
/** Now and then somebody is in his way and he goes by the shout: he sees this many times worse, and gives what looks near enough (m). */
const BLIND = { share: .24, worse: 2.4, near: .11 };

/** The call on the field: what he thinks he saw. In doubt it is not out. */
export function umpireLbw(d: LbwDecision, at: Point | null, strokeAttempted: boolean, r: () => number): boolean {
  const hand = d.hand ?? 1, heard = !!d.batFirst && r() > MISSES_EDGE;
  const blind = r() < BLIND.share, poor = blind ? BLIND.worse : 1, near = blind ? BLIND.near : 0, pitch = d.pitch ? d.pitch.x * hand + bell(r) * SEES.pitch * poor : 0, pad = d.impact!.x * hand + bell(r) * SEES.pad * poor;
  const x = at ? at.x + bell(r) * SEES.stumpsX * poor : 9, y = at ? at.y + bell(r) * SEES.stumpsY * poor : 9;
  if (heard || pitch < -PART - near) return false;
  if (pad < -PART - near || (pad > PART + near && strokeAttempted)) return false;
  return Math.abs(x) < HALF + .012 + near && y < WICKET_HEIGHT + near;
}

/** Worth an appeal: near enough on every count that a side might fancy it. */
export function closeLbw(d: LbwDecision, at: Point | null, strokeAttempted: boolean): boolean {
  const hand = d.hand ?? 1, pad = d.impact!.x * hand;
  return !!at && Math.abs(at.x) < HALF + .13 && at.y < WICKET_HEIGHT + .14 && pad > -.2 && (pad < .22 || !strokeAttempted) && (!d.pitch || d.pitch.x * hand > -.24);
}

/** A run-out or stumping nearer than this (m) goes to the third umpire; beyond it the umpire can see it himself. */
export const REFER = { short: .75, home: .5 } as const;

/** How long the third umpire's checks take (s), in the order in which he makes them. */
export type Step = 'no-ball' | 'edge' | 'pitching' | 'impact' | 'wickets' | 'line';
const STEPS: Record<ReviewKind, readonly (readonly [Step, number])[]> = {
  lbw: [['no-ball', 1.6], ['edge', 3.4], ['pitching', 2.2], ['impact', 1.5], ['wickets', 2.3]],
  caught: [['no-ball', 1.6], ['edge', 4.6]],
  'run-out': [['line', 6.2]],
  stumped: [['no-ball', 1.6], ['edge', 2.6], ['line', 4.8]],
};
/** With the bat on it there is nothing to track. */
export function stepsOf(a: Pick<Appeal, 'kind' | 'bat'>) { return a.kind === 'lbw' && a.bat ? STEPS.lbw.slice(0, 2) : STEPS[a.kind]; }
export const checkSeconds = (a: Pick<Appeal, 'kind' | 'bat'>) => stepsOf(a).reduce((n, [, s]) => n + s, 0);
/** The check that is on at `t` seconds, and how far it is (0 to 1). */
export function stepAt(a: Pick<Appeal, 'kind' | 'bat'>, t: number): { step: Step; k: number; index: number } {
  const steps = stepsOf(a);
  for (let i = 0; i < steps.length; i++) { const [step, s] = steps[i]; if (t < s || i === steps.length - 1) return { step, k: Math.min(1, t / s), index: i }; t -= s; }
  return { step: 'no-ball', k: 0, index: 0 };
}

/** The player has this long to ask (15 s on the ground; nobody wants to wait that long in a game), the computer takes this long to think. */
export const OFFER_SECONDS = 10, THINKS = 2.4, DECISION_SECONDS = 2.8;
/** Reviews a side may lose in an innings. */
export const REVIEWS = 2;

/** Does the computer ask? It has a fair idea of what happened, and is keener with little to lose. */
export function computerAsks(wouldWin: boolean, umpiresCall: boolean, left: number, lastChance: boolean, r: number): boolean {
  if (left <= 0) return false;
  return r < (wouldWin ? .74 : umpiresCall ? .3 : .1) + (lastChance ? .16 : 0);
}
/** What the batter at the other end (or the keeper) says: usually right, never certain. */
export function partnerSays(wouldWin: boolean, umpiresCall: boolean, r: number): Review['advice'] {
  if (umpiresCall) return r < .6 ? 'not sure' : r < .8 ? 'review it' : 'leave it';
  const right = wouldWin ? 'review it' : 'leave it', wrong = wouldWin ? 'leave it' : 'review it';
  return r < .66 ? right : r < .92 ? 'not sure' : wrong;
}
