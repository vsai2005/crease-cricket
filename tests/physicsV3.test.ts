import { expect, it, vi } from 'vitest';
import { bowlerFor, solveDelivery, type DeliveryPlan } from '../packages/cricket/bowling';
import { BALL_RADIUS, STEP, WICKET_Z } from '../packages/cricket/config';
import { BAT_BOX_LENGTH, initJolt, JoltWorld } from '../packages/cricket/jolt';
import { CricketGame } from '../packages/cricket';
import { batBodyPose, crossCheckContact, sweepBladeCcd, sweepContact, type BatCcdDisagreement } from '../packages/cricket/livebat';
import { advanceBall, ballAt, type Point } from '../packages/cricket/physics';
import { OUTFIELDS, PITCHES } from '../packages/cricket/surfaces';

const seam: DeliveryPlan = {
  bowler: bowlerFor('pro'), variation: 'seam-up', length: 'good',
  targetX: 0, targetDistance: 7, targetHeight: 0, speed: 130 / 3.6, seamAngle: 0, wear: 0,
  spin: { x: 0, y: 0, z: 0 }, seamKick: 0.6, release: { x: -0.2, y: 2.05, z: -9.9 },
  crease: 'normal', frontFootZ: -9,
};

function seamNumbers() {
  const seed = 12345;
  const delivery = solveDelivery(seam, PITCHES.green, OUTFIELDS.standard, seed);
  const ball = ballAt(delivery.release, delivery.velocity);
  Object.assign(ball, { pitch: PITCHES.green, seamKick: seam.seamKick, roughSeed: seed });
  for (let i = 0; i < 120; i++) {
    const pitch = advanceBall(ball, STEP);
    if (pitch) return { pitchZ: pitch.z, ...ball.velocity, spinX: ball.spin.x, creaseHeight: delivery.creaseHeight };
  }
  throw new Error('The fixture did not bounce');
}

it('keeps the 130 km/h good-length green-pitch outputs within 10% of Physics V2', () => {
  const v2 = { pitchZ: 3.061929, x: 0.963252, y: 3.765073, z: 31.205537, spinX: 149.245683, creaseHeight: 0.534977 };
  const v3 = seamNumbers();
  console.info('Good-length seam fixture', { v2, v3 });
  for (const key of Object.keys(v2) as (keyof typeof v2)[]) {
    expect(Math.abs(v3[key] / v2[key] - 1), key).toBeLessThanOrEqual(0.1);
  }
});

it('uses one cached WASM module, with independently owned, initially sleeping worlds', async () => {
  const loading = initJolt();
  expect(initJolt()).toBe(loading);
  const jolt = await loading;
  const world = new JoltWorld(jolt);
  const other = new JoltWorld(jolt);
  try {
    expect(world.activeWicketBodies).toBe(0);
    expect(world.getWicketPoses()).toEqual(other.getWicketPoses());
    world.removeBail('striker');
    world.step();
    // Law 29 (physics plan step 7): a bail still in the air over the stumps is not yet "completely removed".
    expect(world.isWicketDown('striker')).toBe(false);
    for (let i = 0; i < 120 && !world.isWicketDown('striker'); i++) world.step();
    expect(world.isWicketDown('striker')).toBe(true);
    const checkpoint = world.save();
    world.step();
    const after = world.getWicketPoses();
    world.restore(checkpoint);
    world.step();
    expect(world.getWicketPoses()).toEqual(after);
    world.recycle(checkpoint);
    world.dispose();
    expect(other.isWicketDown('striker')).toBe(false);
    other.step();
  } finally {
    world.dispose();
    other.dispose();
  }
});

