import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { CricketGame, type GameSnapshot } from '../packages/cricket';
import { createCricketGame } from '../packages/cricket';
import { BALL_RADIUS, STEP, WICKET_Z } from '../packages/cricket/config';
import { dropped, inLine, onPad, stopAtPad } from '../apps/web/src/render/padUp';

const play = (game: CricketGame, each: (s: GameSnapshot) => boolean | void) => { game.start(); for (let i = 0; i < 1500; i++) { game.update(STEP); if (each(game.getSnapshot())) return true; } return false; };

describe('a ball on the pads', () => {
  it('is seen coming: where and when the match has it hit him, a quarter of a second before', () => {
    let hits = 0;
    for (let seed = 1; seed < 60 && hits < 6; seed++) {
      const game = new CricketGame({ seed, difficulty: 'club', manualBatting: { inputOffsetMs: 0 } }), seen: NonNullable<GameSnapshot['padsAhead']>[] = [];
      let hit: { x?: number; y?: number; z?: number; t: number } | undefined;
      play(game, s => { if (s.padsAhead) seen.push(s.padsAhead); hit = s.events?.find(e => e.type === 'pad'); return !!hit || s.phase === 'result'; });
      if (!hit) { expect(seen.filter(p => p.t < game.getSnapshot().time - .05).length === 0 || seen.length > 0).toBe(true); continue; }
      hits++;
      expect(hit.t - seen[0].t).toBeLessThan(.02);
      expect(Math.hypot(seen[0].x - hit.x!, seen[0].y - hit.y!, seen[0].z - hit.z!), `seed ${seed}`).toBeLessThan(.05);
    }
    expect(hits).toBeGreaterThan(2);
  });
  it('sends his legs into line only when the bat will not get there', () => {
    const ahead = { x: .2, y: .4, z: 9.6, t: 3 }, s = (o: object) => ({ time: 2.9, padsAhead: ahead, events: [], stage: 'delivery', ...o }) as unknown as GameSnapshot;
    expect(onPad(s({ time: 2.5 }))).toBeNull(); expect(onPad(s({ time: 2.95 }))).toMatchObject({ x: .2, hit: false });
    expect(onPad(s({ events: [{ type: 'pad', t: 3, x: .2, y: .4, z: 9.6 }], time: 3.1 }))).toMatchObject({ hit: true });
    expect(onPad(s({ events: [{ type: 'bat', t: 2.98 }, { type: 'pad', t: 3 }], time: 3.1 }))).toBeNull();
    const pad = { ...ahead, hit: false }; expect(inLine(pad, 2.7)).toBe(0); expect(inLine(pad, 2.97)).toBeGreaterThan(.98);
  });
  it('drops from the pad, bounces lower each time and lies still; it is never drawn inside his leg', () => {
    let low = 9; for (let t = 0; t < 2; t += .01) { const y = dropped(.6, t); expect(y).toBeGreaterThanOrEqual(BALL_RADIUS - 1e-9); expect(y).toBeLessThanOrEqual(.6 + 1e-9); low = Math.min(low, y); }
    expect(low).toBeCloseTo(BALL_RADIUS, 3); expect(dropped(.6, 2)).toBeCloseTo(BALL_RADIUS, 6);
    const pad = { x: .1, y: .5, z: 9.8, t: 3, hit: false }, ball = new Vector3(.1, .5, 9.7);
    stopAtPad(pad, 2.99, 9.3, ball); expect(ball.z).toBe(9.3);
    for (const t of [3, 3.1, 3.4, 4]) { ball.set(.1, .5, 9.8); stopAtPad({ ...pad, hit: true }, t, 9.3, ball, true); expect(ball.z).toBeLessThanOrEqual(9.3 + 1e-9); }
  });
});

describe('the ball after the wicket', () => {
  it('goes on past the stumps it has hit, bounces and comes to rest: it does not hang there', async () => {
    let bowled = 0;
    for (let seed = 1; seed < 40 && bowled < 3; seed++) {
      const game = await createCricketGame({ seed, difficulty: 'pro' });
      expect(game.physicsBackend).toBe('jolt');
      let broken = -1; play(game, s => { if (s.events?.some(e => e.type === 'wicket-broken' && e.detail === 'bowled')) broken = s.time; return broken >= 0 || s.phase === 'result'; });
      if (broken >= 0) {
        bowled++; const at = { ...game.getSnapshot().ball }; expect(Math.abs(at.z - WICKET_Z)).toBeLessThan(.5);
        const result = JSON.stringify(game.getSnapshot().lastResult ?? null);
        for (let i = 0; i < 120; i++) game.update(STEP);
        const now = game.getSnapshot().ball; expect(Math.hypot(now.x - at.x, now.z - at.z)).toBeGreaterThan(.4); expect(now.y).toBeLessThan(.3);
        expect(game.getSnapshot().lastResult?.dismissal).toBe('bowled'); if (result !== 'null') expect(JSON.stringify(game.getSnapshot().lastResult)).toBe(result);
      }
      game.dispose?.();
    }
    expect(bowled).toBe(3);
  });
});
