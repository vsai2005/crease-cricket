import { canProgress, pausesPlay } from '../apps/web/src/gating';
import { classicImpact, LINE_MAX_DEG, STROKES } from '../packages/cricket/stroke';
import { describe, expect, it } from 'vitest';
import { BATTING_CONTACT_PROGRESS, BATTING_CLIPS, BOWLING_CLIP, battingClipTime, bowlingClipTime, sampleBattingPose, sampleBowlingPose } from '../packages/animation';
import {
  advanceBall, ballAt, BALL_RADIUS, CricketGame, createCricketGame, createDelivery, DELIVERY_TYPES,
  measureLaunch, RELEASE_TIME, seededRandom, SHOTS, STEP, WICKET_Z,
  type LaunchAngles, type Shot,
} from '../packages/cricket';

function advanceTo(game: CricketGame, time: number, step = 1 / 60): void {
  let remaining = time - game.getSnapshot().time;
  while (remaining > 1e-9) {
    const dt = Math.min(step, remaining);
    game.update(dt);
    remaining -= dt;
  }
}

function settle(game: CricketGame): void {
  // V2: a delivery lasts until the ball is dead (fielding and running included), then the fielders walk back.
  for (let i = 0; i < 8 && ['bowling', 'flight', 'result'].includes(game.getSnapshot().phase); i += 1) game.update(15);
}

function playMixedOver(game: CricketGame, step: number) {
  const inputs = [
    { shot: 'loft', power: 1, timing: 0 },
    { shot: 'cover', power: 0.76, timing: -0.12 },
    { shot: 'pull', power: 0.66, timing: -0.06 },
    null,
    { shot: 'defend', power: 0.8, timing: 0 },
    { shot: 'sweep', power: 0.93, timing: -0.01 },
  ] as const;
  for (const input of inputs) {
    game.start();
    if (input) {
      const { contactTime } = game.getSnapshot();
      advanceTo(game, contactTime + input.timing, step);
      expect(game.swing(input.shot, input.power)).toBe(true);
    }
    settle(game);
  }
  return game.getSnapshot();
}

describe('six-ball cricket over', () => {
  it('commits exactly six legal deliveries and preserves the target', () => {
    const game = new CricketGame({ seed: 41, difficulty: 'club', target: 17 });
    // Six legal balls; a wide or no-ball (seeded execution error) is an extra delivery that does not count.
    for (let attempt = 0; attempt < 18 && game.getSnapshot().phase !== 'complete'; attempt += 1) {
      const legalBefore = game.getSnapshot().balls;
      game.start();
      const started = game.getSnapshot();
      game.start();
      expect(game.getSnapshot()).toEqual(started);
      expect(started.phase).toBe('bowling');
      expect(started.balls).toBe(legalBefore);
      expect(started.target).toBe(17);
      settle(game);
      const last = game.getSnapshot().history.at(-1)!;
      expect(game.getSnapshot().balls).toBe(legalBefore + (last.legal === false ? 0 : 1));
    }
    const over = game.getSnapshot();
    expect(over.phase).toBe('complete');
    // V2: outcomes come from physics (no batting input here: every ball is left), so check consistency, not a script.
    expect(over.history.filter(result => result.legal !== false)).toHaveLength(6);
    for (const result of over.history) expect(['bowled', 'lbw', 'dot', 'runs', 'four', 'stumped', 'run-out']).toContain(result.outcome);
    expect(over.wickets).toBe(over.history.filter(result => result.wicket).length);
    expect(over.score).toBe(over.history.reduce((score, result) => score + result.runs, 0));
    game.start();
    game.pause();
    expect(game.swing()).toBe(false);
    settle(game);
    expect(game.getSnapshot()).toEqual(over);
  });

  it('reproduces scores and outcomes across frame schedules and reset', () => {
    // Target high enough that the innings runs all six balls (the inputs below must all be accepted).
    const options = { seed: 7685, difficulty: 'club', target: 200 } as const;
    const game = new CricketGame(options);
    const first = playMixedOver(game, 1 / 144);
    const slower = playMixedOver(new CricketGame(options), 1 / 24);
    expect(first.history).toEqual(slower.history);
    expect(first.score).toBe(first.history.reduce((score, result) => score + result.runs, 0));
    expect(first.wickets).toBe(first.history.filter(result => result.wicket).length);
    expect(first.balls).toBe(6);
    expect(first.lastResult).toEqual(first.history[5]);
    expect(first.history.map(result => result.quality)).toEqual(slower.history.map(result => result.quality));
    for (const axis of ['x', 'y', 'z'] as const) expect(first.ball[axis]).toBeCloseTo(slower.ball[axis], 9);
    expect(first.timingError).toBeCloseTo(slower.timingError!, 9);

    // Callers can keep or mutate a snapshot without changing the next one.
    const immutable = game.getSnapshot();
    first.history[0].runs = 99;
    first.ball.y = 99;
    expect(game.getSnapshot()).toEqual(immutable);
    game.reset();
    expect(game.getSnapshot()).toMatchObject({ phase: 'ready', balls: 0, score: 0, wickets: 0, history: [], lastResult: null });
    expect(playMixedOver(game, 1 / 24)).toEqual(slower);
  });

  it('replays a seeded over identically in two independent Jolt games', async () => {
    const options = { seed: 41 };
    const first = await createCricketGame(options);
    const second = await createCricketGame(options);
    try {
      expect(first.physicsBackend).toBe('jolt');
      expect(new CricketGame(options).physicsBackend).toBe('analytic');
      for (let index = 0; index < 18 && first.getSnapshot().phase !== 'complete'; index += 1) {
        first.start();
        second.start();
        expect(first.getSnapshot()).toEqual(second.getSnapshot());
        settle(first);
        settle(second);
        expect(first.getSnapshot()).toEqual(second.getSnapshot());
      }
      expect(first.getSnapshot().balls).toBe(6);
    } finally {
      first.dispose();
      second.dispose();
    }
  });
});

