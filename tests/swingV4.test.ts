import { describe, expect, it } from 'vitest';
import { advanceBall, ballAt, RE_PER_MS, reverseBand, seamAngleFactor, seededRandom, swingCoefficient, swingDraw } from '../packages/cricket/physics';
import { STEP } from '../packages/cricket/config';

const deg = (d: number) => d * Math.PI / 180;

/** Release a ball at (0, 2, -9.9) with the given speed and launch angle; returns x at the first bounce and its z. */
function bounceX(speed: number, down: number, seamAngle: number, cs: number, backspin = 60): { x: number; z: number } {
  const b = ballAt({ x: 0, y: 2, z: -9.9 }, { x: 0, y: -speed * Math.sin(deg(down)), z: speed * Math.cos(deg(down)) });
  b.seamAngle = seamAngle; b.swingCs = cs; b.spin.x = -backspin;
  for (let i = 0; i < 400; i++) { const p = advanceBall(b, STEP); if (p) return { x: p.x, z: p.z }; }
  throw new Error('no bounce');
}

describe('swing (physics plan step 2)', () => {
  it('Cs 0.3 bouncing 15 m from release moves the ball about 0.5 m', () => {
    // Find the launch angle that pitches 15 m from release at 33 m/s (~119 km/h), then compare with no swing.
    let down = 2, z = 0;
    for (let i = 0; i < 40; i++) { z = bounceX(33, down, 0, 0).z; down += (z - (-9.9 + 15)) * 0.05; }
    expect(z).toBeCloseTo(5.1, 0);
    const moved = bounceX(33, down, deg(17.5), 0.3).x - bounceX(33, down, 0, 0).x;
    expect(moved).toBeGreaterThan(0.4);
    expect(moved).toBeLessThan(0.65);
  });

  it('peaks at a 15-20 degree seam angle and fades with less than 5 rev/s backspin', () => {
    expect(seamAngleFactor(0)).toBe(0);
    const peak = [5, 10, 15, 17.5, 20, 25, 35].map(a => seamAngleFactor(deg(a)));
    expect(Math.max(...peak)).toBe(seamAngleFactor(deg(17.5)));
    expect(seamAngleFactor(deg(15))).toBeGreaterThan(0.95);
    expect(seamAngleFactor(deg(20))).toBeGreaterThan(0.95);
    expect(seamAngleFactor(deg(45))).toBe(0);
    const full = swingCoefficient(deg(17.5), 33, 0, 0.3, 60), wobble = swingCoefficient(deg(17.5), 33, 0, 0.3, 2 * Math.PI * 2);
    expect(full).toBeCloseTo(0.3, 2);
    expect(wobble).toBeCloseTo(0.3 * 2 / 5, 2);
  });

  it('switches to reverse swing above the critical Reynolds number, earlier for an old ball', () => {
    expect(RE_PER_MS).toBeCloseTo(4800, -1);
    expect(reverseBand(0)).toEqual([1.8e5, 2.15e5]);
    expect(reverseBand(1)[1]).toBeLessThanOrEqual(1.5e5);
    const at = (v: number, wear: number) => swingCoefficient(deg(18), v, wear, 0.3, 60);
    expect(at(33, 0)).toBeGreaterThan(0.25);              // new ball, Re 1.6e5: conventional
    const newReverse = at(46, 0);                           // Re 2.2e5: reversed
    expect(newReverse).toBeLessThan(-0.05); expect(newReverse).toBeGreaterThanOrEqual(-0.12);
    const oldReverse = at(33, 1);                           // old ball, Re 1.6e5: reversed
    expect(oldReverse).toBeLessThanOrEqual(-0.1); expect(oldReverse).toBeGreaterThanOrEqual(-0.3);
    expect(at(15, 0)).toBeLessThan(0.1);                    // too slow to swing much (laminar both sides)
  });

  it('draws each ball\'s Cs from the seeded RNG: 44 % under 0.1, 41 % 0.1-0.3, 15 % above 0.3', () => {
    const r = seededRandom(9), n = 20000, draws = Array.from({ length: n }, () => swingDraw(r, 0));
    const share = (f: (c: number) => boolean) => draws.filter(f).length / n;
    expect(share(c => c < 0.1)).toBeCloseTo(0.44, 1);
    expect(share(c => c >= 0.1 && c <= 0.3)).toBeCloseTo(0.41, 1);
    expect(share(c => c > 0.3)).toBeCloseTo(0.15, 1);
    expect(Math.max(...draws)).toBeLessThanOrEqual(0.35);
    expect(Math.max(...Array.from({ length: 2000 }, () => swingDraw(r, 1)))).toBeGreaterThan(0.4);
    expect(swingDraw(seededRandom(5))).toBe(swingDraw(seededRandom(5)));
  });
});
