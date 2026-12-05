import { describe, expect, it } from 'vitest';
import { BALL_RADIUS, STEP } from '../packages/cricket/config';
import { AERO_FACTOR, advanceBall, ballAt, type Point } from '../packages/cricket/physics';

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

  it.each([100, 500])('preserves the lift coefficient for perpendicular spin at %i rad/s', spin => {
    const originalCoefficient = Math.min(0.2, 0.6 * BALL_RADIUS * spin / speed);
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
