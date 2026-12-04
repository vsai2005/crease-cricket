import { describe, expect, it } from 'vitest';
import { apparentCor, respond, type LiveHit } from '../packages/cricket/livebat';

/**
 * Bat-ball impact calibrated to Rod Cross's measurements (physics.sydney.edu.au/~cross/cricket.html and
 * BAT-BALL-COLLISIONS.htm): apparent COR of a still bat ~0.1 near the toe, ~0.3 halfway up the blade; exit speed
 * v_out = e_A v_in + (1 + e_A) v_bat (his example: 100 km/h ball, 60 km/h bat, e_A 0.2 -> 92 km/h).
 */
const hitAt = (along: number, region: LiveHit['region'], batSpeed: number): LiveHit => ({
  t: 0, point: { x: 0, y: 0.5, z: 8.4 }, surface: { x: 0, y: 0.5, z: 8.37 }, batVelocity: { x: 0, y: 0, z: -batSpeed }, along, s: along / 0.84,
  offset: { x: 0, y: 0, z: 0.03 }, normal: { x: 0, y: 0, z: -1 }, face: { x: 0, y: 0, z: -1 }, axis: { x: 0, y: -1, z: 0 }, region, grip: { x: 0, y: 1.1, z: 8.4 },
});

describe('impact calibration (Rod Cross)', () => {
  it('apparent COR along the blade: ~0.1 at the toe, ~0.3 mid-blade, ~0.2-0.3 at the sweet spot', () => {
    expect(apparentCor('lower-blade', 0.82)).toBeGreaterThan(0.05); expect(apparentCor('lower-blade', 0.82)).toBeLessThan(0.15);
    expect(apparentCor('upper-blade', 0.5)).toBeGreaterThan(0.25); expect(apparentCor('upper-blade', 0.5)).toBeLessThan(0.35);
    expect(apparentCor('sweet-spot', 0.66)).toBeGreaterThan(0.2); expect(apparentCor('sweet-spot', 0.66)).toBeLessThan(0.32);
  });
  it('normal impact: exit = e_A v_in + (1 + e_A) v_bat (Cross); a still bat returns ~20 % of a 100 km/h ball', () => {
    const vin = 100 / 3.6, vbat = 60 / 3.6;
    for (const [along, region] of [[0.5, 'upper-blade'], [0.66, 'sweet-spot'], [0.8, 'lower-blade']] as const) {
      const eA = apparentCor(region, along);
      const out = respond(hitAt(along, region, vbat), { x: 0, y: 0, z: vin }).velocity;
      expect(-out.z).toBeCloseTo(eA * vin + (1 + eA) * vbat, 6);
    }
    const still = respond(hitAt(0.62, 'sweet-spot', 0), { x: 0, y: 0, z: vin }).velocity;
    expect(-still.z * 3.6).toBeGreaterThan(18); expect(-still.z * 3.6).toBeLessThan(32);
  });
});
