import { assert, describe, expect, it } from 'vitest';
import { CricketGame } from '../packages/cricket';
import { BOWLERS, chooseDelivery, releasePoint, solveDelivery, type BowlerProfile, type DeliveryPlan } from '../packages/cricket/bowling';
import { BALL_PHYSICS, BALL_RADIUS, STEP, WICKET_Z } from '../packages/cricket/config';
import { AERO_FACTOR, advanceBall, ballAt, resetBall, sanitizeBall, swingCoefficient, type Ball, type Point } from '../packages/cricket/physics';
import { OUTFIELDS, PITCHES, onPitchStrip, type SurfaceProfile } from '../packages/cricket/surfaces';

const zero: Point = { x: 0, y: 0, z: 0 };
const seamAngle = 20 * Math.PI / 180;

function magnitude({ x, y, z }: Point): number {
  return Math.hypot(x, y, z);
}

function stepFor(seconds: number, step: (dt: number) => void): void {
  const steps = Math.floor(seconds / STEP);
  for (let i = 0; i < steps; i++) step(STEP);
  const remainder = seconds - steps * STEP;
  if (remainder > 0) step(remainder);
}

function firstBounce(ball: Ball): Point {
  for (let i = 0; i < 3 / STEP; i++) {
    const point = advanceBall(ball, STEP);
    if (point) return point;
  }
  throw new Error('Expected a bounce within 3 s');
}

function lateralSwing(speed: number, angle: number, wear: number): number {
  const ball = ballAt({ x: 0, y: 10, z: 0 }, { x: 0, y: 0, z: speed });
  ball.seamAngle = angle;
  ball.wear = wear;
  ball.spin.x = -60; // a seam bowler's backspin (~9.5 rev/s); under 5 rev/s the seam wobbles and swings less
  stepFor(0.6, dt => advanceBall(ball, dt));
  expect(ball.bounces).toBe(0);
  return ball.position.x;
}

function landingBall(pitch: SurfaceProfile): Ball {
  const ball = ballAt({ x: 0, y: 0.8, z: -1 }, { x: 0, y: -3, z: Math.sqrt(22 ** 2 - 3 ** 2) });
  ball.pitch = pitch;
  return ball;
}

function reboundApex(pitch: SurfaceProfile): number {
  const ball = ballAt({ x: 0, y: 2, z: 0 }, zero);
  ball.pitch = pitch;
  firstBounce(ball);
  let apex = ball.position.y;
  for (let i = 0; i < 1 / STEP && ball.velocity.y > 0; i++) {
    advanceBall(ball, STEP);
    apex = Math.max(apex, ball.position.y);
  }
  expect(ball.velocity.y).toBeLessThanOrEqual(0);
  expect(ball.bounces).toBe(1);
  return apex - BALL_RADIUS;
}

function rollOn(outfield: SurfaceProfile): { ball: Ball; seconds: number; maxSpeedGain: number } {
  const ball = ballAt({ x: 20, y: BALL_RADIUS, z: 0 }, { x: 0, y: 0, z: 10 });
  ball.outfield = outfield;
  ball.grounded = true;
  let steps = 0;
  let previousSpeed = 10;
  let maxSpeedGain = 0;
  for (; steps < 60 / STEP && !ball.stopped; steps++) {
    advanceBall(ball, STEP);
    const speed = magnitude(ball.velocity);
    maxSpeedGain = Math.max(maxSpeedGain, speed - previousSpeed);
    previousSpeed = speed;
  }
  return { ball, seconds: steps * STEP, maxSpeedGain };
}

function mulberry32(seed: number): () => number {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let mixed = Math.imul(seed ^ (seed >>> 15), seed | 1);
    mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), mixed | 61);
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 2 ** 32;
  };
}

function choosePlan(bowler: BowlerProfile, random: () => number): DeliveryPlan {
  return chooseDelivery({
    bowler, hand: 'right', difficulty: 'club', history: [], score: 0,
    wickets: 0, ballsRemaining: 6, target: null, wear: 0, pitchKind: 'flat',
  }, random);
}

function pacePlan(length: DeliveryPlan['length'], targetDistance: number, targetHeight = 0): DeliveryPlan {
  const bowler = BOWLERS.express;
  const release = releasePoint(bowler);
  return {
    bowler, variation: 'seam-up', length, targetX: 0, targetDistance, targetHeight,
    speed: 39, seamAngle: 0, wear: 0, spin: { x: -65, y: 0, z: 0 }, seamKick: 0,
    release, crease: 'normal', frontFootZ: release.z - 0.5,
  };
}