describe('delivery physics and timing', () => {
  it('keeps the ball at the release marker during run-up and bounces without going underground', () => {
    const game = new CricketGame({ seed: 63, difficulty: 'practice', legacyDeliveries: true });
    game.start();
    const initial = game.getSnapshot();
    game.update(RELEASE_TIME - 0.02);
    expect(game.getSnapshot().ball).toEqual(initial.ball);

    let nearPitch = false;
    let risenAfterPitch = false;
    while (game.getSnapshot().time < initial.contactTime) {
      game.update(1 / 120);
      const { ball } = game.getSnapshot();
      expect(ball.y).toBeGreaterThanOrEqual(BALL_RADIUS - 1e-8);
      if (ball.y < 0.08) nearPitch = true;
      if (nearPitch && ball.y > 0.25) risenAfterPitch = true;
    }
    expect(nearPitch).toBe(true);
    expect(risenAfterPitch).toBe(true);
    expect(game.getSnapshot().ball.z).toBeCloseTo(8.4, 0);

    const pro = new CricketGame({ seed: 63, difficulty: 'pro', legacyDeliveries: true });
    pro.start();
    expect(pro.getSnapshot().deliverySpeed).toBeGreaterThan(initial.deliverySpeed);
    expect(pro.getSnapshot().contactTime).toBeLessThan(initial.contactTime);
    expect(pro.getSnapshot().timingWindow).toBeLessThan(initial.timingWindow!);
  });

  it('rejects duplicate, invalid and stale strokes and ignores invalid time steps', () => {
    const game = new CricketGame({ seed: 41, legacyDeliveries: true });
    game.start();
    const start = game.getSnapshot();
    expect(game.swing()).toBe(false);
    for (const dt of [NaN, Infinity, -1, 0]) game.update(dt);
    expect(game.getSnapshot()).toEqual(start);

    advanceTo(game, start.contactTime);
    expect(game.swing('cover', NaN)).toBe(false);
    expect(game.swing('invalid' as Shot, 0.9)).toBe(false);
    expect(game.swing('loft', 1)).toBe(true);
    expect(game.swing('defend', 0.5)).toBe(false);
    expect(game.getSnapshot().balls).toBe(0);
    settle(game);
    // Perfect timing; the label follows the physical contact (sweet spot = perfect, elsewhere on the face = good).
    expect(game.getSnapshot().lastResult).toMatchObject({ shot: 'loft', wicket: false });
    expect(['perfect', 'good']).toContain(game.getSnapshot().lastResult!.quality);
    expect(game.getSnapshot().lastResult!.runs).toBeGreaterThanOrEqual(1);

    game.start();
    const delivery = game.getSnapshot();
    advanceTo(game, delivery.contactTime + delivery.lateTimingWindow! + 0.03);
    expect(['bowling', 'flight']).toContain(game.getSnapshot().phase);
    expect(game.swing()).toBe(false);
    settle(game);
    expect(game.getSnapshot().lastResult).toMatchObject({ quality: 'miss' });
    expect(game.getSnapshot().lastResult!.wicket || game.getSnapshot().lastResult!.runs >= 0).toBe(true);
  });

  it('freezes a partially advanced delivery with a buffered stroke and resumes without charging a ball', () => {
    const game = new CricketGame({ seed: 124, legacyDeliveries: true });
    const uninterrupted = new CricketGame({ seed: 124, legacyDeliveries: true });
    for (const session of [game, uninterrupted]) {
      session.start();
      advanceTo(session, session.getSnapshot().contactTime - 0.078);
      expect(session.swing('straight', 0.93)).toBe(true);
      session.update(0.019);
    }

    const beforePause = game.getSnapshot();
    expect(beforePause.swingProgress).toBeGreaterThan(0);
    game.pause();
    game.pause();
    game.update(50);
    game.start();
    expect(game.swing()).toBe(false);
    expect(game.getSnapshot()).toEqual({ ...beforePause, phase: 'paused' });
    game.resume();
    expect(game.getSnapshot()).toEqual(beforePause);
    settle(game);
    settle(uninterrupted);
    expect(game.getSnapshot()).toEqual(uninterrupted.getSnapshot());
  });

  it('distinguishes contact quality, shot placement, and boundary scoring', () => {
    const outcomes = new Map<Shot, {
      path: ReturnType<CricketGame['getSnapshot']>['ball'];
      result: NonNullable<ReturnType<CricketGame['getSnapshot']>['lastResult']>;
    }>();
    for (const shot of SHOTS) {
      const game = new CricketGame({ seed: 41, difficulty: 'practice', legacyDeliveries: true });
      game.start();
      advanceTo(game, game.getSnapshot().contactTime);
      expect(game.swing(shot, 1)).toBe(true);
      expect(game.getSnapshot().swingProgress).toBeCloseTo(BATTING_CONTACT_PROGRESS, 5);
      game.update(0.16);
      expect(game.getSnapshot().phase).toBe('flight');
      // Perfect timing. Straight-bat strokes meet the ball on the face; a cross-bat stroke (pull, sweep) at a ball of the
      // wrong height takes the top or bottom edge (stroke.ts).
      expect(shot === 'pull' || shot === 'sweep' ? ['perfect', 'good', 'edge'] : ['perfect', 'good']).toContain(game.getSnapshot().contactQuality);
      const path = game.getSnapshot().ball;
      settle(game);
      outcomes.set(shot, { path, result: game.getSnapshot().lastResult! });
    }
    // V2: the fielding side is real, so only the loft (over the rope) has a guaranteed result.
    expect(outcomes.get('loft')?.result).toMatchObject({ outcome: 'six', runs: 6 });
    expect(outcomes.get('defend')?.result.runs).toBeLessThan(4);
    expect(outcomes.get('cover')?.path.x).toBeGreaterThan(outcomes.get('straight')!.path.x);
    expect(outcomes.get('sweep')?.path.z).toBeGreaterThan(outcomes.get('pull')!.path.z);

    const mishit = new CricketGame({ seed: 41, legacyDeliveries: true });
    mishit.start();
    advanceTo(mishit, mishit.getSnapshot().contactTime - 0.128);
    expect(mishit.swing('cover', 0.73)).toBe(true);
    settle(mishit);
    expect(mishit.getSnapshot().lastResult).toMatchObject({ quality: 'edge' });
  });
});

