import { describe, expect, it } from 'vitest';
import { CameraDirector } from '../apps/web/src/cameraDirector';
import type { GameSnapshot } from '../packages/cricket';

// Minimal snapshots: the director reads only phase / stage / events / history / runners / ball.
const snap = (over: Partial<GameSnapshot>): GameSnapshot => ({
  phase: 'flight', stage: 'in-play', ball: { x: 20, y: 6, z: -40 }, events: [], history: [], runners: [],
  ...over,
} as unknown as GameSnapshot);
const opts = { lobby: false, hand: 'right' as const, aspect: 16 / 9 };

describe('camera director: boundary celebration (Stage 8A)', () => {
  it('cuts to a tight shot of the striker on a four, inside the ground, and returns to the batting view', () => {
    const d = new CameraDirector();
    const batting = d.update(snap({ phase: 'ready', stage: 'runup' }), 1 / 60, opts).position.clone();
    for (let i = 0; i < 60; i++) d.update(snap({}), 1 / 60, opts); // ball in flight far away
    const boundary = { runs: 4, wicket: false } as GameSnapshot['history'][number];
    const striker = { id: 0, x: -0.6, z: 9.4, v: 0, state: 'home', ground: 9.4, target: null, striker: true };
    const r = snap({ phase: 'result', stage: 'result', history: [boundary], runners: [striker] as unknown as GameSnapshot['runners'] });
    const first = d.update(r, 1 / 60, opts);
    expect(d.state).toBe('celebrate');
    // A cut: on the first frame the camera is already about 6.5 m from the striker, not gliding from the outfield.
    const toStriker = Math.hypot(first.position.x - striker.x, first.position.z - striker.z);
    expect(toStriker).toBeGreaterThan(5.5); expect(toStriker).toBeLessThan(7.5);
    expect(first.position.y).toBeGreaterThanOrEqual(2.2);
    // The orbit is slow: under 1.5 m of travel per second.
    const p0 = first.position.clone();
    for (let i = 0; i < 60; i++) d.update(r, 1 / 60, opts);
    expect(d.update(r, 0, opts).position.distanceTo(p0)).toBeLessThan(1.5);
    // The next run-up snaps back to the exact batting frame (timing judgement is unchanged).
    const back = d.update(snap({ phase: 'ready', stage: 'runup' }), 1 / 60, opts);
    expect(back.position.distanceTo(batting)).toBeLessThan(1e-6);
  });

  it('a single or a wicket does not celebrate', () => {
    for (const h of [{ runs: 1, wicket: false }, { runs: 0, wicket: true }, { runs: 4, wicket: true }]) {
      const d = new CameraDirector();
      d.update(snap({ phase: 'result', stage: 'result', history: [h as GameSnapshot['history'][number]] }), 1 / 60, opts);
      expect(d.state).not.toBe('celebrate');
    }
  });

  it('replay: cuts in side-on at the striker, then cuts to the ball once it is 12 m clear', () => {
    const d = new CameraDirector();
    for (let i = 0; i < 30; i++) d.update(snap({ ball: { x: 30, y: 12, z: -50 } }), 1 / 60, opts); // live: ball far away
    const striker = [{ id: 0, x: -0.65, z: 9.5, striker: true }] as unknown as GameSnapshot['runners'];
    const bat = { t: 3, type: 'bat' as const };
    // Before the delivery the clip can hold a ball resting near the striker, then at the bowler: no cut yet.
    const r = (z: number, y = 1, time = 2, events: GameSnapshot['events'] = []) => snap({ ball: { x: -0.4, y, z }, runners: striker, launchVelocity: { x: 3, y: 9, z: -25 }, time, events } as Partial<GameSnapshot>);
    d.update(r(9.4), 1 / 60, { ...opts, replay: true });
    const first = d.update(r(-10), 1 / 60, { ...opts, replay: true });
    expect(d.state).toBe('replay');
    expect(first.position.x).toBeCloseTo(-0.65 - 8.5, 5); // square leg for a right-hander, at once (a cut)
    expect(first.fov).toBeLessThan(47);
    for (const z of [5, 8, 9.3]) d.update(r(z), 1 / 60, { ...opts, replay: true });
    expect(d.update(r(7, 1, 3.2, [bat]), 1 / 60, { ...opts, replay: true }).position.x).toBeCloseTo(-9.15, 5); // struck, close
    expect(d.update(r(-4, 8, 3.3, [bat]), 1 / 60, { ...opts, replay: true }).position.x).toBeCloseTo(-9.15, 5); // < 0.5 s
    const away = d.update(r(-4, 8, 3.6, [bat]), 1 / 60, { ...opts, replay: true }); // struck, 13.5 m clear: cut to follow
    expect(away.position.x).not.toBeCloseTo(-9.15, 1);
    expect(away.position.y).toBeGreaterThanOrEqual(8);
  });
});
