import { describe, expect, it } from 'vitest';
import { advanceBall, ballAt, BALL_INERTIA_FACTOR, type Ball } from '../packages/cricket/physics';
import { PITCHES, type SurfaceProfile } from '../packages/cricket/surfaces';
import { FOOTMARKS } from '../packages/cricket/footmarks';
import { BALL_RADIUS, STEP } from '../packages/cricket/config';

/** A ball about to land at (x, z) moving down the pitch (+z) with the given spin, on `pitch`. */
function landing(pitch: SurfaceProfile, spin: { x: number; y: number; z: number }, at = { x: 0, z: 0 }, speed = 20, down = 6): Ball {
  const b = ballAt({ x: at.x, y: BALL_RADIUS + 0.004, z: at.z }, { x: 0, y: -down, z: speed });
  b.pitch = pitch; b.spin.x = spin.x; b.spin.y = spin.y; b.spin.z = spin.z;
  b.roughSeed = 1234567;
  return b;
}
function bounceOnce(b: Ball): Ball { expect(advanceBall(b, STEP)).not.toBeNull(); return b; }

describe('pitch bounce impulse model (physics plan step 3)', () => {
  it('leaves rolling when friction can stop the slip: v = (v + k R w) / (1 + k)', () => {
    const grippy: SurfaceProfile = { ...PITCHES.dry, friction: 5, roughness: 0 };
    const b = landing(grippy, { x: 0, y: 0, z: 0 }, undefined, 10, 8);
    const vz0 = b.velocity.z;
    bounceOnce(b);
    const k = BALL_INERTIA_FACTOR;
    expect(b.velocity.z).toBeCloseTo(vz0 / (1 + k), 1);
    expect(b.velocity.z - BALL_RADIUS * b.spin.x).toBeCloseTo(0, 1); // no slip at the contact point
  });

  it('turns sidespin into sideways movement, more on a dry pitch than a green one', () => {
    const turn = (p: SurfaceProfile) => bounceOnce(landing(p, { x: 0, y: 0, z: 130 })).velocity.x;
    expect(turn(PITCHES.dry)).toBeLessThan(-0.5);           // off-break spin (+z) turns toward -x
    expect(Math.abs(turn(PITCHES.dry))).toBeGreaterThan(Math.abs(turn(PITCHES.green)) * 1.5);
    expect(bounceOnce(landing(PITCHES.dry, { x: 0, y: 0, z: -130 })).velocity.x).toBeGreaterThan(0.5);
  });

  it('topspin kicks on; backspin, still sliding, loses the same (Coulomb) and has its spin reversed', () => {
    const run = (spinX: number) => bounceOnce(landing(PITCHES.dry, { x: spinX, y: 0, z: 0 }));
    // Topspin: less slip, so the friction impulse stops it (rolling cap) and the ball keeps more pace.
    expect(run(150).velocity.z).toBeGreaterThan(run(0).velocity.z + 0.3);
    // Backspin: more slip, but a sliding ball's friction impulse does not depend on the slip speed.
    expect(Math.abs(run(-110).velocity.z - run(0).velocity.z)).toBeLessThan(0.1);
    expect(run(-110).spin.x).toBeGreaterThan(0);
  });

  it('grips harder in a footmark and on a worn pitch', () => {
    const m = FOOTMARKS.find(f => f.depth > 0.8)!;
    const turn = (at: { x: number; z: number }, wear = 0) => { const b = landing(PITCHES.slow, { x: 0, y: 0, z: 120 }, at); b.pitchWear = wear; b.roughSeed = 99; return Math.abs(bounceOnce(b).velocity.x); };
    const clear = { x: 0, z: 0 };
    expect(turn({ x: m.x, z: m.z })).toBeGreaterThan(turn(clear) * 1.25);
    expect(turn(clear, 1)).toBeGreaterThan(turn(clear, 0) * 1.2);
  });

  it('seam deviation turns the friction both ways, most on a damp pitch', () => {
    const dev = (p: SurfaceProfile, kick: number) => { const b = landing(p, { x: -60, y: 0, z: 0 }, undefined, 32, 7); b.seamKick = kick; b.bounces = 0; return bounceOnce(b).velocity.x; };
    expect(dev(PITCHES.green, 1)).toBeGreaterThan(0.2);
    expect(dev(PITCHES.green, -1)).toBeCloseTo(-dev(PITCHES.green, 1), 5);
    expect(Math.abs(dev(PITCHES.damp, 1))).toBeGreaterThan(Math.abs(dev(PITCHES.flat, 1)));
    expect(dev(PITCHES.green, 0)).toBeCloseTo(0, 6);
  });
});