describe('assisted animation', () => {
  it('has six contact poses, mirrored lateral offsets and continuous pose samples', () => {
    const contact = SHOTS.map(shot => sampleBattingPose(shot, BATTING_CONTACT_PROGRESS));
    expect(new Set(contact.map(pose => JSON.stringify(pose))).size).toBe(6);
    const right = sampleBattingPose('cover', BATTING_CONTACT_PROGRESS);
    const left = sampleBattingPose('cover', BATTING_CONTACT_PROGRESS, 'left');
    expect(left).toEqual({ ...right, batYaw: -right.batYaw, batRoll: -right.batRoll, torsoYaw: -right.torsoYaw });
    expect(sampleBattingPose('cover', 0)).toEqual(sampleBattingPose('cover', 1));
    for (const time of [RELEASE_TIME - 0.00001, RELEASE_TIME + 0.00001]) {
      expect(sampleBowlingPose(time, RELEASE_TIME).armAngle).toBeCloseTo(sampleBowlingPose(RELEASE_TIME, RELEASE_TIME).armAngle, 5);
    }
  });
});

/** Drop a ball from `height` and return the first rebound apex above the contact height. */
function reboundHeight(height: number, onPitch: boolean): number {
  // V2 chooses the surface from the position: the pitch strip or the outfield.
  const ball = ballAt({ x: onPitch ? 0 : 20, y: height, z: 0 }, { x: 0, y: 0, z: 0 });
  let apex = 0;
  for (let step = 0; step < 2000; step += 1) {
    advanceBall(ball, STEP, onPitch);
    if (ball.bounces === 0) continue;
    apex = Math.max(apex, ball.position.y - BALL_RADIUS);
    if (ball.velocity.y <= 0) break;
  }
  expect(ball.bounces).toBe(1);
  return apex;
}

