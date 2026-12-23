/**
 * A whole match: the toss, both sides batting, and a result. Each innings is an ordinary innings of the engine; this only
 * decides who bats, what is needed and who won. The player's side is CREASE XI.
 */
import { AWAY, batterSlot, HOME, type Team } from '../../../packages/cricket/teams';

export type Side = 'you' | 'them';
export type Coin = 'heads' | 'tails';
export interface InningsLine { runs: number; wickets: number; balls: number; overs: { runs: number; wickets: number }[]; best: string }
export interface FullMatch {
  /** Who bats first. */
  first: Side;
  /** How the player bats; bowling is always with keys or touch. */
  batInput: 'manual' | 'camera';
  /** The first innings, once it is over. */
  done?: InningsLine;
}

export const WICKETS = 10;
export const other = (side: Side): Side => side === 'you' ? 'them' : 'you';
export const teamOf = (side: Side): Team => side === 'you' ? HOME : AWAY;
export const battingSide = (m: FullMatch): Side => m.done ? other(m.first) : m.first;
export const roleNow = (m: FullMatch): 'bat' | 'bowl' => battingSide(m) === 'you' ? 'bat' : 'bowl';
/** 0 in the first innings: there is nothing to chase yet. */
export const targetNow = (m: FullMatch): number => m.done ? m.done.runs + 1 : 0;

/** The coin of a match: always the same for one seed. The computer prefers to chase, as most sides do in short cricket. */
export function toss(seed: number, call: Coin): { coin: Coin; won: boolean; theirs: 'bat' | 'bowl' } {
  let h = Math.imul(seed ^ 0x9e3779b9, 0x85ebca6b);
  h ^= h >>> 13; h = Math.imul(h, 0xc2b2ae35); h ^= h >>> 16;
  const coin: Coin = h & 1 ? 'heads' : 'tails';
  return { coin, won: coin === call, theirs: (h >>> 1) % 5 < 2 ? 'bat' : 'bowl' };
}

/** "RAYDEN 24 (15)" for the batter with most runs; empty when nobody scored. */
export function bestBatter(side: Side, batters: readonly { id: number; runs: number; balls: number }[]): string {
  const best = [...batters].sort((a, b) => b.runs - a.runs || a.balls - b.balls)[0];
  return best?.runs ? `${playerName(side, best.id)} ${best.runs} (${best.balls})` : '';
}
export const playerNumber = (side: Side, id: number): number => { const team = teamOf(side); return team.players[batterSlot(team, id)].number; };
export const playerName = (side: Side, id: number): string => { const team = teamOf(side); return team.players[batterSlot(team, id)].name; };

const some = (n: number, thing: string) => `${n} ${thing}${n === 1 ? '' : 's'}`;
export function matchResult(m: FullMatch, second: { runs: number; wickets: number }): { winner: Side | null; text: string } {
  if (!m.done) throw new Error('The first innings is not over');
  const chasing = other(m.first), short = m.done.runs - second.runs;
  if (short < 0) return { winner: chasing, text: `${teamOf(chasing).name} won by ${some(WICKETS - second.wickets, 'wicket')}` };
  if (short > 0) return { winner: m.first, text: `${teamOf(m.first).name} won by ${some(short, 'run')}` };
  return { winner: null, text: 'Match tied' };
}

const whole = (v: unknown) => Number.isInteger(v) && (v as number) >= 0;
/** True for a full match read back from the device that can be gone on with. */
export function isFullMatch(v: unknown): v is FullMatch {
  const m = v as FullMatch | null, d = m?.done;
  if (!m || !['you', 'them'].includes(m.first) || !['manual', 'camera'].includes(m.batInput)) return false;
  return d === undefined || (!!d && [d.runs, d.wickets, d.balls].every(whole) && typeof d.best === 'string' && Array.isArray(d.overs) && d.overs.every(o => whole(o?.runs) && whole(o?.wickets)));
}
