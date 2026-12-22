import type { DeliveryResult, GameSnapshot } from '../../../packages/cricket';
import { splitOvers } from './matchLength';

type Bowling = NonNullable<GameSnapshot['bowling']>;

/** What the bowler bowls, in words. Practice and camera play hold every pace bowler to a slow band: that is just "pace". */
export function bowlerType({ style, pace }: Pick<Bowling, 'style' | 'pace'>): string {
  if (style !== 'pace') return style === 'finger-spin' ? 'Off spin' : 'Leg spin';
  return pace === 'fast' ? 'Fast' : pace === 'fast-medium' ? 'Fast-medium' : pace === 'medium' ? 'Medium pace' : 'Pace';
}

/** One bowler's figures. Byes, leg byes and run outs are not theirs. `order` names the bowler of each over. */
export function bowlerFigures(history: readonly DeliveryResult[], order: readonly string[], name: string) {
  const out = { balls: 0, runs: 0, wickets: 0 };
  splitOvers(history).forEach((over, i) => {
    if (order[i] !== name) return;
    for (const ball of over) {
      if (ball.legal !== false) out.balls++;
      if (ball.extra !== 'bye' && ball.extra !== 'leg-bye') out.runs += ball.runs;
      if (ball.wicket && ball.dismissal !== 'run-out') out.wickets++;
    }
  });
  return out;
}

/** Wickets, then runs, as a scorecard shows them: "1-12". */
export const figuresText = (f: { runs: number; wickets: number }) => `${f.wickets}-${f.runs}`;
