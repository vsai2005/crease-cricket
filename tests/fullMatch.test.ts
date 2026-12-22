import { describe, expect, it } from 'vitest';
import { CricketGame } from '../packages/cricket';
import { battingSide, bestBatter, isFullMatch, matchResult, playerName, roleNow, targetNow, toss, type FullMatch, type InningsLine } from '../apps/web/src/fullMatch';
import { matchOptions, matchScore, readMatch, writeMatch, type MatchSetup } from '../apps/web/src/savedMatch';
import { bowlingAttack } from '../packages/cricket/bowling';

const line = (runs: number, wickets = 4): InningsLine => ({ runs, wickets, balls: 30, overs: [{ runs, wickets }], best: '' });
const chase: FullMatch = { first: 'them', batInput: 'manual', done: line(41) };

describe('the toss', () => {
  it('is fair, does not depend on the call, and is the same each time for one match', () => {
    let heads = 0, bat = 0;
    for (let seed = 1; seed <= 2000; seed++) {
      const h = toss(seed, 'heads'), t = toss(seed, 'tails');
      expect(h.coin).toBe(t.coin);
      expect(h.won).toBe(!t.won);
      expect(toss(seed, 'heads')).toEqual(h);
      heads += Number(h.coin === 'heads'); bat += Number(h.theirs === 'bat');
    }
    expect(heads / 2000).toBeGreaterThan(0.46); expect(heads / 2000).toBeLessThan(0.54);
    expect(bat / 2000).toBeGreaterThan(0.3); expect(bat / 2000).toBeLessThan(0.5);
  });
});

describe('a whole match', () => {
  it('has each side bat once, the second with one more than the first to get', () => {
    const start: FullMatch = { first: 'you', batInput: 'camera' };
    expect([battingSide(start), roleNow(start), targetNow(start)]).toEqual(['you', 'bat', 0]);
    const next = { ...start, done: line(57) };
    expect([battingSide(next), roleNow(next), targetNow(next)]).toEqual(['them', 'bowl', 58]);
    expect([battingSide(chase), roleNow(chase), targetNow(chase)]).toEqual(['you', 'bat', 42]);
  });

  it('is won by runs or by wickets, or tied', () => {
    expect(matchResult(chase, { runs: 42, wickets: 3 })).toEqual({ winner: 'you', text: 'CREASE XI won by 7 wickets' });
    expect(matchResult(chase, { runs: 44, wickets: 9 }).text).toBe('CREASE XI won by 1 wicket');
    expect(matchResult(chase, { runs: 40, wickets: 10 })).toEqual({ winner: 'them', text: 'HORIZON XI won by 1 run' });
    expect(matchResult(chase, { runs: 41, wickets: 2 })).toEqual({ winner: null, text: 'Match tied' });
  });

  it('names the best batter, the quicker one when two made the same', () => {
    expect(bestBatter('you', [{ id: 0, runs: 12, balls: 9 }, { id: 2, runs: 12, balls: 7 }])).toBe(`${playerName('you', 2)} 12 (7)`);
    expect(bestBatter('you', [{ id: 0, runs: 0, balls: 3 }])).toBe('');
  });

  it('can be left between the innings and gone on with', () => {
    const items = new Map<string, string>(), store = { getItem: (k: string) => items.get(k) ?? null, setItem: (k: string, v: string) => { items.set(k, v); }, removeItem: (k: string) => { items.delete(k); } };
    const setup: MatchSetup = { input: 'manual', role: 'bat', difficulty: 'club', hand: 'right', control: 'easy', movement: 'compact', overs: 5, target: 42, seed: 7, attack: bowlingAttack(5, 7), full: chase };
    writeMatch(store, { setup, ladder: { step: 0, hits: 0, misses: 0 }, state: null });
    const back = readMatch(store)!;
    expect(back.setup).toEqual(setup);
    expect(back.state).toBeNull();
    expect(matchScore(back)).toBe('CREASE XI need 42 in 5 overs');
    // Without a finished first innings there is nothing to go on with, and the target has to follow from it.
    for (const full of [{ ...chase, done: undefined }, { ...chase, done: line(60) }, { ...chase, first: 'us' }]) {
      writeMatch(store, { setup: { ...setup, full: full as FullMatch }, ladder: { step: 0, hits: 0, misses: 0 }, state: null });
      expect(readMatch(store)).toBeNull();
    }
    expect(isFullMatch({ first: 'you', batInput: 'manual' })).toBe(true);
    expect(isFullMatch(null)).toBe(false);
  });

  it('plays a first innings without a target to the end of its overs', () => {
    const seed = 3, setup: MatchSetup = { input: 'manual', role: 'bowl', difficulty: 'club', hand: 'right', control: 'easy', movement: 'compact', overs: 1, target: 0, seed, attack: bowlingAttack(1, seed), full: { first: 'them', batInput: 'manual' } };
    const game = new CricketGame({ ...matchOptions(setup), autoRun: true });
    for (let ball = 0; ball < 20 && game.getSnapshot().phase !== 'complete'; ball++) {
      game.start();
      for (let i = 0; i < 3600 && !['ready', 'complete'].includes(game.getSnapshot().phase); i++) game.update(1 / 60);
    }
    const s = game.getSnapshot(), card = game.battingCard;
    expect(s.phase).toBe('complete');
    expect(s.balls === 6 || s.wickets === 10).toBe(true);
    expect(card.batters.reduce((sum, b) => sum + b.runs, 0)).toBeLessThanOrEqual(s.score);
    expect(card.batters.filter(b => b.out)).toHaveLength(s.wickets);
  });
});
