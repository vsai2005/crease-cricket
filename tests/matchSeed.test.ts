import { describe, expect, it } from 'vitest';
import { matchSeed } from '../apps/web/src/matchSeed';
import { CricketGame } from '../packages/cricket';

function balls(seed: number, count = 6) {
  const game = new CricketGame({ seed, difficulty: 'club', overs: 1, target: 0 }), out: { ball: string; luck: number }[] = [];
  for (let n = 0; n < count && game.getSnapshot().phase === 'ready'; n++) {
    game.start();
    const s = game.getSnapshot();
    out.push({ ball: `${s.deliveryInfo?.variation} ${s.deliveryInfo?.length} ${s.deliverySpeed.toFixed(3)}`, luck: (game as unknown as { world: { rng: number } }).world.rng });
    for (let i = 0; i < 60 * 40 && !['ready', 'complete'].includes(game.getSnapshot().phase); i++) game.update(1 / 60);
  }
  return out;
}

describe('the seed of a match', () => {
  it('is new each time', () => {
    const seeds = Array.from({ length: 20 }, () => matchSeed(''));
    expect(seeds.every(s => Number.isInteger(s) && s === (s | 0))).toBe(true);
    expect(new Set(seeds).size).toBeGreaterThan(15);
  });

  it('can be fixed in the address, for tests and measurements', () => {
    expect(matchSeed('?gfx=performance&seed=2026')).toBe(2026);
    expect(matchSeed('?seed=0')).toBe(0);
    expect(matchSeed('?seed=-7')).toBe(-7);
  });

  it('ignores a seed that is not a number', () => {
    for (const q of ['?seed=', '?seed=%20', '?seed=abc', '?seed=Infinity']) expect(new Set(Array.from({ length: 8 }, () => matchSeed(q))).size).toBeGreaterThan(1);
  });

  it('decides the balls: another seed bowls another over, the same seed the same one', () => {
    const a = balls(1), b = balls(2);
    expect(a.map(x => x.ball)).not.toEqual(b.map(x => x.ball));
    expect(balls(1)).toEqual(a);
  });

  it('gives each ball of a match its own fielding luck', () => {
    const luck = balls(5).map(x => x.luck);
    expect(luck.length).toBeGreaterThan(3);
    expect(new Set(luck).size).toBe(luck.length);
  });
});
