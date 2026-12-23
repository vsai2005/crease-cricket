import { describe, expect, it } from 'vitest';
import { bowlerFigures, bowlerType, figuresText } from '../apps/web/src/bowlers';
import { matchTarget } from '../apps/web/src/matchLength';
import { BOWLER_LOOKS } from '../apps/web/src/render/squad';
import { bowlerLimit, bowlingAttack, CricketGame, type CricketOptions, type DeliveryResult, type GameSnapshot } from '../packages/cricket';
import { BOWLERS } from '../packages/cricket/bowling';
import { WICKET_Z } from '../packages/cricket/config';

const over = (s: GameSnapshot) => Math.floor(s.balls / 6);

/** Plays leaves only and reports each ball at its release, or the state it left behind. */
function innings(options: CricketOptions, each: (s: GameSnapshot, game: CricketGame) => void, balls = Infinity) {
  const game = new CricketGame({ difficulty: 'club', target: 0, ...options });
  for (let n = 0; n < balls && game.getSnapshot().phase === 'ready'; n++) {
    game.start();
    each(game.getSnapshot(), game);
    while (!['ready', 'complete'].includes(game.getSnapshot().phase)) game.update(1 / 30);
  }
  return game;
}

describe('the order of the bowlers', () => {
  it('keeps to a fifth of the overs each, and never two in a row', () => {
    for (const overs of [1, 2, 5, 7, 10, 20]) for (let seed = 1; seed <= 60; seed++) {
      const order = bowlingAttack(overs, seed);
      expect(order).toHaveLength(overs);
      expect(order.every(id => BOWLERS[id] && !BOWLERS[id].machine)).toBe(true);
      expect(order.some((id, i) => i > 0 && id === order[i - 1])).toBe(false);
      for (const id of new Set(order)) expect(order.filter(x => x === id).length).toBeLessThanOrEqual(bowlerLimit(overs));
    }
    expect([1, 5, 10, 50].map(bowlerLimit)).toEqual([1, 1, 2, 10]);
  });

  it('uses five bowlers, pace first and last, in an order that changes with the match', () => {
    const orders = Array.from({ length: 60 }, (_, seed) => bowlingAttack(10, seed));
    expect(orders.every(o => new Set(o).size === 5 && BOWLERS[o[0]].style === 'pace' && BOWLERS[o[9]].style === 'pace')).toBe(true);
    expect(orders.every(o => o.filter(id => BOWLERS[id].style !== 'pace').length === 4)).toBe(true);
    expect(new Set(orders.map(String)).size).toBeGreaterThan(6);
    expect(bowlingAttack(10, 77)).toEqual(bowlingAttack(10, 77));
  });

  it('gives each of them a look of their own', () => {
    const people = Object.values(BOWLERS).filter(b => !b.machine).map(b => b.name);
    expect(people.length).toBeGreaterThanOrEqual(5);
    expect(new Set(people).size).toBe(people.length);
    expect(Object.keys(BOWLER_LOOKS).sort()).toEqual([...people].sort());
  });

  it('leaves a single over to a fast bowler, whom its target is set for', () => {
    expect(new Set(Array.from({ length: 40 }, (_, seed) => bowlingAttack(1, seed)[0]))).toEqual(new Set(['swing', 'express']));
    expect(matchTarget(1, 'club', 'bat')).toBe(15); // 24 before 2026-12-23 (docs/MATCH_LENGTH.md)
  });
});

