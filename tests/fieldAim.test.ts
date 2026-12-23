import { PerspectiveCamera, Vector3 } from 'three';
import { expect, it } from 'vitest';
import { CricketGame, STEP } from '../packages/cricket';
import { WICKET_Z } from '../packages/cricket/config';
import { ballArrival, batterFacing, bearing, below, throwInFlight, throwTarget, towards, type GroundPoint } from '../apps/web/src/render/fieldAim';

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

it('turns a man who watches the ball no further than he has to', () => {
  expect(towards(1, 1.3, .5)).toBe(1);
  expect(towards(0, 2, .5)).toBeCloseTo(1.5);
  expect(gap(towards(3, -3, .1), 3 + .183)).toBeLessThan(.01); // the short way round
});

it('keeps the other batter facing the play as he steps back into his ground, and turns him to run', () => {
  let strayed = 0, stepped = 0, ran = 0;
  for (let seed = 1; seed <= 12; seed++) {
    const game = new CricketGame({ seed, difficulty: 'practice', runup: 'none' });
    game.start();
    game.update(game.getSnapshot().contactTime);
    if (seed % 2) game.swing('cover', .82); // else he lets it go: nobody runs
    for (let i = 0; i < 1400; i++) {
      game.update(STEP);
      const s = game.getSnapshot(), non = s.runners![1], at = batterFacing(non, strayed);
      if (s.phase === 'ready') break;
      strayed = at.strayed;
      if (seed % 2 === 0) { expect(at.face).toBe(0); if (at.back && non.v < -.3) stepped++; } // toward the striker, all the way
      else if (Math.abs(non.v) > 4) { expect(at.back).toBe(false); expect(at.face).toBe(non.v > 0 ? 0 : Math.PI); ran++; }
    }
    strayed = 0;
  }
  expect(stepped).toBeGreaterThan(20);
  expect(ran).toBeGreaterThan(20);
});

it('tells what lies under the picture of a camera', () => {
  const camera = new PerspectiveCamera(47, 16 / 9, .1, 400); camera.position.set(1.8, 4.3, 19.8); camera.lookAt(0, 1, -3); camera.updateMatrixWorld();
  expect(below(new Vector3(0, 1.1, 9.5), camera)).toBe(false); // the batter
  expect(below(new Vector3(-.1, .7, 10.8), camera)).toBe(false); // a keeper up to the stumps
  expect(below(new Vector3(-.1, .7, 18), camera)).toBe(true); // standing back
  expect(below(new Vector3(-.1, .7, 21), camera)).toBe(true); // behind the camera
});