async function impact(speed: number, end: 'striker' | 'bowler' = 'striker') {
  const world = new JoltWorld(await initJolt());
  try {
    const sign = end === 'striker' ? 1 : -1;
    const from = { x: 0, y: 0.38, z: (WICKET_Z - 0.055) * sign };
    const to = { ...from, z: from.z + speed * STEP * sign };
    const ball = ballAt(to, { x: 0, y: 0, z: speed * sign });
    const hit = world.castBall(from, to, true, false, false);
    expect(hit?.target.kind).toBe(end);
    expect(hit!.fraction).toBeGreaterThan(0);
    expect(hit!.fraction).toBeLessThan(1);
    expect(world.respond(ball, from, to, hit!)).toBe(true);
    const start = world.getWicketPoses();
    let downAt = 0;
    let maxBailTravel = 0;
    for (let i = 1; i <= 120; i++) {
      world.step();
      if (world.isWicketDown(end) && downAt === 0) downAt = i * STEP;
      for (const [k, { position: p }] of world.getWicketPoses()[end].bails.entries()) {
        const q = start[end].bails[k].position;
        maxBailTravel = Math.max(maxBailTravel, Math.hypot(p.x - q.x, p.y - q.y, p.z - q.z));
      }
    }
    world.restore(null);
    expect(world.activeWicketBodies).toBe(0);
    expect(world.getWicketPoses()).toEqual(start);
    return { downAt, maxBailTravel };
  } finally { world.dispose(); }
}

it('dislodges a bail at either end on a fast strike and retains both bails on a nudge', async () => {
  const fast = await impact(130 / 3.6);
  const nudge = await impact(5 / 3.6);
  const returnThrow = await impact(45, 'bowler');
  console.info('Wicket fixture', { fast, nudge, returnThrow });
  expect(fast.downAt).toBeGreaterThan(0);
  expect(fast.downAt).toBeLessThan(0.2);
  expect(nudge.downAt).toBe(0);
  expect(returnThrow.downAt).toBeGreaterThan(0);
});

it('checks a 45 m/s crossing against a moving blade and keeps the analytic hit on disagreement', async () => {
  const world = new JoltWorld(await initJolt());
  try {
    const a = { t: 0, grip: { x: 0, y: 1.2, z: 0 }, tip: { x: 0, y: 0.36, z: 0 }, trusted: true };
    const b = { t: STEP, grip: { ...a.grip, z: -0.08 }, tip: { ...a.tip, z: -0.08 }, trusted: true };
    const incoming = { x: 0, y: 0, z: 45 };
    const balls = [
      { t: 0, position: { x: 0, y: 0.54, z: -0.3 }, velocity: incoming },
      { t: STEP, position: { x: 0, y: 0.54, z: -0.3 + 45 * STEP }, velocity: incoming },
    ];
    const pose = batBodyPose(a, b, BAT_BOX_LENGTH);
    world.moveBat(pose.centre, pose.rotation);
    world.step();
    const ccd = sweepBladeCcd(a, b, balls, 1, (from, to) => world.castBat(from, to));
    expect(ccd?.t).toBeCloseTo((0.3 - 0.03 - BALL_RADIUS) / (45 + 0.08 / STEP), 5);
    expect(ccd?.normal.z).toBeCloseTo(-1, 3);
    expect(ccd?.surface.z).toBeCloseTo(-0.03 - ccd!.t * (0.08 / STEP), 4);
    const expected = sweepContact(a, b, balls);
    const disagreements: BatCcdDisagreement[] = [];
    expect(crossCheckContact(a, b, balls, { hand: 1, assist: 0.1 }, () => null,
      event => disagreements.push(event))).toEqual(expected);
    expect(disagreements).toEqual([{ analyticTime: expected?.t, joltTime: null }]);
  } finally { world.dispose(); }
});