describe('a new bowler each over', () => {
  const attack = bowlingAttack(10, 4);

  it('changes the bowler after six legal balls, wides or not', () => {
    const seen: string[] = [];
    const game = innings({ seed: 4, overs: 10, attack, wickets: 99 }, s => {
      seen[over(s)] ??= s.delivery!.bowler;
      expect(s.delivery!.bowler).toBe(seen[over(s)]);
      expect(s.bowling!.bowler).toBe(seen[over(s)]);
    });
    const s = game.getSnapshot();
    expect([s.phase, s.balls]).toEqual(['complete', 60]);
    expect(s.history.length).toBeGreaterThan(60); // some wides
    expect(seen).toEqual(attack.map(id => BOWLERS[id].name));
    expect(s.bowling!.order).toEqual(attack.map(id => BOWLERS[id].name));
  }, 60_000);

  it('changes the run-up, the field and the keeper with them, but not the pitch', () => {
    const at = (attack: string[]) => {
      let out!: { keeper: number; runup: number; preset: string; pitch: string };
      innings({ seed: 8, overs: 2, attack, wickets: 10 }, (s, game) => {
        if (over(s) !== 1 || out) return;
        const inner = game as unknown as { presetFor(): string; pitchKind: string };
        out = { keeper: s.fielders!.find(f => f.role === 'keeper')!.homeZ, runup: s.bowling!.timeline.runup, preset: inner.presetFor(), pitch: inner.pitchKind };
      }, 8);
      return out;
    };
    const spin = at(['swing', 'offspin']), pace = at(['offspin', 'swing']);
    expect(spin.keeper).toBeLessThan(pace.keeper - 3);
    expect(spin.runup).toBeLessThan(pace.runup);
    expect([spin.preset, pace.preset].map(p => p.split('-')[0])).toEqual(['spin', 'pace']);
    expect(spin.pitch).toBe(pace.pitch);
  });

  it('has the keeper up to the stumps for spin and further back the faster the bowler, at every difficulty', () => {
    const back = (difficulty: 'practice' | 'club' | 'pro', id: string) => {
      const game = new CricketGame({ seed: 5, difficulty, overs: 2, attack: [id, 'medium'], runup: 'none' }); game.start();
      return game.getSnapshot().fielders!.find(f => f.role === 'keeper')!.homeZ - WICKET_Z;
    };
    for (const difficulty of ['practice', 'club', 'pro'] as const) {
      for (const spinner of ['offspin', 'legspin']) expect(back(difficulty, spinner)).toBeLessThan(1);
      for (const pace of ['medium', 'swing', 'express']) expect(back(difficulty, pace)).toBeGreaterThanOrEqual(5);
    }
    expect(back('pro', 'medium')).toBeLessThan(back('pro', 'swing'));
    expect(back('pro', 'swing')).toBeLessThan(back('pro', 'express'));
  });

  it('keeps the field a player asked for when a spinner follows a fast bowler', () => {
    const game = innings({ seed: 8, overs: 2, attack: ['swing', 'offspin'] }, (s, g) => { if (s.balls === 0) g.setField('attack'); }, 7);
    expect((game as unknown as { presetFor(): string }).presetFor()).toBe('spin-attack');
  });

  it('starts again with the first bowler after a reset', () => {
    const game = innings({ seed: 4, overs: 10, attack }, () => {}, 8);
    expect(game.getSnapshot().bowling!.bowler).toBe(BOWLERS[attack[1]].name);
    game.reset();
    expect(game.getSnapshot().bowling!.bowler).toBe(BOWLERS[attack[0]].name);
  });

  it('is off unless asked for: one bowler still bowls every over', () => {
    const names = new Set<string>();
    const game = innings({ seed: 4, overs: 2, bowler: 'offspin' }, s => names.add(s.delivery!.bowler), 9);
    expect([...names]).toEqual([BOWLERS.offspin.name]);
    expect(game.getSnapshot().bowling!.order).toBeUndefined();
  });
});