/** Record the ball position every fixed step of an unplayed over, plus each delivery's cues. */
function recordOverPath(seed: number): number[][] {
  const game = new CricketGame({ seed, difficulty: 'club' });
  const path: number[][] = [];
  for (let index = 0; index < 6; index += 1) {
    game.start();
    const { contactTime, deliverySpeed } = game.getSnapshot();
    path.push([contactTime, deliverySpeed]);
    for (let step = 0; step < 2000 && game.getSnapshot().phase === 'bowling'; step += 1) {
      game.update(STEP);
      const { ball } = game.getSnapshot();
      path.push([ball.x, ball.y, ball.z]);
    }
    settle(game);
  }
  return path;
}

describe('ball physics realism', () => {
  it('rebounds with restitution 0.55 on the pitch and 0.35 on the outfield', () => {
    const pitch = reboundHeight(2, true);
    expect(Math.abs(pitch - 0.55 ** 2 * 2)).toBeLessThanOrEqual(0.55 ** 2 * 2 * 0.1); // flat pitch profile
    const outfield = reboundHeight(2, false);
    expect(Math.abs(outfield - 0.35 ** 2 * 2)).toBeLessThanOrEqual(0.35 ** 2 * 2 * 0.1);
    expect(outfield).toBeLessThan(pitch);
  });

  // Physics plan step 1: Cd 0.45, rho 1.2, m 0.156 kg, 72 mm ball -> k = 0.00705 /m, exp(-0.141) = 13 % over 20 m
  // (broadcast tracking: ~10-15 % from release to the batter). Was Cd 0.36 (10.6 %).
  it('loses 3 to 15 percent of a 35 m/s delivery speed to quadratic drag over 20 m', () => {
    const ball = ballAt({ x: 0, y: 10, z: 0 }, { x: 0, y: 0, z: 35 });
    let steps = 0;
    while (ball.position.z < 20 && steps < 600) {
      advanceBall(ball, STEP, true);
      steps += 1;
    }
    expect(ball.position.z).toBeGreaterThanOrEqual(20);
    expect(ball.bounces).toBe(0);
    const loss = 1 - ball.velocity.z / 35;
    expect(loss).toBeGreaterThanOrEqual(0.03);
    expect(loss).toBeLessThanOrEqual(0.15);
  });

  it('gives identical paths for two runs with the same seed', () => {
    const first = recordOverPath(2024);
    expect(first.length).toBeGreaterThan(6 * 100);
    expect(recordOverPath(2024)).toEqual(first);
  });

  it('gives different paths for different seeds and ties swing direction to delivery type', () => {
    expect(recordOverPath(2025)).not.toEqual(recordOverPath(2024));

    const seen = new Set<string>();
    const swings = new Set<number>();
    for (let seed = 1; seed <= 60; seed += 1) {
      const delivery = createDelivery(seededRandom(seed), 0, 'club');
      seen.add(delivery.type);
      swings.add(delivery.swing);
      if (delivery.type === 'inswing') expect(delivery.swing).toBeLessThan(0);
      if (delivery.type === 'outswing') expect(delivery.swing).toBeGreaterThan(0);
      if (delivery.type === 'seam') expect(Math.abs(delivery.pitchDeviation)).toBeGreaterThanOrEqual(0.3);
    }
    expect([...seen].sort()).toEqual([...DELIVERY_TYPES].sort());
    expect(swings.size).toBeGreaterThan(30);
  });

  it('simulates a six-ball over (with fielding and running) at under 40 ms of CPU per simulated second', () => {
    // V2 simulates the whole fielding side and both runners until the ball is dead. The budget is per simulated second:
    // this over used to end in six instant (wrong) return catches, 12 s of play; with throws no longer counted as catches
    // it is ~30 s of real fielding and running at the same cost per second (~20-35 ms/s measured).
    const game = new CricketGame({ seed: 99, difficulty: 'club', legacyDeliveries: true, target: 0 });
    let simulated = 0;
    const before = process.cpuUsage();
    for (let index = 0; index < 6; index += 1) {
      game.start();
      const t0 = game.getSnapshot().time;
      advanceTo(game, game.getSnapshot().contactTime);
      game.swing('straight', 0.8);
      const t1 = game.getSnapshot().time;
      for (let i = 0; i < 8 && ['bowling', 'flight', 'result'].includes(game.getSnapshot().phase); i += 1) { const a = game.getSnapshot().time; game.update(15); simulated += game.getSnapshot().time - a; }
      simulated += t1 - t0;
    }
    const used = process.cpuUsage(before);
    expect(game.getSnapshot().balls).toBe(6);
    expect(simulated).toBeGreaterThan(12);
    expect((used.user + used.system) / 1000 / simulated).toBeLessThan(40);
  });
});