describe('Ball flight and surfaces', () => {
  it('1. falls slightly less than free fall under gravity and drag', () => {
    // From rest, free fall is ½gt². Quadratic drag subtracts approximately (rho A Cd / 2m)g²t⁴/12.
    const ball = ballAt({ x: 0, y: 10, z: 0 }, zero);
    const t = 0.5;
    const g = BALL_PHYSICS.gravity;
    const freeFall = 0.5 * g * t ** 2;
    const expected = freeFall - AERO_FACTOR * BALL_PHYSICS.dragCoefficient * g ** 2 * t ** 4 / 12;
    stepFor(t, dt => advanceBall(ball, dt));
    const fall = 10 - ball.position.y;
    expect(Math.abs(fall - expected)).toBeLessThanOrEqual(0.02 * expected);
    expect(fall).toBeLessThan(freeFall);
    expect(fall).toBeGreaterThan(0.95 * freeFall);
  });

  it('2. slows monotonically and loses 6–14% of speed over 20 m', () => {
    // At Cd ≈ 0.36, quadratic drag removes about 10% of speed over 20 m and dominates gravity's speed gain here.
    const ball = ballAt({ x: 0, y: 10, z: 0 }, { x: 0, y: 0, z: 35 });
    let speed = 35;
    let maxSpeedGain = 0;
    for (let i = 0; i < 2 / STEP && ball.position.z < 20; i++) {
      const previousZ = ball.position.z;
      advanceBall(ball, STEP);
      const nextSpeed = magnitude(ball.velocity);
      maxSpeedGain = Math.max(maxSpeedGain, nextSpeed - speed);
      const fraction = Math.min(1, (20 - previousZ) / (ball.position.z - previousZ));
      speed += fraction * (nextSpeed - speed);
    }
    expect(ball.bounces).toBe(0);
    expect(ball.position.z).toBeGreaterThanOrEqual(20);
    expect(maxSpeedGain).toBe(0);
    const loss = 1 - speed / 35;
    expect(loss).toBeGreaterThanOrEqual(0.06);
    expect(loss).toBeLessThanOrEqual(0.14);
  });

  it('3. swings toward the seam with mirrored displacement at 30 m/s', () => {
    // The new-ball side force follows sin(2 × seam angle), so flipping the seam mirrors x drift.
    const positive = lateralSwing(30, seamAngle, 0);
    const negative = lateralSwing(30, -seamAngle, 0);
    expect(positive).toBeGreaterThanOrEqual(0.1);
    expect(positive).toBeLessThanOrEqual(1.2);
    expect(negative).toBeLessThanOrEqual(-0.1);
    expect(negative).toBeGreaterThanOrEqual(-1.2);
    expect(Math.abs(positive + negative)).toBeLessThanOrEqual(0.05 * positive);
  });

  it('4. reverses swing at 40 m/s with a worn ball', () => {
    // Physics plan step 2: an old ball flips at Re 1.3-1.5e5 (27-31 m/s), a new one at 1.8-2.15e5 (37.5-45 m/s).
    expect(lateralSwing(30, seamAngle, 0)).toBeGreaterThan(0);
    expect(lateralSwing(40, seamAngle, 1)).toBeLessThan(0);
    expect(swingCoefficient(seamAngle, 26, 1)).toBeGreaterThan(0);
    expect(swingCoefficient(seamAngle, 40, 1)).toBeLessThan(0);
    expect(swingCoefficient(seamAngle, 40, 0)).toBeGreaterThan(0); // a new ball still swings conventionally at 40 m/s
  });

  it('5. turns against the spin-driven contact slip on a dry pitch', () => {
    // At the bottom of the ball, positive z spin creates +x slip, so dry-pitch friction supplies a -x impulse.
    const lateralVelocity = (spinZ: number) => {
      const ball = landingBall(PITCHES.dry);
      ball.spin.z = spinZ;
      const point = firstBounce(ball);
      expect(onPitchStrip(point.x, point.z)).toBe(true);
      return ball.velocity.x;
    };
    expect(lateralVelocity(150)).toBeLessThan(0);
    expect(lateralVelocity(-150)).toBeGreaterThan(0);
    expect(Math.abs(lateralVelocity(0))).toBeLessThan(0.05);
  });

  it('6. kicks laterally in either seam direction on a green pitch', () => {
    // The first-bounce seam response is perpendicular to the forward path and follows the signed seam kick.
    const lateralChange = (seamKick: number) => {
      const ball = landingBall(PITCHES.green);
      ball.seamKick = seamKick;
      const incomingX = ball.velocity.x;
      const point = firstBounce(ball);
      expect(onPitchStrip(point.x, point.z)).toBe(true);
      return ball.velocity.x - incomingX;
    };
    expect(lateralChange(1)).toBeGreaterThan(0);
    expect(lateralChange(-1)).toBeLessThan(0);
    expect(Math.abs(lateralChange(0))).toBeLessThanOrEqual(1e-9);
  });

  it('7. rebounds to roughly e² times the drop height and rises higher on hard pitches', () => {
    // Restitution sets rebound speed to e times impact speed. Height scales with speed squared, and hard has higher e.
    const expected = 0.55 ** 2 * 2;
    expect(Math.abs(reboundApex(PITCHES.flat) - expected)).toBeLessThanOrEqual(0.12 * expected);
    expect(reboundApex(PITCHES.hard)).toBeGreaterThan(reboundApex(PITCHES.slow));
  });

  it('8. rolls to a stop within 60 s and stops sooner on the slow outfield', () => {
    // Rolling resistance and drag dissipate speed. The slow outfield has a larger rolling-resistance coefficient.
    const standard = rollOn(OUTFIELDS.standard);
    const slow = rollOn(OUTFIELDS.slow);
    const fast = rollOn(OUTFIELDS.fast);
    for (const roll of [standard, slow, fast]) {
      expect(roll.maxSpeedGain).toBe(0);
      expect(roll.ball.stopped).toBe(true);
      expect(roll.seconds).toBeLessThanOrEqual(60);
    }
    expect(slow.seconds).toBeLessThan(fast.seconds);
  });

  it('9. rolls 15–80 m before stopping on the standard outfield', () => {
    // The standard surface's resistance is 0.11g, giving about 46 m from 10 m/s before accounting for air drag.
    const { ball } = rollOn(OUTFIELDS.standard);
    const distance = Math.hypot(ball.position.x - 20, ball.position.z);
    expect(ball.stopped).toBe(true);
    expect(distance).toBeGreaterThanOrEqual(15);
    expect(distance).toBeLessThanOrEqual(80);
  });

  it('16. rotates the ball while keeping its orientation quaternion normalized', () => {
    // A spinning ball changes orientation, and a rotation quaternion has unit norm.
    const ball = ballAt({ x: 0, y: 10, z: 0 }, zero);
    ball.spin.z = 100;
    stepFor(0.1, dt => advanceBall(ball, dt));
    const { x, y, z, w } = ball.orientation;
    expect(Math.abs(Math.hypot(x, y, z, w) - 1)).toBeLessThanOrEqual(1e-6);
    expect(Math.abs(w)).toBeLessThan(0.999);
  });

  it('17. stops a ball with a NaN velocity and leaves state unchanged for nonpositive steps', () => {
    // Sanitization restores a finite, stationary state. With no positive elapsed time there is no motion or rotation.
    const fallback = { x: 2, y: 1, z: 3 };
    const invalid = ballAt(fallback, { x: NaN, y: 1, z: 2 });
    expect(sanitizeBall(invalid, fallback)).toBe(false);
    expect(invalid.stopped).toBe(true);
    expect(Object.values(invalid.position).every(Number.isFinite)).toBe(true);
    expect(magnitude(invalid.velocity)).toBe(0);
    expect(magnitude(invalid.spin)).toBe(0);

    const moving = ballAt(fallback, { x: 1, y: 2, z: 3 });
    moving.spin.z = 100;
    const before = structuredClone(moving);
    for (const seconds of [0, -STEP]) {
      advanceBall(moving, seconds);
      expect(moving).toEqual(before);
    }
  });
});