describe('the speed of the attack', () => {
  const everyone = ['swing', 'offspin', 'express', 'legspin', 'medium'];
  /** First balls of 40 innings by each bowler: fastest ball (km/h) and no-balls. */
  function sample(options: CricketOptions, step = 0) {
    const out: Record<string, { top: number; noBalls: number }> = {};
    for (const id of everyone) {
      const o = out[id] = { top: 0, noBalls: 0 };
      for (let seed = 1; seed <= 40; seed++) {
        const game = new CricketGame({ target: 0, ...options, attack: [id], seed });
        game.setPaceStep(step);
        game.start();
        const d = (game as unknown as { delivery: { frontFootZ: number } }).delivery;
        o.top = Math.max(o.top, game.getSnapshot().deliverySpeed * 3.6);
        if (d.frontFootZ - 0.15 > -8.84) o.noBalls++;
      }
    }
    return out;
  }
  const tops = (s: ReturnType<typeof sample>) => Object.values(s).map(x => x.top);

  it('is gentle in Practice, without no-balls', () => {
    const s = sample({ difficulty: 'practice' });
    expect(Math.max(...tops(s))).toBeLessThan(85);
    expect(Object.values(s).every(x => x.noBalls === 0)).toBe(true);
  });

  it('has no express bowler at Club, and one at Pro', () => {
    expect(Math.max(...tops(sample({ difficulty: 'club' })))).toBeLessThan(132);
    expect(sample({ difficulty: 'pro' }).express.top).toBeGreaterThan(138);
  });

  it('is slow enough for camera play from every bowler, and climbs the pace ladder', () => {
    const options: CricketOptions = { difficulty: 'club', batControl: 'live', readablePace: true, startPace: 'crawl' };
    const slow = sample(options), next = sample(options, 1);
    expect(Math.max(...tops(slow))).toBeLessThan(58);
    for (const id of everyone) expect(next[id].top).toBeGreaterThan(slow[id].top);
    const game = new CricketGame({ ...options, seed: 1, attack: ['offspin'] });
    expect([game.setPaceStep(0), game.setPaceStep(1), game.setPaceStep(2)]).toEqual(['crawl', 'gentle', 'slow']);
  });
});

describe('balls at camera and practice speed', () => {
  it('stay in reach from every bowler: no cutters, googlies or slower balls, half the spin', () => {
    for (const options of [{ difficulty: 'practice' }, { difficulty: 'practice', batControl: 'live', readablePace: true, startPace: 'crawl' }, { difficulty: 'club', batControl: 'live', readablePace: true }] as CricketOptions[]) {
      for (const id of ['swing', 'express', 'medium', 'offspin', 'legspin']) {
        let wide = 0; const kinds = new Set<string>();
        for (let seed = 1; seed <= 150; seed++) {
          const game = new CricketGame({ ...options, target: 0, attack: [id], seed });
          game.start();
          const d = (game as unknown as { delivery: { creaseX: number; variation: string } }).delivery;
          if (Math.abs(d.creaseX) > 0.9) wide++;
          kinds.add(d.variation);
        }
        expect(wide, `${id} ${JSON.stringify(options)}`).toBeLessThanOrEqual(2);
        for (const v of ['off-cutter', 'leg-cutter', 'slower-ball', 'googly', 'reverse-swing', 'back-spinner']) expect(kinds.has(v)).toBe(false);
        expect(kinds.size).toBeGreaterThan(1);
      }
    }
  });

  it('keep the full repertoire for Club and Pro with keys', () => {
    const kinds = (id: string) => new CricketGame({ difficulty: 'club', attack: [id] }).bowlerVariations;
    expect(kinds('swing')).toEqual(BOWLERS.swing.variations);
    expect(kinds('legspin')).toContain('googly');
  });
});

describe('what the scorecard says about a bowler', () => {
  const ball = (over: Partial<DeliveryResult> = {}): DeliveryResult => ({ runs: 1, wicket: false, quality: 'good', shot: 'straight', legal: true, extra: null, dismissal: null, ...over });

  it('counts their own overs, and leaves out byes and run outs', () => {
    const history = [ball({ runs: 4 }), ball({ runs: 2, extra: 'bye' }), ball({ runs: 1, extra: 'wide', legal: false }), ball({ runs: 0, wicket: true, dismissal: 'bowled' }), ball({ runs: 1, wicket: true, dismissal: 'run-out' }), ball({ runs: 0 }), ball({ runs: 0 }),
      ball({ runs: 6 })];
    const order = ['A', 'B'];
    expect(bowlerFigures(history, order, 'A')).toEqual({ balls: 6, runs: 6, wickets: 1 });
    expect(bowlerFigures(history, order, 'B')).toEqual({ balls: 1, runs: 6, wickets: 0 });
    expect(figuresText({ runs: 12, wickets: 1 })).toBe('1-12');
  });

  it('names the kind of bowling', () => {
    expect(bowlerType({ style: 'finger-spin', pace: 'slow' })).toBe('Off spin');
    expect(bowlerType({ style: 'wrist-spin', pace: 'slow' })).toBe('Leg spin');
    expect(bowlerType({ style: 'pace', pace: 'fast' })).toBe('Fast');
    expect(bowlerType({ style: 'pace', pace: 'slow' })).toBe('Pace');
  });
});