function sampleShotLaunch(shot: Shot, seed: number, timingFraction: number, power = 0.5): LaunchAngles {
  const game = new CricketGame({ seed, difficulty: 'club', legacyDeliveries: true });
  game.start();
  const { contactTime, timingWindow, lateTimingWindow } = game.getSnapshot();
  const offset = timingFraction === 0
    ? 0
    : timingFraction < 0
      ? timingFraction * timingWindow!
      : timingFraction * lateTimingWindow!;
  advanceTo(game, contactTime + offset);
  expect(game.swing(shot, power)).toBe(true);
  advanceTo(game, Math.max(contactTime, contactTime + offset) + 1 / 120);
  const snapshot = game.getSnapshot();
  expect(snapshot.phase).toBe('flight');
  expect(snapshot.launchVelocity).not.toBeNull();
  return measureLaunch(snapshot.launchVelocity!);
}

/**
 * Keyboard strokes go through the bat-ball impulse model (stroke.ts): exit speed and direction come from the contact,
 * so these are physics contracts over 50 seeded deliveries (not a fixed launch profile): the perfectly timed stroke goes
 * where the shot sends it, and poorer timing generally hits it slower on average. Deterministic for a seed.
 */
function verifyShotOver50Deliveries(shot: Shot, baseSeed: number, assertTarget: (launch: LaunchAngles) => void): void {
  let perfectSpeed = 0, poorSpeed = 0;
  for (let i = 0; i < 50; i += 1) {
    const seed = baseSeed + i;
    const perfect = sampleShotLaunch(shot, seed, 0, 0.5);
    assertTarget(perfect);
    const poorFraction = (i % 2 === 0 ? -1 : 1) * (0.3 + (i % 5) * 0.075);
    const poor = sampleShotLaunch(shot, seed, poorFraction, 0.5);
    perfectSpeed += perfect.speed; poorSpeed += poor.speed;
    if (i === 0) expect(sampleShotLaunch(shot, seed, poorFraction, 0.5)).toEqual(poor);
  }
  // A fine sweep often redirects the ball at its incoming speed. Allow small differences in either timing group's mean.
  if (shot === 'sweep') expect(poorSpeed).toBeLessThanOrEqual(perfectSpeed * 1.01);
  else if (shot !== 'defend') expect(poorSpeed).toBeLessThan(perfectSpeed);
}

