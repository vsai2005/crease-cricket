import { describe, expect, it } from 'vitest';
import { BAT_GEOMETRY, EDGE_ROUND_START, edgeTurnedNormal, respond, type LiveHit } from '../packages/cricket/livebat';
import type { Point } from '../packages/cricket/physics';

const g = BAT_GEOMETRY;
const face = { x: 0, y: 0, z: -1 }, width = { x: 1, y: 0, z: 0 };
/** A hit on a bat swung about the hands (25 m/s at the sweet spot), face to the bowler, at `dToe` m from the toe. */
function hit(dToe: number, normal: Point = face, extraBat: Point = { x: 0, y: 0, z: 0 }): LiveHit {
  const along = g.toe - dToe, omega = 25 / g.sweetCentre;
  const region = dToe <= 0.045 ? 'toe' : Math.abs(along - g.sweetCentre) <= g.sweetHalf ? 'sweet-spot' : along < g.sweetCentre ? 'upper-blade' : 'lower-blade';
  return { t: 0, point: { x: 0, y: 0.5, z: 0 }, surface: { x: 0, y: 0.5, z: 0 }, batVelocity: { x: extraBat.x, y: extraBat.y, z: -omega * along + extraBat.z }, along, s: along / g.toe,
    offset: { x: 0, y: 0, z: 0 }, normal, face, axis: { x: 0, y: -1, z: 0 }, region, grip: { x: 0, y: 0.5 + along, z: 0 } } as unknown as LiveHit;
}
const speed = (p: Point) => Math.hypot(p.x, p.y, p.z);

describe('bat-ball contact (physics plan step 5)', () => {
  it('rebounds fastest 15-20 cm from the toe', () => {
    let best = { d: 0, v: 0 };
    for (let d = 0.03; d <= 0.5; d += 0.005) { const v = speed(respond(hit(d), { x: 0, y: 0, z: 30 }).velocity); if (v > best.v) best = { d, v }; }
    expect(best.d).toBeGreaterThanOrEqual(0.15);
    expect(best.d).toBeLessThanOrEqual(0.2);
  });

  it('turns the normal round the edge beyond 4.5 cm off the centre line, 90 deg at the edge', () => {
    expect(edgeTurnedNormal(face, width, 0.03)).toEqual(face);
    expect(edgeTurnedNormal(face, width, EDGE_ROUND_START)).toEqual(face);
    const mid = edgeTurnedNormal(face, width, (EDGE_ROUND_START + g.halfWidth) / 2);
    expect(Math.acos(-mid.z) * 180 / Math.PI).toBeCloseTo(45, 4);
    const edge = edgeTurnedNormal(face, width, -g.halfWidth);
    expect(edge.x).toBeCloseTo(-1, 9); expect(edge.z).toBeCloseTo(0, 9);
    // A thick edge squirts the ball sideways, a full-face hit goes back down the ground.
    const thick = respond(hit(0.18, edgeTurnedNormal(face, width, 0.05)), { x: 0, y: 0, z: 30 }).velocity;
    const full = respond(hit(0.18), { x: 0, y: 0, z: 30 }).velocity;
    expect(Math.abs(thick.x) / speed(thick)).toBeGreaterThan(0.3);
    expect(Math.abs(full.x)).toBeLessThan(1e-9);
  });

  it('gives the ball spin from the tangential friction and carries the incoming spin in', () => {
    const up = respond(hit(0.18, face, { x: 0, y: 8, z: 0 }), { x: 0, y: 0, z: 30 }).spin;
    const down = respond(hit(0.18, face, { x: 0, y: -8, z: 0 }), { x: 0, y: 0, z: 30 }).spin;
    expect(Math.abs(up.x)).toBeGreaterThan(20);
    expect(Math.sign(up.x)).toBe(-Math.sign(down.x));      // a rising bat and a chopping bat spin it opposite ways
    const side = respond(hit(0.18, face, { x: 6, y: 0, z: 0 }), { x: 0, y: 0, z: 30 }).spin;
    expect(Math.abs(side.y)).toBeGreaterThan(20);           // a bat moving across the ball imparts sidespin
    const withSpin = respond(hit(0.18), { x: 0, y: 0, z: 30 }, { x: 0, y: 150, z: 0 }).spin;
    expect(withSpin.y).toBeGreaterThan(50);                  // incoming spin about the normal is carried through
  });
});
