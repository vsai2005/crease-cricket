import { describe, expect, it } from 'vitest';
import { bowlingAttack, CricketGame, type CricketOptions, type MatchState } from '../packages/cricket';

const setup = (seed: number, more: CricketOptions = {}): CricketOptions =>
  ({ seed, difficulty: 'club', overs: 3, target: 60, attack: bowlingAttack(5, seed).slice(0, 3), aiBatter: 'good', ...more });
const phase = (g: CricketGame) => g.getSnapshot().phase;
function start(g: CricketGame) {
  g.start();
  const { delivery, deliverySpeed, pitchPrediction } = g.getSnapshot();
  return { delivery, deliverySpeed, pitchPrediction };
}
function ball(g: CricketGame) {
  const coming = start(g);
  while (!['ready', 'complete'].includes(phase(g))) g.update(1 / 30);
  return coming;
}
/** Closed and opened again: only what fits in a text file survives. */
function reopen(g: CricketGame, options: CricketOptions) {
  const next = new CricketGame(options);
  expect(next.restore(JSON.parse(JSON.stringify(g.save())))).toBe(true);
  return next;
}
const shown = (g: CricketGame) => {
  const { score, wickets, balls, history, batters, strikerId, extras, freeHit, bowling } = g.getSnapshot();
  return { score, wickets, balls, history, batters, strikerId, extras, freeHit, bowler: bowling!.bowler, order: bowling!.order };
};

describe('a match that was closed goes on where it was', () => {
  it('has the same score, bowler and next ball after every ball of a match', () => {
    for (const seed of [3, 21]) {
      const options = setup(seed), g = new CricketGame(options);
      let n = 0;
      while (phase(g) === 'ready') {
        const next = n ? reopen(g, options) : new CricketGame(options);
        expect(shown(next)).toEqual(shown(g));
        expect(start(next), `seed ${seed} ball ${n}`).toEqual(ball(g));
        n++;
      }
      expect(n).toBeGreaterThan(8);
    }
  });

  it('can be closed after every ball and still ends as a match', () => {
    for (const seed of [3, 21]) {
      const options = setup(seed);
      let g = new CricketGame(options), n = 0;
      while (phase(g) === 'ready') { ball(g); n++; if (phase(g) === 'ready') g = reopen(g, options); }
      const s = g.getSnapshot();
      expect(s.phase).toBe('complete');
      expect(s.history).toHaveLength(n);
      expect(s.history.reduce((sum, h) => sum + h.runs, 0)).toBe(s.score);
      expect(s.score >= 60 || s.balls === 18 || s.wickets === 10).toBe(true);
    }
  });

  it('bowls a ball again when the game was closed while it was in play', () => {
    const options = setup(5), g = new CricketGame(options);
    ball(g); ball(g);
    const between = JSON.stringify(g.save());
    g.start();
    const coming = g.getSnapshot();
    while (phase(g) === 'bowling') { expect(JSON.stringify(g.save())).toBe(between); g.update(1 / 30); }
    g.pause();
    expect(JSON.stringify(g.save())).toBe(between);
    const next = reopen(g, options);
    expect(next.getSnapshot().balls).toBe(coming.balls);
    next.start();
    expect(next.getSnapshot().deliverySpeed).toBe(coming.deliverySpeed);
    expect(next.getSnapshot().delivery).toEqual(coming.delivery);
  });

  it('counts a ball as soon as it is over, before the players are back in place', () => {
    const g = new CricketGame(setup(5));
    g.start();
    while (phase(g) !== 'result') g.update(1 / 30);
    expect(g.save()!.history).toHaveLength(1);
  });

  it('keeps the batters\' confidence, the pace step and the chosen field', () => {
    const options = setup(6, { aiBatter: undefined, manualBatting: {}, readablePace: true }), g = new CricketGame(options);
    (g as unknown as { battingConfidence: { record(b: number, q: string): void } }).battingConfidence.record(0, 'perfect');
    ball(g);
    g.setPaceStep(1); g.setField('defend');
    const next = reopen(g, options), a = g.save()!, b = next.save()!;
    expect(a.confidence).toEqual([[0, 0.43]]);
    expect(b).toEqual(a);
    expect(next.getSnapshot().manualBatting!.confidence).toBe(g.getSnapshot().manualBatting!.confidence);
    expect(next.getSnapshot().bowling).toEqual(g.getSnapshot().bowling);
  });

  it('has nothing to keep before the first ball or after the last', () => {
    const g = new CricketGame(setup(9, { overs: 1 }));
    expect(g.save()).toBeNull();
    g.start(); g.update(1 / 30);
    expect(g.save()).toBeNull();
    while (!['ready', 'complete'].includes(phase(g))) g.update(1 / 30);
    expect(g.save()).not.toBeNull();
    while (phase(g) === 'ready') { g.start(); while (!['ready', 'result', 'complete'].includes(phase(g))) g.update(1 / 30); if (g.getSnapshot().result) break; while (!['ready', 'complete'].includes(phase(g))) g.update(1 / 30); }
    expect(g.save()).toBeNull();
  });
});

describe('a save that cannot be used', () => {
  const options = setup(8), g = new CricketGame(options);
  for (let n = 0; n < 9; n++) ball(g);
  const good = JSON.stringify(g.save());
  const refused = (value: unknown, set = options) => {
    const game = new CricketGame(set), before = shown(game);
    expect(game.restore(value)).toBe(false);
    expect(shown(game)).toEqual(before);
    return true;
  };

  it('is refused in a match with another set-up', () => {
    expect(new CricketGame(options).restore(JSON.parse(good))).toBe(true);
    for (const other of [{ overs: 5 }, { target: 61 }, { target: 0 }, { wickets: 3 }]) refused(JSON.parse(good), { ...options, ...other });
  });

  it('is refused when it is damaged, and the game stays playable', () => {
    for (const value of [null, undefined, 3, 'x', [], {}, { innings: {} }]) refused(value);
    const edits: ((s: MatchState) => void)[] = [
      s => { s.innings.runs += 6; }, s => { s.innings.wickets++; }, s => { s.innings.legalBalls--; }, s => { s.innings.nextSeq++; },
      s => { s.innings.striker = s.innings.nonStriker; }, s => { s.innings.striker = 40; }, s => { s.innings.batters.pop(); },
      s => { s.innings.batters[0].runs = -1; }, s => { s.innings.batters[1].out = 'tired' as never; }, s => { s.innings.complete = true; },
      s => { s.innings.log.pop(); }, s => { s.innings.log[2].totalRuns = NaN; }, s => { s.innings.extras.wides = '1' as never; },
      s => { delete (s.innings as Partial<MatchState['innings']>).bowler; }, s => { s.history.pop(); }, s => { s.history[0].runs++; }, s => { s.memory.length = 2; },
      s => { s.rng = 0.5; }, s => { s.paceStep = 7; }, s => { s.field = 'deep' as never; }, s => { s.confidence = [[0, 9]]; }, s => { s.confidence = null as never; },
    ];
    for (const edit of edits) { const s = JSON.parse(good) as MatchState; edit(s); refused(s); }
    const game = new CricketGame(options);
    expect(game.restore({})).toBe(false);
    ball(game);
    expect(game.getSnapshot().history).toHaveLength(1);
  });
});