describe('Delivery solver', () => {
  it('10. preserves express and practice release-speed bands', () => {
    // PACE_BANDS sets express to 37–41 m/s and practice to 17–22 m/s. The lower bounds allow slower variations.
    const random = mulberry32(2024);
    for (const [bowler, min, max] of [[BOWLERS.express, 37 * 0.7, 41], [BOWLERS.practice, 12, 22]] as const) {
      for (let i = 0; i < 20; i++) {
        const solved = solveDelivery(choosePlan(bowler, random), PITCHES.flat, OUTFIELDS.standard);
        const speed = magnitude(solved.velocity);
        expect(speed).toBeGreaterThanOrEqual(min);
        expect(speed).toBeLessThanOrEqual(max);
      }
    }
  });

  it('11. pitches a yorker within 0.6 m of its target and beyond z = 8 m', () => {
    // LENGTHS places a pace yorker near the striker's stumps, here 1 m in front of them.
    const plan = pacePlan('yorker', 1);
    const { pitch } = solveDelivery(plan, PITCHES.flat, OUTFIELDS.standard);
    assert(pitch, 'The yorker must have a first bounce');
    expect(Math.hypot(pitch.x - plan.targetX, pitch.z - (WICKET_Z - plan.targetDistance))).toBeLessThanOrEqual(0.6);
    expect(pitch.z).toBeGreaterThan(8);
  });

  it('12. pitches a bouncer short and sends it higher through the crease than a full ball', () => {
    // A pace bouncer pitches well in front of the batter and has room to rise by the popping crease.
    const bouncer = solveDelivery(pacePlan('bouncer', 11.25), PITCHES.flat, OUTFIELDS.standard);
    const full = solveDelivery(pacePlan('full', 3.2), PITCHES.flat, OUTFIELDS.standard);
    assert(bouncer.pitch, 'The bouncer must have a first bounce');
    expect(bouncer.pitch.z).toBeLessThan(0);
    expect(bouncer.creaseHeight).toBeGreaterThan(full.creaseHeight);
  });

  it('13. reaches the popping crease on the full near the target height', () => {
    // A full toss stays airborne to the crease, where the plan specifies height instead of a pitching point.
    const plan = pacePlan('full-toss', 0, 0.7);
    const solved = solveDelivery(plan, PITCHES.flat, OUTFIELDS.standard);
    expect(solved.bouncedBeforeCrease).toBe(false);
    expect(Math.abs(solved.creaseHeight - plan.targetHeight)).toBeLessThanOrEqual(0.15);
  });

  it('14. lands 30 seeded deliveries within 0.15 m of their target on both axes', () => {
    // The solver adjusts launch yaw and elevation so the first bounce reaches the intended line and length.
    const random = mulberry32(815);
    for (const bowler of [BOWLERS.swing, BOWLERS.offspin, BOWLERS.legspin]) {
      let checked = 0;
      for (let draw = 0; draw < 100 && checked < 10; draw++) {
        const plan = choosePlan(bowler, random);
        if (plan.length === 'full-toss') continue;
        const { pitch } = solveDelivery(plan, PITCHES.flat, OUTFIELDS.standard);
        const label = `${bowler.style} ${plan.variation} ${plan.length}, draw ${draw + 1}`;
        assert(pitch, `Expected a first bounce for ${label}`);
        expect(Math.abs(pitch.x - plan.targetX), label).toBeLessThanOrEqual(0.15);
        expect(Math.abs(pitch.z - (WICKET_Z - plan.targetDistance)), label).toBeLessThanOrEqual(0.15);
        checked++;
      }
      expect(checked).toBe(10);
    }
  });

  it('19. turns a leg-break and a googly in opposite directions after pitching', () => {
    // The wrist-spin variations impart opposite z spin, reversing the lateral friction impulse on the dry pitch.
    const random = mulberry32(19);
    const plans = Array.from({ length: 24 }, () => choosePlan(BOWLERS.legspin, random));
    const afterBounce = (variation: 'leg-break' | 'googly') => {
      const plan = plans.find(candidate => candidate.variation === variation);
      assert(plan, `Expected ${variation} in the seeded sample`);
      const solved = solveDelivery({ ...plan, length: 'good', targetX: 0, targetDistance: 4, targetHeight: 0 }, PITCHES.dry, OUTFIELDS.standard);
      const ball = resetBall(ballAt(zero, zero), solved.release, solved.velocity, 0, 0, solved.spin);
      ball.pitch = PITCHES.dry;
      ball.outfield = OUTFIELDS.standard;
      ball.wear = solved.wear;
      ball.seamAngle = solved.seamAngle;
      ball.seamKick = solved.seamKick;
      const point = firstBounce(ball);
      expect(onPitchStrip(point.x, point.z)).toBe(true);
      stepFor(0.2, dt => advanceBall(ball, dt));
      return ball.velocity.x;
    };
    expect(afterBounce('leg-break')).toBeGreaterThan(0);
    expect(afterBounce('googly')).toBeLessThan(0);
  });
});