describe('six shot physics (impulse model)', () => {
  it('the ball line at contact turns the stroke: wider outside off goes squarer, bounded and mirrored', () => {
    const angle = (x: number, hand: 'left' | 'right') => {
      const sign = hand === 'left' ? -1 : 1;
      const imp = classicImpact('straight', 'perfect', 0.8, 0, hand, { position: { x, y: STROKES.straight.height, z: 8.4 }, velocity: { x: 0, y: 0, z: 25 }, spin: { x: 0, y: 0, z: 0 } }, 0);
      return measureLaunch(imp.velocity, sign).horizontalAngleDeg;
    };
    expect(angle(0.3, 'right') - angle(0, 'right')).toBeGreaterThan(5);
    expect(angle(-0.2, 'right') - angle(0, 'right')).toBeLessThan(-3);
    // The face turns at most LINE_MAX_DEG; the ball's own velocity along the turned face deflects it further (like a
    // reflection), so the ball turns by up to about twice that.
    expect(angle(2, 'right') - angle(0, 'right')).toBeLessThanOrEqual(2 * LINE_MAX_DEG);
    expect(angle(-0.3, 'left')).toBeCloseTo(angle(0.3, 'right'), 6); // off side is -x for a left-hander
  });

  it('a loft above its height band hits the upper blade with less speed and more lift', () => {
    const at = (y: number) => classicImpact('loft', 'perfect', 0.8, 0, 'right', { position: { x: 0, y, z: 8.4 }, velocity: { x: 0, y: -1, z: 25 }, spin: { x: 0, y: 0, z: 0 } }, 0);
    const topOfBand = STROKES.loft.heightBand[1];
    const slot = at(topOfBand), high = at(topOfBand + 0.3);
    expect(slot.region).toBe('sweet-spot');
    expect(high.region).toBe('upper-blade');
    expect(measureLaunch(high.velocity).speed).toBeLessThan(measureLaunch(slot.velocity).speed);
    expect(measureLaunch(high.velocity).elevationDeg).toBeGreaterThan(measureLaunch(slot.velocity).elevationDeg);
  });

  it('straight goes back past the bowler (within 25 degrees) along the ground', () => {
    verifyShotOver50Deliveries('straight', 1000, launch => {
      expect(Math.abs(launch.horizontalAngleDeg)).toBeLessThanOrEqual(25);
      expect(launch.elevationDeg).toBeLessThanOrEqual(15);
    });
  });

  it('cover goes to the off side (15-90 degrees)', () => {
    verifyShotOver50Deliveries('cover', 1100, launch => {
      expect(launch.horizontalAngleDeg).toBeGreaterThanOrEqual(15);
      expect(launch.horizontalAngleDeg).toBeLessThanOrEqual(90);
    });
  });

  it('pull goes to the leg side (80-170 degrees)', () => {
    verifyShotOver50Deliveries('pull', 1200, launch => {
      expect(launch.horizontalAngleDeg).toBeLessThanOrEqual(-80);
      expect(launch.horizontalAngleDeg).toBeGreaterThanOrEqual(-170);
    });
  });

  it('sweep goes fine behind the batter and stays low (<= 20 degrees)', () => {
    verifyShotOver50Deliveries('sweep', 1300, launch => {
      // A clean sweep can pass within a few degrees of the line behind the stumps, where the angle wraps at ±180°.
      const angle = launch.horizontalAngleDeg > 0 ? launch.horizontalAngleDeg - 360 : launch.horizontalAngleDeg;
      expect(angle).toBeLessThanOrEqual(-120);
      expect(angle).toBeGreaterThanOrEqual(-183);
      expect(launch.elevationDeg).toBeLessThanOrEqual(20);
    });
  });

  it('defend kills the ball (<= 8 m/s, downward)', () => {
    verifyShotOver50Deliveries('defend', 1400, launch => {
      expect(launch.speed).toBeLessThanOrEqual(8);
      expect(launch.elevationDeg).toBeLessThan(0);
    });
    expect(sampleShotLaunch('defend', 1400, 0, 1).speed).toBeLessThanOrEqual(8);
  });

  it('loft launches upward (>= 25 degrees) at hitting speed', () => {
    verifyShotOver50Deliveries('loft', 1500, launch => {
      expect(launch.elevationDeg).toBeGreaterThanOrEqual(25);
      expect(launch.speed).toBeGreaterThanOrEqual(20);
    });
  });
});

