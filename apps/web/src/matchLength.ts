import type { Difficulty } from '../../../packages/cricket';

/** Match length chosen at setup. Ten overs is the default (asked for by the owner, Dec 2026). */
export const MATCH_OVERS = [1, 5, 10] as const;
export type MatchOvers = typeof MATCH_OVERS[number];
export const DEFAULT_OVERS: MatchOvers = 10;

type Targets = Record<MatchOvers, Record<Difficulty, number>>;
/** Set from simulated ten-over innings (docs/MATCH_LENGTH.md), not by multiplying the one-over target: nobody keeps up
 *  18 to 30 an over for ten overs. The computer scores slower than a player, so defending has its own, lower numbers. */
const CHASE: Targets = {
  1: { practice: 18, club: 24, pro: 30 },
  5: { practice: 50, club: 65, pro: 70 },
  10: { practice: 90, club: 125, pro: 130 },
};
const DEFEND: Targets = {
  1: CHASE[1],
  5: { practice: 20, club: 30, pro: 33 },
  10: { practice: 32, club: 56, pro: 62 },
};

export function matchTarget(overs: MatchOvers, difficulty: Difficulty, role: 'bat' | 'bowl') {
  return (role === 'bowl' ? DEFEND : CHASE)[overs][difficulty];
}

export const oversLabel = (overs: number) => overs === 1 ? 'one over' : `${overs} overs`;

interface Ball { runs: number; wicket: boolean; legal?: boolean }

/** Deliveries grouped by over. Wides and no-balls stay in the over they were bowled in. */
export function splitOvers<T extends Ball>(history: readonly T[]): T[][] {
  const overs: T[][] = [];
  let legal = 0;
  for (const ball of history) {
    (overs[Math.floor(legal / 6)] ??= []).push(ball);
    if (ball.legal !== false) legal++;
  }
  return overs;
}

/** The over on show (a finished over stays until the next one's first ball) and how many legal balls it still has. */
export function currentOver<T extends Ball>(history: readonly T[]): { balls: T[]; left: number } {
  const balls = splitOvers(history).at(-1) ?? [];
  return { balls, left: Math.max(0, 6 - balls.filter(b => b.legal !== false).length) };
}

export const overTotals = (history: readonly Ball[]) =>
  splitOvers(history).map(over => ({ runs: over.reduce((sum, b) => sum + b.runs, 0), wickets: over.filter(b => b.wicket).length }));