describe('Bowler release mechanics', () => {
  it('skilled bowlers use the crease (close / wide) with a natural release spread; a machine releases from one point', () => {
    const rnd = mulberry32(7), kinds: Record<string, number> = {}; const xs: number[] = [];
    for (let i = 0; i < 400; i++) { const p = choosePlan(BOWLERS.swing, rnd); kinds[p.crease] = (kinds[p.crease] ?? 0) + 1; xs.push(p.release.x); expect(p.release.y).toBe(2.08); }
    expect(kinds.wide).toBeGreaterThan(20); expect(kinds.close).toBeGreaterThan(20); expect(kinds.normal).toBeGreaterThan(200);
    expect(Math.max(...xs) - Math.min(...xs)).toBeGreaterThan(0.45);
    const m = mulberry32(7), first = choosePlan(BOWLERS.practice, m).release;
    for (let i = 0; i < 50; i++) expect(choosePlan(BOWLERS.practice, m).release).toEqual(first);
  });
  it('a new batter is attacked: straighter and fuller', () => {
    const plans = (wicket: boolean) => { const r = mulberry32(3); return Array.from({ length: 600 }, () => chooseDelivery({ bowler: BOWLERS.swing, hand: 'right', difficulty: 'club', history: [{ variation: 'seam-up', length: 'good', side: 'none', runs: 0, wicket }], score: 0, wickets: wicket ? 1 : 0, ballsRemaining: 30, target: null, wear: 0, pitchKind: 'flat' }, r)); };
    const avg = (a: number[]) => a.reduce((x, y) => x + y, 0) / a.length;
    const settled = plans(false), fresh = plans(true);
    expect(avg(fresh.map(p => p.targetX))).toBeLessThan(avg(settled.map(p => p.targetX)) - 0.03);
    expect(avg(fresh.map(p => p.targetDistance))).toBeLessThan(avg(settled.map(p => p.targetDistance)));
  });
});

