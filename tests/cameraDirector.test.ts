import { describe, expect, it } from 'vitest';
import { CameraDirector } from '../apps/web/src/cameraDirector';
import * as THREE from 'three';
import { CricketGame, type GameSnapshot } from '../packages/cricket';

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

  it('shows new men at the ends after a cut, and only once the batting camera is back', () => {
    const d = new CameraDirector(), ready = snap({ phase: 'ready', stage: 'between', ball: { x: 0, y: .1, z: 0 } } as Partial<GameSnapshot>);
    for (let i = 0; i < 30; i++) d.update(ready, 1 / 60, opts);
    // A single: the result camera is near the batting one, so without this the move is a short glide.
    for (let i = 0; i < 90; i++) d.update(snap({ phase: 'result', stage: 'result', ball: { x: 0, y: .1, z: 0 }, history: [{ runs: 1, wicket: false } as GameSnapshot['history'][number]] }), 1 / 60, opts);
    d.update(ready, 1 / 60, { ...opts, newPair: true });
    expect(d.state).toBe('batting'); expect(d.pairShown).toBe(true);
    const at = d.update(ready, 1 / 60, { ...opts, newPair: true }).position.clone();
    for (let i = 0; i < 60; i++) d.update(ready, 1 / 60, { ...opts, newPair: true });
    expect(d.update(ready, 1 / 60, { ...opts, newPair: true }).position.distanceTo(at)).toBeLessThan(1e-3); // it cut, it does not glide
    d.update(snap({ phase: 'bowling', stage: 'runup' }), 1 / 60, opts);
    expect(d.pairShown).toBe(false);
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

describe('camera director: follows the ball after the hit', () => {
  // A real ball, real field: where the ball is on the screen in every frame until it is dead.
  const play = (shot: 'cover' | 'pull' | 'sweep' | 'loft', seed: number, ballView: 'follow' | 'still') => {
    const g = new CricketGame({ seed, difficulty: 'practice' }), d = new CameraDirector(), cam = new THREE.PerspectiveCamera(47, 16 / 9, .1, 400);
    d.ballView = ballView; d.battingView = 'close'; g.start();
    const step = () => { g.update(1 / 30); const s = g.getSnapshot(), v = d.update(s, 1 / 30, opts); cam.position.copy(v.position); cam.lookAt(v.look); cam.fov = v.fov; cam.updateProjectionMatrix(); cam.updateMatrixWorld(); return s; };
    const contact = g.getSnapshot().contactTime; while (g.getSnapshot().time < contact - .03) step();
    g.swing(shot, .82);
    let frames = 0, seen = 0, swings = 0, moved = 0; const was = cam.quaternion.clone(), at = new THREE.Vector3();
    for (let i = 0; i < 360; i++) {
      was.copy(cam.quaternion); at.copy(cam.position);
      const s = step(); if (s.phase === 'result' || s.phase === 'ready') break; if (s.stage !== 'in-play') continue;
      const p = new THREE.Vector3(s.ball.x, s.ball.y, s.ball.z).project(cam); frames++; if (p.z < 1 && Math.abs(p.x) < 1 && Math.abs(p.y) < 1) seen++;
      const jump = at.distanceTo(cam.position); moved = Math.max(moved, jump);
      if (jump < 4 && was.angleTo(cam.quaternion) * 30 > Math.PI) swings++; // half a turn a second, not a cut
      expect(cam.position.y).toBeGreaterThan(2); expect(Math.hypot(cam.position.x / 64, cam.position.z / 70)).toBeLessThan(1.01);
    }
    return { seen: seen / frames, swings, moved };
  };
  it('keeps the ball in the picture without whipping round', () => {
    for (const shot of ['cover', 'pull', 'sweep', 'loft'] as const) for (const seed of [2, 7]) {
      const r = play(shot, seed, 'follow');
      expect(r.seen, `${shot} ${seed}`).toBeGreaterThan(.95); expect(r.swings, `${shot} ${seed}`).toBeLessThan(3);
    }
  });
  it('the calm camera stays behind the batter and only turns', () => {
    const r = play('cover', 2, 'still');
    expect(r.seen).toBeGreaterThan(.9); expect(r.moved).toBeLessThan(1);
  });
  it('opens the match with a look over the ground and is in place when the bowler runs in', () => {
    const d = new CameraDirector(); d.update(snap({ phase: 'ready' }), 1 / 60, { ...opts, lobby: true });
    const first = d.update(snap({ phase: 'ready', stage: undefined }), 1 / 60, opts).position.y;
    expect(d.state).toBe('opening'); expect(first).toBeGreaterThan(10);
    d.update(snap({ phase: 'bowling', stage: 'runup' }), 1 / 60, opts);
    expect(d.state).toBe('batting');
  });
  it('looks over a keeper who stands up to the stumps, and keeps that picture until the ball is played', () => {
    const d = new CameraDirector(), at = (z: number, extra: Partial<GameSnapshot> = {}) => snap({ phase: 'ready', stage: 'runup', fielders: [{ id: 0, role: 'keeper', x: 0, z }] as unknown as GameSnapshot['fielders'], ...extra });
    let p = 0; const settle = (s: GameSnapshot) => { for (let i = 0; i < 240; i++) p = d.update(s, 1 / 60, opts).position.y; return p; };
    expect(settle(at(21))).toBeCloseTo(2.35, 1); expect(settle(at(11.6))).toBeCloseTo(3.9, 1);
    expect(settle(at(21, { phase: 'flight', stage: 'delivery' }))).toBeCloseTo(3.9, 1);
    // A replay of a quick bowler's ball in between changes nothing.
    d.update(at(21), 1 / 60, { ...opts, replay: true }); expect(settle(at(11.6, { phase: 'flight', stage: 'delivery' }))).toBeCloseTo(3.9, 1);
  });
  it('greets with the striker, close, on the right of the title', () => {
    for (const hand of ['right', 'left'] as const) {
      const d = new CameraDirector(), v = d.update(snap({ phase: 'ready' }), 1 / 60, { lobby: true, hand, aspect: 2.16 }), cam = new THREE.PerspectiveCamera(v.fov, 2.16, .1, 500);
      cam.position.copy(v.position); cam.lookAt(v.look); cam.updateMatrixWorld(); const head = new THREE.Vector3(hand === 'left' ? .65 : -.65, 1.55, 9.4).project(cam);
      expect(head.x).toBeGreaterThan(.3); expect(head.x).toBeLessThan(.75); expect(head.y).toBeGreaterThan(.1); expect(head.y).toBeLessThan(.75); expect(v.position.y).toBeLessThan(1.3);
    }
  });
  it('stays behind the batter when he lets the ball go through to the keeper', () => {
    let balls = 0;
    for (const difficulty of ['practice', 'club'] as const) for (let seed = 1; seed < 9; seed++) {
      const g = new CricketGame({ seed, difficulty, batControl: 'classic', manualBatting: { inputOffsetMs: 0 } }), d = new CameraDirector(); g.start(); let taken = false;
      for (let i = 0; i < 1500; i++) {
        g.update(1 / 60); const s = g.getSnapshot(), v = d.update(s, 1 / 60, opts); if (s.events?.some(e => ['pad', 'dismissal', 'wicket-broken', 'bat', 'throw'].includes(e.type)) || (s.lastResult?.runs ?? 0) > 0 && s.phase === 'result') break;
        if (s.ballHeld !== undefined && s.ballHeld >= 0 && s.fielders![s.ballHeld].role === 'keeper') { taken = true; expect(d.state, `${difficulty} ${seed}`).not.toBe('fielding'); expect(v.position.z - v.look.z, `${difficulty} ${seed}`).toBeGreaterThan(8); }
        if (s.phase === 'result') break;
      }
      if (taken) balls++;
    }
    expect(balls).toBeGreaterThan(5);
  });
});