describe('gameplay performance', () => {
  it('simulates 30 full overs with seeded input inside the per-step budget', () => {
    const rand = seededRandom(202604);
    const difficulties = ['practice', 'club', 'pro'] as const;
    let totalBalls = 0;
    let totalRuns = 0;
    let steps = 0;
    let elapsedMs = 0;
    for (let over = 0; over < 30; over += 1) {
      const game = new CricketGame({ seed: 10_000 + over, difficulty: difficulties[over % difficulties.length], legacyDeliveries: true, target: 0 });
      for (let ball = 0; ball < 6; ball += 1) {
        game.start();
        if (rand() < 0.85) {
          const { contactTime, timingWindow, lateTimingWindow } = game.getSnapshot();
          const shot = SHOTS[Math.floor(rand() * SHOTS.length)];
          const power = 0.55 + rand() * 0.45;
          const timing = (rand() - 0.5) * (timingWindow! + lateTimingWindow!);
          const swingTime = Math.max(RELEASE_TIME + STEP, Math.min(contactTime + lateTimingWindow! * 0.5, contactTime + timing));
          advanceTo(game, swingTime, 1 / 60);
          expect(game.swing(shot, power)).toBe(true);
        }
        // Play out the delivery in 1/30 s frames (4 fixed steps each), timing only the engine.
        for (let i = 0; i < 3000 && ['bowling', 'flight', 'result'].includes(game.getSnapshot().phase); i += 1) {
          const t0 = performance.now(); game.update(1 / 30); elapsedMs += performance.now() - t0; steps += 4;
        }
      }
      const overSnapshot = game.getSnapshot();
      expect(overSnapshot.phase).toBe('complete');
      expect(overSnapshot.balls).toBe(6);
      totalBalls += overSnapshot.balls;
      totalRuns += overSnapshot.score;
    }
    expect(totalBalls).toBe(180);
    expect(totalRuns).toBeGreaterThan(0);
    // Average engine cost per fixed step (host): far below the 4 ms p95 step budget.
    expect(elapsedMs / steps).toBeLessThan(0.25);
  }, 60000);
});

describe('skinned clip timing', () => {
  it('lands every Bat_Contact marker on the engine impact progress', () => {
    for (const shot of Object.keys(BATTING_CLIPS) as (keyof typeof BATTING_CLIPS)[]) {
      expect(battingClipTime(shot, BATTING_CONTACT_PROGRESS)).toBeCloseTo(BATTING_CLIPS[shot].contact, 6);
      expect(battingClipTime(shot, 0)).toBe(0);
      expect(battingClipTime(shot, 1)).toBeCloseTo(BATTING_CLIPS[shot].duration, 6);
      expect(battingClipTime(shot, .3)).toBeLessThan(battingClipTime(shot, .6));
    }
  });
  it('lands the Ball_Release marker on the engine release time', () => {
    expect(bowlingClipTime(RELEASE_TIME, RELEASE_TIME)).toBeCloseTo(BOWLING_CLIP.release, 6);
    expect(bowlingClipTime(0, RELEASE_TIME)).toBe(0);
    expect(bowlingClipTime(99, RELEASE_TIME)).toBe(BOWLING_CLIP.duration);
  });
});

describe('camera-state gating', () => {
  const states = ['requesting', 'loading', 'calibrating', 'ready', 'tracking-lost', 'error', 'stopped'] as const;
  it('camera play progresses only in the ready state', () => {
    for (const state of states) expect(canProgress('camera', state), state).toBe(state === 'ready');
  });
  it('manual play never depends on the camera', () => {
    for (const state of states) expect(canProgress('manual', state), state).toBe(true);
  });
  it('every non-ready camera state pauses unresolved play', () => {
    for (const state of states) expect(pausesPlay(state), state).toBe(state !== 'ready');
  });
});