describe('Ball physics in CricketGame', () => {
  it('15. scores a boundary from a perfectly timed full-power classic loft', () => {
    // A clean loft at full power can clear the rope. The scoring rules award six in the air or four along the ground.
    const game = new CricketGame({ seed: 5, difficulty: 'club', legacyDeliveries: true, target: 0 });
    game.start();
    const { contactTime } = game.getSnapshot();
    stepFor(contactTime, dt => game.update(dt));
    expect(game.getSnapshot().time).toBeCloseTo(contactTime, 9);
    expect(game.swing('loft', 1)).toBe(true);

    let snapshot = game.getSnapshot();
    for (let i = 0; i < 50 / STEP && snapshot.phase !== 'ready' && snapshot.phase !== 'complete'; i++) {
      game.update(STEP);
      snapshot = game.getSnapshot();
    }
    expect(['ready', 'complete']).toContain(snapshot.phase);
    assert(snapshot.lastResult, 'Expected a scored delivery');
    expect(['six', 'four']).toContain(snapshot.lastResult.outcome);
    expect(snapshot.lastResult.runs).toBeGreaterThanOrEqual(4);
  });

  it('18. reproduces the ball at 3 s and varies the first delivery with the seed', () => {
    // A fixed timestep and seed reproduce the same forces and release. Another seed can vary the release and path.
    const replay = (seed: number) => {
      const game = new CricketGame({ seed, difficulty: 'club', target: 0 });
      game.start();
      stepFor(1, dt => game.update(dt));
      const { ball, deliverySpeed } = game.getSnapshot();
      stepFor(2, dt => game.update(dt));
      return { firstDelivery: { ball, deliverySpeed }, ballAtThreeSeconds: game.getSnapshot().ball };
    };
    const original = replay(5);
    expect(replay(5).ballAtThreeSeconds).toEqual(original.ballAtThreeSeconds);
    expect(replay(6).firstDelivery).not.toEqual(original.firstDelivery);
  });
});