it('uses a real CCD corner graze that falls between the analytic samples', async () => {
  const world = new JoltWorld(await initJolt());
  try {
    const a = { t: 0, grip: { x: 0, y: 1.2, z: 0 }, tip: { x: 0, y: 0.36, z: 0 }, trusted: true };
    const b = { ...a, t: STEP };
    const velocity = { x: 45 * Math.SQRT1_2, y: 0, z: 45 * Math.SQRT1_2 };
    const r = (BALL_RADIUS - 0.000004) * Math.SQRT1_2;
    const graze = 0.00373;
    const balls = [0, STEP].map(t => ({
      t, velocity,
      position: { x: 0.054 + r + velocity.x * (t - graze), y: 0.54, z: -0.03 - r + velocity.z * (t - graze) },
    }));
    expect(sweepContact(a, b, balls)).toBeNull();
    const disagreements: BatCcdDisagreement[] = [];
    const hit = crossCheckContact(a, b, balls, { hand: 1, assist: 0 }, (from, to) => world.castBat(from, to),
      event => disagreements.push(event));
    expect(hit?.t).toBeCloseTo(graze, 4);
    expect(disagreements).toEqual([{ analyticTime: null, joltTime: hit?.t }]);
  } finally { world.dispose(); }
});

it('solves ball contacts with a fielder, the rope and a board using Jolt material combining', async () => {
  const world = new JoltWorld(await initJolt());
  try {
    const strike = (from: Point, to: Point, kind: 'fielder' | 'rope' | 'boards') => {
      const v = { x: (to.x - from.x) / STEP, y: (to.y - from.y) / STEP, z: (to.z - from.z) / STEP };
      const ball = ballAt(to, v);
      const hit = world.castBall(from, to, false, kind === 'fielder', kind !== 'fielder');
      expect(hit?.target.kind).toBe(kind);
      expect(world.respond(ball, from, to, hit!)).toBe(true);
      expect(Math.hypot(ball.velocity.x, ball.velocity.y, ball.velocity.z)).toBeLessThan(Math.hypot(v.x, v.y, v.z));
      return ball;
    };
    world.setFielder({ id: 2, x: 0, z: 0, vx: 0, vz: 0 }, true);
    const fielder = strike({ x: 0, y: 0.88, z: -0.4 }, { x: 0, y: 0.88, z: -0.1 }, 'fielder');
    expect(fielder.velocity.z).toBeCloseTo(-36 * 0.24, 3);
    const sliding = strike({ x: 0, y: 1.1, z: -0.4 }, { x: 0, y: 0.85, z: -0.1 }, 'fielder');
    expect(sliding.velocity.y).toBeGreaterThan(-29);
    expect(Math.abs(sliding.spin.x)).toBeGreaterThan(5);
    expect(strike({ x: 63.65, y: 0.11, z: 0 }, { x: 64.05, y: 0.11, z: 0 }, 'rope').velocity.x).toBeLessThan(0);
    expect(strike({ x: 67, y: 0.55, z: -3.6 }, { x: 67.55, y: 0.55, z: -3.6 }, 'boards').velocity.x).toBeLessThan(0);
  } finally { world.dispose(); }
});

it('requires a displaced bail for scoring a ball impact, including a direct hit at the bowler end', async () => {
  const j = await initJolt();
  function setUp(speed: number, sign: 1 | -1) {
    const game = new CricketGame({ seed: 41 }, new JoltWorld(j));
    game.start();
    const w = game['world'];
    w.stage = sign === 1 ? 'delivery' : 'in-play';
    w.releasedT = 0;
    w.held = -1;
    w.fielderTouched = sign === -1;
    w.ball = ballAt({ x: 0, y: 0.38, z: (WICKET_Z - 0.055) * sign }, { x: 0, y: 0, z: speed * sign });
    w.runners[0].z = 9;
    w.runners[1].z = -8;
    w.runners[1].ground = -8;
    w.runners[1].state = 'running';
    w.runners[1].target = 'bowler';
    return game;
  }
  for (const [speed, sign, outcome] of [[130 / 3.6, 1, 'bowled'], [5 / 3.6, 1, undefined], [30, -1, 'run-out']] as const) {
    const game = setUp(speed, sign);
    try {
      game.update(STEP);
      const snap = game.getSnapshot();
      expect(snap.lastResult?.outcome).toBe(outcome);
      expect(snap.events?.some(e => e.type === 'wicket-broken')).toBe(!!outcome);
      expect(snap.wicketPoses?.striker.stumps).toHaveLength(3);
      if (outcome) {
        game.reset();
        expect(game.getSnapshot().wicketPoses?.striker.bails[0].position.y).toBeCloseTo(0.71135, 5);
      }
    } finally { game.dispose(); }
  }
});

