import { describe, expect, it } from 'vitest';
import { BALL_RADIUS, STEP } from '../packages/cricket/config';
import { AERO_FACTOR, advanceBall, ballAt, MAGNUS_CL_MAX, MAGNUS_CL_SLOPE, seededRandom, SPIN_DECAY_PER_S, type Point } from '../packages/cricket/physics';
import { BOWLERS, chooseDelivery, spinnerRevs } from '../packages/cricket/bowling';

const speed = 30;

function lateralAcceleration(spin: Point): number {
  const ball = ballAt({ x: 0, y: 2, z: 0 }, { x: 0, y: 0, z: speed });
  ball.spin = { ...spin };
  advanceBall(ball, STEP);
  // The midpoint position update uses the initial acceleration. Gravity can tilt the velocity later in the step.
  return 2 * ball.position.x / STEP ** 2;
}

describe('Magnus lift', () => {
  it('gives zero lift for spin parallel to the flight', () => {
    expect(lateralAcceleration({ x: 0, y: 0, z: 100 })).toBe(0);
  });

  it.each([100, 500])('uses the plan lift coefficient for perpendicular spin at %i rad/s', spin => {
    // Physics plan step 4: C_L = 0.8 S, capped at 0.32 (C_L 0.2 at S = 0.25).
    const originalCoefficient = Math.min(MAGNUS_CL_MAX, MAGNUS_CL_SLOPE * BALL_RADIUS * spin / speed);
    expect(lateralAcceleration({ x: 0, y: spin, z: 0 }))
      .toBeCloseTo(AERO_FACTOR * originalCoefficient * speed ** 2, 12);
  });

  it('scales uncapped lift with the sine of the angle between spin and velocity', () => {
    const spin = 100;
    const angle = Math.PI / 6;
    const perpendicular = lateralAcceleration({ x: 0, y: spin, z: 0 });
    const oblique = lateralAcceleration({ x: 0, y: spin * Math.sin(angle), z: spin * Math.cos(angle) });
    expect(oblique).toBeCloseTo(perpendicular * Math.sin(angle), 12);
  });
});

describe('Magnus, spin decay and spinner revs (physics plan step 4)', () => {
  it('lifts with C_L 0.2 at S = 0.25 and decays spin by 1-2 %/s', () => {
    expect(MAGNUS_CL_SLOPE * 0.25).toBeCloseTo(0.2, 6);
    expect(SPIN_DECAY_PER_S).toBeGreaterThanOrEqual(0.01);
    expect(SPIN_DECAY_PER_S).toBeLessThanOrEqual(0.02);
    const b = ballAt({ x: 0, y: 50, z: 0 }, { x: 0, y: 0, z: 20 });
    b.spin.x = 150;
    for (let i = 0; i < 120; i++) advanceBall(b, STEP); // 1 s
    expect(b.spin.x / 150).toBeGreaterThan(0.98);
    expect(b.spin.x / 150).toBeLessThan(0.99);
  });

  it('gives spinners 20-25 rev/s on every spin variation', () => {
    for (const name of ['offspin', 'legspin'] as const) {
      const bowler = BOWLERS[name], rnd = seededRandom(3);
      for (let i = 0; i < 40; i++) {
        const plan = chooseDelivery({ hand: 'right', difficulty: 'club', bowler, history: [], score: 0, wickets: 0, ballsRemaining: 6, target: null, wear: 0, pitchKind: 'dry' }, rnd);
        if (!['off-break', 'leg-break', 'googly', 'top-spinner', 'back-spinner'].includes(plan.variation)) continue;
        const revs = Math.hypot(plan.spin.x, plan.spin.y, plan.spin.z) / (2 * Math.PI);
        expect(revs).toBeGreaterThanOrEqual(20); expect(revs).toBeLessThanOrEqual(25);
      }
    }
    expect(spinnerRevs(0.75)).toBeCloseTo(23.75, 6);
  });
});
