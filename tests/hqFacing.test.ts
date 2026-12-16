import { expect, it } from 'vitest';
import { CricketGame, STEP } from '../packages/cricket';
import { BODY_TURN_RATE, fieldHeading, turnBody, type Fielder } from '../packages/cricket/fielding';

const gap = (a: number, b: number) => Math.abs(Math.atan2(Math.sin(a-b), Math.cos(a-b)));

it('takes the short turn, caps reversals, and faces the ball on a reverse catch', () => {
  expect(gap(turnBody(3.13, -3.13, .01), -3.13)).toBeLessThan(1e-6);
  expect(turnBody(0, Math.PI, STEP)).toBeCloseTo(BODY_TURN_RATE * STEP);
  const f = { x: 0, z: 0, vx: 0, vz: -4, state: 'intercept' } as Fielder;
  const ball = { x: 0, y: 5, z: 3 };
  expect(fieldHeading(f, ball)).toBe(0);
  f.state = 'return';
  expect(fieldHeading(f, ball)).toBe(Math.PI);
});

it('tracks every established chase in seeded rallies within 30 degrees', () => {
  let samples = 0, worst = 0;
  for (let seed = 1; seed <= 12; seed++) {
    const game = new CricketGame({seed, difficulty:'practice'});
    game.start();
    game.update(game.getSnapshot().contactTime);
    expect(game.swing(seed%2 ? 'straight' : 'cover', .82)).toBe(true);
    const age = new Map<number, number>();
    for (let frame = 0; frame < 360; frame++) {
      game.update(1/60);
      const s = game.getSnapshot();
      if (s.phase === 'result' || s.phase === 'ready') break;
      for (const f of s.fielders ?? []) {
        if (f.state !== 'chase') { age.delete(f.id); continue; }
        const frames = (age.get(f.id) ?? 0) + 1;
        age.set(f.id, frames);
        if (frames <= 18) continue;
        const angle = Math.atan2(s.ball.x-f.x, s.ball.z-f.z);
        worst = Math.max(worst, gap(f.facing, angle));
        samples++;
      }
    }
  }
  expect(samples).toBeGreaterThan(0);
  expect(worst).toBeLessThanOrEqual(Math.PI/6);
}, 30000);
