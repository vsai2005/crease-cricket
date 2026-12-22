import { describe, expect, it } from 'vitest';
import { BALL_RADIUS, CricketGame, STEP, WICKET_Z, ballAt } from '../packages/cricket';
import { beyondRope } from '../packages/cricket/config';
import { DEEP_INSIDE_ROPE, FIELD_POSITIONS } from '../packages/cricket/fieldPositions';

function stepToRelease(game: CricketGame) {
  game.start();
  const start = game.getSnapshot();
  while (game.getSnapshot().stage === 'runup') game.update(STEP);
  return start;
}

function groundBallAtLongOn({ speed, distance, lateral = 0, running = 0 }: {
  speed: number; distance: number; lateral?: number; running?: number;
}) {
  const game = new CricketGame({ seed: 41, fieldPreset: 'death-overs' });
  stepToRelease(game);
  const w = game['world'];
  const f = w.fielders.find(f => f.position === 'long-on')!;
  w.stage = 'in-play';
  w.batTouched = true;
  w.contactT = game.getSnapshot().time - 0.3;
  w.nextPlanT = 0;
  for (const player of w.fielders) { player.state = 'ready'; player.stateTime = 0; }
  if (running > 0) {
    // A chase already under way, 2 m from the rope (the deep men start further in since 2026-12-23).
    f.x = f.homeX;
    f.z = f.homeZ + 2 - DEEP_INSIDE_ROPE;
    f.vz = -running;
    f.facing = Math.PI;
    f.state = 'chase';
    w.primary = f.id;
  }
  // Roll directly along the long-on bearing with an optional perpendicular miss.
  const r = Math.hypot(f.x, f.z - WICKET_Z), dx = f.x / r, dz = (f.z - WICKET_Z) / r;
  w.ball = ballAt(
    { x: f.x - distance * dx + lateral * dz, y: BALL_RADIUS, z: f.z - distance * dz - lateral * dx },
    { x: dx * speed, y: 0, z: dz * speed },
  );
  w.ball.grounded = true;
  w.ball.bounces = w.bouncesAtBat + 1;
  w.ball.spin.x = -w.ball.velocity.z / BALL_RADIUS;
  w.ball.spin.z = w.ball.velocity.x / BALL_RADIUS;
  Object.assign(w.prevBall, w.ball.position);
  return { game, fielder: () => game.getSnapshot().fielders!.find(f => f.position === 'long-on')! };
}

describe('fielder actions', () => {
  it.each(['pace-attack', 'spin-attack'] as const)('has the %s field waiting still, in from its spots, and split-steps at release', fieldPreset => {
    const game = new CricketGame({ seed: 18, fieldPreset, bowler: fieldPreset === 'spin-attack' ? 'offspin' : 'swing' });
    const waiting = game.getSnapshot();
    const start = stepToRelease(game);
    const released = game.getSnapshot();
    expect(released.events?.some(e => e.type === 'release')).toBe(true);
    for (const f of released.fielders!) {
      const before = start.fielders![f.id];
      if (f.role === 'bowler') {
        expect(f.state).toBe('follow-through');
        continue;
      }
      expect(f.state).toBe('split');
      if (FIELD_POSITIONS[f.position].ring === 'close') {
        expect(Math.hypot(f.x - before.x, f.z - before.z)).toBeLessThan(0.05);
      } else {
        expect(before.state).toBe('walk-in');
        // Deliberate change (2026-12-20): they used to walk these 3-6 m with every bowler. Now they already stand there.
        const first = waiting.fielders![f.id];
        expect(Math.hypot(f.x - first.x, f.z - first.z)).toBeLessThan(0.05);
        const walkedIn = Math.hypot(f.homeX, f.homeZ - WICKET_Z) - Math.hypot(f.x, f.z - WICKET_Z);
        // Deliberate change (2026-12-23): 3-6 m before, which took the ring in to 20 m and left no run to steal.
        expect(walkedIn).toBeGreaterThanOrEqual(2.5 - 1e-9);
        expect(walkedIn).toBeLessThanOrEqual(3.5 + 1e-9);
      }
    }
    game.update(0.2);
    expect(game.getSnapshot().fielders?.filter(f => f.state === 'split')).toHaveLength(10);
    game.update(0.075);
    expect(game.getSnapshot().fielders?.some(f => f.state === 'split')).toBe(false);
  });

  it('sets a long barrier before a firm, straight ground ball reaches long-on', () => {
    const { game, fielder } = groundBallAtLongOn({ speed: 22, distance: 8 });
    for (let i = 0; i < 70 && fielder().state !== 'long-barrier'; i++) game.update(STEP);
    expect(fielder()).toMatchObject({ state: 'long-barrier', hasBall: false });
    for (let i = 0; i < 60 && !fielder().hasBall; i++) game.update(STEP);
    expect(fielder()).toMatchObject({ state: 'long-barrier', hasBall: true, action: 'collected' });
    for (let i = 0; i < 160 && fielder().action !== 'threw'; i++) game.update(STEP);
    expect(fielder().action).toBe('threw');
  });

  it.each([{ speed: 10, lateral: 0 }, { speed: 22, lateral: 1.3 }])('stays off the knee for a ground ball at $speed m/s and $lateral m wide', ({ speed, lateral }) => {
    const { game, fielder } = groundBallAtLongOn({ speed, lateral, distance: 3 });
    for (let i = 0; i < 40; i++) {
      game.update(STEP);
      expect(fielder().state).not.toBe('long-barrier');
    }
  });

  it('slides through a running pickup near the rope and gets up to throw', () => {
    const { game, fielder } = groundBallAtLongOn({ speed: 16, distance: 1, running: 5.5 });
    for (let i = 0; i < 30 && fielder().state !== 'slide'; i++) game.update(STEP);
    const pickup = fielder();
    expect(pickup).toMatchObject({ state: 'slide', hasBall: true, action: 'collected' });
    game.update(0.18);
    const sliding = fielder();
    expect(sliding.state).toBe('slide');
    expect(Math.hypot(sliding.x - pickup.x, sliding.z - pickup.z)).toBeGreaterThan(0.3);
    expect(beyondRope(sliding.x, sliding.z)).toBe(false);
    for (let i = 0; i < 160 && fielder().action !== 'threw'; i++) game.update(STEP);
    expect(fielder().action).toBe('threw');
  });
});
