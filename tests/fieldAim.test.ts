import { expect, it } from 'vitest';
import { CricketGame } from '../packages/cricket';
import { WICKET_Z } from '../packages/cricket/config';
import { ballArrival, bearing, throwInFlight, throwTarget, type GroundPoint } from '../apps/web/src/render/fieldAim';

const gap = (a: number, b: number) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));

it('names the end each fielder really throws to', () => {
  let throws = 0, right = 0;
  for (let seed = 1; seed <= 40; seed++) {
    const game = new CricketGame({ seed, difficulty: 'practice' });
    game.start();
    game.update(game.getSnapshot().contactTime);
    game.swing((['straight', 'cover', 'pull', 'loft'] as const)[seed % 4], .82);
    const aims = new Map<number, GroundPoint>();
    let seen = 0;
    for (let frame = 0; frame < 700; frame++) {
      game.update(1 / 60);
      const s = game.getSnapshot();
      if (s.phase === 'ready') break;
      const events = s.events ?? [];
      for (; seen < events.length; seen++) {
        const e = events[seen];
        if (e.type !== 'throw' || e.fielder === undefined || !aims.has(e.fielder)) continue;
        throws++;
        if ((aims.get(e.fielder)!.z > 0) === (e.end === 'striker')) right++;
        expect(throwInFlight(s)?.fielder).toBe(e.fielder);
        // The ball leaves towards the wicket he was drawn looking at.
        if (e.detail !== 'relay') {
          const from = { x: e.x!, z: e.z! }, start = s.ball;
          game.update(1 / 60);
          expect(gap(bearing(start, game.getSnapshot().ball), bearing(from, { x: 0, z: e.end === 'striker' ? WICKET_Z : -WICKET_Z }))).toBeLessThan(.6);
        }
      }
      // As the renderer does: the end is fixed when the arm starts to come over.
      for (const f of s.fielders ?? []) if (f.hasBall && (f.state === 'prepare-throw' || (f.state === 'throw' && f.stateTime < .02))) aims.set(f.id, throwTarget(f, s));
    }
  }
  expect(throws).toBeGreaterThan(8);
  expect(right / throws).toBeGreaterThanOrEqual(.85);
}, 60000);

it('predicts where a ball reaches a fielder, and ignores one going elsewhere', () => {
  const man = { x: 0, z: 10 };
  const arrival = ballArrival(man, { x: 0, y: 1.2, z: 0 }, { x: 0, y: 4, z: 20 })!;
  expect(arrival.t).toBeCloseTo(.48);
  expect(arrival.point.z).toBeCloseTo(9.6);
  expect(arrival.point.y).toBeCloseTo(1.2 + 4 * .48 - 4.9 * .48 ** 2);
  expect(ballArrival(man, { x: 0, y: 1, z: 0 }, { x: 0, y: 0, z: -20 })).toBeNull();
  expect(ballArrival(man, { x: 8, y: 1, z: 0 }, { x: 0, y: 0, z: 20 })).toBeNull();
});
