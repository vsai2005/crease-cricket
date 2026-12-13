import { describe, expect, it } from 'vitest';
import { advanceBall, ballAt, type Point } from '../packages/cricket/physics';
import { FIELDER_PARAMS, oacMemory, oacVelocity, OAC_DEPTH_DELAY, paramsFor, solveThrow, THROW_MAX_APEX } from '../packages/cricket/fielding';
import { OAC_HANDOVER } from '../packages/cricket/index';
import { BALL_RADIUS, STEP } from '../packages/cricket/config';

/** A skier from the batter; OAC steering until OAC_HANDOVER before landing, then straight to the landing point. */
function chase(start: { dx: number; dz: number }) {
  const v0 = { x: 4, y: 19, z: -14 };
  const probe = ballAt({ x: 0, y: 1, z: 8 }, v0); let land: Point | null = null, T = 0;
  while (!land) { land = advanceBall(probe, STEP); T += STEP; }
  const ball = ballAt({ x: 0, y: 1, z: 8 }, v0);
  const f = { x: land.x + start.dx, z: land.z + start.dz, vx: 0, vz: 0, params: FIELDER_PARAMS };
  const mem = oacMemory(), early: { lat: number; depth: number }[] = [];
  let t = 0;
  while (ball.bounces === 0) {
    advanceBall(ball, STEP); t += STEP;
    let want = { vx: 0, vz: 0 };
    if (T - t < OAC_HANDOVER) {
      const dx = land.x - f.x, dz = land.z - f.z, d = Math.hypot(dx, dz), sp = Math.min(f.params.maxSpeed, d / Math.max(0.05, T - t));
      if (d > 1e-6) want = { vx: dx / d * sp, vz: dz / d * sp };
    } else if (t > FIELDER_PARAMS.reaction) {
      const v = oacVelocity(mem, f, ball.position, t);
      if (v) {
        want = v;
        const hx = ball.position.x - f.x, hz = ball.position.z - f.z, h = Math.hypot(hx, hz);
        if (early.length < 60) early.push({ depth: Math.abs(v.vx * hx / h + v.vz * hz / h), lat: Math.abs(v.vx * hz / h - v.vz * hx / h) });
      }
    }
    const ax = want.vx - f.vx, az = want.vz - f.vz, al = Math.hypot(ax, az), lim = f.params.accel * STEP;
    f.vx += al > lim ? ax * lim / al : ax; f.vz += al > lim ? az * lim / al : az;
    f.x += f.vx * STEP; f.z += f.vz * STEP;
  }
  return { miss: Math.hypot(f.x - land.x, f.z - land.z), early };
}

describe('fielders (physics plan step 8)', () => {
  it('runs under a skier by optical acceleration cancellation and arrives within reach', () => {
    for (const start of [{ dx: -6, dz: -8 }, { dx: 5, dz: 9 }, { dx: 8, dz: 0 }, { dx: -3, dz: 12 }]) {
      expect(chase(start).miss, JSON.stringify(start)).toBeLessThan(FIELDER_PARAMS.reach);
    }
  });

  it('chooses the sideways move about 220 ms before the depth move', () => {
    const { early } = chase({ dx: 8, dz: 6 });
    const steps = Math.floor(OAC_DEPTH_DELAY / STEP) - 2;
    expect(early.length).toBeGreaterThan(steps);
    for (const e of early.slice(0, steps)) expect(e.depth).toBeLessThan(1e-9);
    expect(early[0].lat).toBeGreaterThan(0);
  });

  it('throws at 24-33 m/s by fielding standard', () => {
    expect(paramsFor(FIELDER_PARAMS, 'club', false).throwSpeed).toBeCloseTo(24, 6);
    expect(paramsFor(FIELDER_PARAMS, 'pro', false).throwSpeed).toBeCloseTo(33, 6);
  });

  it('solves the release angle with the real flight model; bounces a throw in when the arc would be too high', () => {
    const scratch = ballAt({ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 0 });
    const fly = (v: Point, release: Point, d: number) => {
      const b = ballAt(release, v); let apex = release.y, y = NaN, bounced = false;
      for (let i = 0; i < 2000; i++) { advanceBall(b, STEP); apex = Math.max(apex, b.position.y); if (b.bounces) bounced = true; if (Math.hypot(b.position.x - release.x, b.position.z - release.z) >= d) { y = b.position.y; break; } }
      return { apex, y, bounced };
    };
    const release = { x: 0, y: 1.85, z: 0 };
    const short = solveThrow(release, { x: 0, y: 1.4, z: 30 }, 28.5, scratch);
    const s = fly(short.velocity, release, 30);
    expect(short.bounce).toBeFalsy();
    expect(Math.abs(s.y - 1.4)).toBeLessThan(0.25);
    expect(s.bounced).toBe(false);
    const long = solveThrow(release, { x: 0, y: 0.6, z: 72 }, 26, scratch);
    const l = fly(long.velocity, release, 72);
    expect(long.bounce).toBe(true);
    expect(l.apex - release.y).toBeLessThanOrEqual(THROW_MAX_APEX);
    expect(l.bounced).toBe(true);
    expect(l.y).toBeGreaterThanOrEqual(BALL_RADIUS - 1e-9);
    expect(long.flightTime).toBeGreaterThan(short.flightTime);
    // Same inputs, same answer (the solution cache is keyed on quantised inputs and solved at the bucket's values).
    expect(solveThrow(release, { x: 0, y: 1.4, z: 30 }, 28.5, scratch)).toEqual(short);
  });
});