it('queries the wicket when a steep 45 m/s ball starts above it', async () => {
  const game = new CricketGame({ seed: 41 }, new JoltWorld(await initJolt()));
  try {
    game.start();
    const w = game['world'];
    w.stage = 'in-play';
    w.releasedT = 0;
    w.held = -1;
    w.ball = ballAt({ x: 0, y: 1.02, z: WICKET_Z }, { x: 0, y: -45, z: 0 });
    game.update(STEP);
    expect(game.getSnapshot().ball.y).toBeGreaterThan(0.71);
  } finally { game.dispose(); }
});

it('reduces steep-impact restitution and fast sliding friction on the pitch', () => {
  const bounce = (vy: number, vz: number) => {
    const ball = ballAt({ x: 0, y: BALL_RADIUS + 0.002, z: 0 }, { x: 0, y: vy, z: vz });
    ball.pitch = PITCHES.green;
    const point = advanceBall(ball, STEP);
    expect(point).not.toBeNull();
    return ball;
  };
  const skid = bounce(-5, 32);
  const steep = bounce(-30, 11);
  expect(skid.velocity.y / 5).toBeGreaterThan(steep.velocity.y / 30 + 0.04);
  const slow = bounce(-5, 8);
  expect(skid.spin.x).toBeLessThan(slow.spin.x);
});

it('steps the sleeping and struck wicket world at 120 Hz', async () => {
  const world = new JoltWorld(await initJolt());
  try {
    const measure = (active: boolean) => {
      const cost: number[] = [];
      const from = { x: 0, y: 0.38, z: WICKET_Z - 0.12 };
      const to = { ...from, z: WICKET_Z + 0.18 };
      for (let frame = 0; frame < 750; frame++) {
        if (active && frame % 15 === 0) {
          world.restore(null);
          const ball = ballAt({ ...to }, { x: 0, y: 0, z: 130 / 3.6 });
          const hit = world.castBall(from, to, true, false, false)!;
          world.respond(ball, from, to, hit);
        }
        const start = performance.now();
        world.step();
        world.step();
        if (frame >= 150) cost.push(performance.now() - start);
      }
      const mean = cost.reduce((sum, value) => sum + value, 0) / cost.length;
      cost.sort((a, b) => a - b);
      return { mean, p95: cost[Math.floor(cost.length * 0.95)], p99: cost[Math.floor(cost.length * 0.99)], max: cost.at(-1) };
    };
    const idle = measure(false), active = measure(true);
    console.info('Jolt step (ms per 60 Hz frame)', { idle, active });
    expect(idle.mean).toBeLessThan(1);
    expect(active.mean).toBeLessThan(1);
  } finally { world.dispose(); }
});


it('falls back to the analytic backend when the Jolt WASM loader rejects', async () => {
  vi.resetModules();
  vi.doMock('jolt-physics/wasm-compat', () => ({ default: async () => { throw new Error('WASM unavailable'); } }));
  try {
    const { createCricketGame } = await import('../packages/cricket');
    const game = await createCricketGame({ seed: 8 });
    expect(game.physicsBackend).toBe('analytic');
    game.start();
    game.update(STEP);
    expect(game.getSnapshot().phase).toBe('bowling');
  } finally {
    vi.doUnmock('jolt-physics/wasm-compat');
    vi.resetModules();
  }
});
