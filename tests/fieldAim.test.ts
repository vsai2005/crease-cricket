import { PerspectiveCamera, Vector3 } from 'three';
import { expect, it } from 'vitest';
import { CricketGame, STEP } from '../packages/cricket';
import { WICKET_Z } from '../packages/cricket/config';
import { ballArrival, batterFacing, bearing, below, comesDown, runsFacing, throwInFlight, throwTarget, towards, TWIST, under, type GroundPoint } from '../apps/web/src/render/fieldAim';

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

it('knows where a ball in the air comes down, and whose it is', () => {
  // Hit up at 14 m/s and away at 12: down at 1.7 m after about 2.8 s, some 30 m on.
  const down = comesDown({ x: 0, y: 2.2, z: 0 }, { x: 12, y: 14, z: 0 })!;
  expect(down.t).toBeGreaterThan(2.7); expect(down.t).toBeLessThan(3); expect(down.x).toBeGreaterThan(26); expect(down.x).toBeLessThan(35); expect(down.y).toBe(1.7);
  expect(comesDown({ x: 0, y: .3, z: 0 }, { x: 20, y: 2, z: 0 })).toBeNull(); // along the ground
  expect(comesDown({ x: 0, y: 1.4, z: 0 }, { x: 2, y: -12, z: 0 })!.t).toBeLessThan(.02); // into his hands now
  const man = { x: down.x - 8, z: 0, targetX: down.x, targetZ: .5, state: 'intercept' as const };
  expect(under(man, down)).toBe(true); expect(under({ ...man, state: 'ready' }, down)).toBe(false); expect(under({ ...man, targetX: down.x + 12 }, down)).toBe(false);
});

it('runs forwards for a ball in the air, turned towards it no further than his shoulders go', () => {
  const run = { vx: 0, vz: 6 };
  expect(runsFacing(run, .3)).toBeCloseTo(.3, 9); expect(runsFacing(run, 2.6)).toBeCloseTo(TWIST, 9); expect(runsFacing(run, -2.6)).toBeCloseTo(-TWIST, 9);
});

it('leaves the slips where they are while a ball nobody touched goes through to the keeper', () => {
  let left = 0;
  for (let seed = 1; seed <= 30; seed++) {
    const game = new CricketGame({ seed, difficulty: 'pro' }); game.start();
    const slips = () => game.getSnapshot().fielders!.filter(f => /slip|gully/i.test(f.position)); let from: { id: number; x: number; z: number }[] | null = null, taken = false, touched = false;
    for (let i = 0; i < 900 && !taken; i++) { game.update(STEP); const s = game.getSnapshot(); if (s.events?.some(e => e.type === 'bounce') && !from) from = slips().map(f => ({ id: f.id, x: f.x, z: f.z })); touched ||= !!s.events?.some(e => e.type === 'bat' || e.type === 'pad' || e.type === 'wicket-broken'); taken = !!s.events?.some(e => e.type === 'collect'); if (s.phase === 'result') break; }
    if (!taken || touched || !from?.length) continue;
    const keeper = game.getSnapshot().fielders!.find(f => f.role === 'keeper')!; if (!keeper.hasBall) continue;
    left++; for (const f of slips()) { const w = from.find(q => q.id === f.id)!; expect(Math.hypot(f.x - w.x, f.z - w.z), `${f.position} seed ${seed}`).toBeLessThan(.8); }
  }
  expect(left).toBeGreaterThan(3);
});
