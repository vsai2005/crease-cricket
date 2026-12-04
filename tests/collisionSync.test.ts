import { describe, expect, it } from 'vitest';
import { CricketGame } from '../packages/cricket';
import { postInferenceAgeLimit, POST_INFERENCE_MAX_AGE_MS } from '../packages/motion/free';

/** Collision timeline hygiene: stale and physically impossible bat samples never create contact. */
type P = { x: number; y: number; z: number };
const step = (g: CricketGame, to: number) => { let s = g.getSnapshot(); while (s.time < to - 1e-9 && (s.phase === 'bowling' || s.phase === 'flight')) { g.update(Math.min(1 / 120, to - s.time)); s = g.getSnapshot(); } return s; };
const finish = (g: CricketGame) => { for (let i = 0; i < 900 && g.getSnapshot().phase !== 'result'; i++) g.update(1 / 60); return g.getSnapshot(); };
function ballAtContact(seed: number): { t: number; ball: P } { const g = new CricketGame({ seed, difficulty: 'club' }); g.start(); const t = g.getSnapshot().contactTime; return { t, ball: { ...step(g, t).ball } }; }
const batThrough = (p: P, dx = 0) => ({ grip: { x: p.x + dx, y: p.y + 0.55, z: p.z }, tip: { x: p.x + dx, y: p.y - 0.3, z: p.z } });

describe('bat sample hygiene', () => {
  it('a tracking jump faster than any swing (hands swapping sides across the ball) cannot hit the ball', () => {
    const { t, ball } = ballAtContact(4);
    const g = new CricketGame({ seed: 4, difficulty: 'club', batControl: 'live' }); g.start();
    // 2.4 m sideways in one 33 ms pose interval (~72 m/s: no human swing) straight through the ball.
    for (let k = 0; k <= 12; k++) { const tt = t - 0.2 + k / 30; step(g, tt); const b = batThrough(ball, k < 6 ? -1.2 : 1.2); g.batSample(b.grip, b.tip); }
    const s = finish(g);
    expect(s.liveContact).toBeNull();
    expect(s.debug?.rejects?.implausible ?? 0).toBeGreaterThan(0);
  });
  it('a real fast swing through the ball (~25 m/s) still hits', () => {
    const { t, ball } = ballAtContact(3);
    const g = new CricketGame({ seed: 3, difficulty: 'club', batControl: 'live' }); g.start();
    for (let k = 0; k <= 12; k++) { const tt = t - 0.2 + k / 30; step(g, tt); const b = batThrough(ball, (tt - t) * 25); g.batSample(b.grip, b.tip); }
    expect(finish(g).liveContact).toBeTruthy();
  });
  it('the post-inference age limit follows the device delay (1.6 x median, 250-450 ms)', () => {
    expect(postInferenceAgeLimit([])).toBe(POST_INFERENCE_MAX_AGE_MS);
    expect(postInferenceAgeLimit(Array(20).fill(118))).toBe(250);
    expect(postInferenceAgeLimit(Array(20).fill(200))).toBeCloseTo(320);
    expect(postInferenceAgeLimit(Array(20).fill(380))).toBe(POST_INFERENCE_MAX_AGE_MS);
  });
});

describe('drawn ball = authoritative ball (no presentation lag)', () => {
  it('a fast sideways bat (15 m/s) crossing the drawn ball exactly when it gets there hits it', () => {
    // Regression: the drawn ball was interpolated one fixed step (8.3 ms, ~20 cm at 25 m/s) behind the physics ball, so a
    // bat crossing the DRAWN ball at that moment missed the real one (and the ball went on to the pad).
    const { t, ball } = ballAtContact(3);
    const g = new CricketGame({ seed: 3, difficulty: 'club', batControl: 'live' }); g.start();
    for (let k = 0; k <= 12; k++) { const tt = t - 0.2 + k / 30; step(g, tt); const b = batThrough(ball, (tt - t) * 15); g.batSample(b.grip, b.tip); }
    expect(finish(g).liveContact).toBeTruthy();
  });
});

describe('bat timeline across consecutive deliveries', () => {
  it('every ball of an innings can be hit in camera play (bat samples are not rejected after the first delivery)', () => {
    // Regression: bat samples survived into the next delivery while the world clock restarted at 0, so every new sample
    // was "out of order" through the whole contact window: only the first ball of an innings could register contact.
    const g = new CricketGame({ seed: 5, difficulty: 'club', batControl: 'live', overs: 2, wickets: 10, target: 500 });
    const contacts: boolean[] = [];
    for (let d = 0; d < 3; d++) {
      g.start();
      for (let i = 0; i < 1200 && !['result', 'ready', 'complete'].includes(g.getSnapshot().phase); i++) {
        g.update(1 / 60);
        const b = g.getSnapshot().ball;
        // A still bat held across the ball's line at the batting crease (x, y follow the incoming ball).
        g.batSample({ x: b.x, y: b.y + 0.55, z: 8.6 }, { x: b.x, y: b.y - 0.3, z: 8.6 });
      }
      contacts.push(!!g.getSnapshot().liveContact);
      expect(g.getSnapshot().debug?.rejects?.['out-of-order'], `delivery ${d}`).toBe(0);
      for (let i = 0; i < 1200 && !['ready', 'complete'].includes(g.getSnapshot().phase); i++) g.update(1 / 30);
      for (let i = 0; i < 90; i++) { g.update(1 / 30); g.batSample({ x: -0.6, y: 1, z: 9 }, { x: -0.6, y: 0.2, z: 9.3 }); }
    }
    expect(contacts).toEqual([true, true, true]);
  });
});

describe('bat face estimate', () => {
  it('turns smoothly from facing the bowler (still bat) to the direction of motion (swing): no jump at any speed', async () => {
    const { estimateFace } = await import('../packages/cricket/livebat');
    const dir = { x: 0, y: -0.94, z: 0.34 }; const n = Math.hypot(dir.x, dir.y, dir.z); dir.x /= n; dir.y /= n; dir.z /= n;
    const faceAt = (s: number) => estimateFace(dir, { x: s, y: 0, z: 0 }); // moving sideways (a leg-side glance)
    let prev = faceAt(0);
    expect(prev.z).toBeLessThan(-0.9); // still: faces the bowler
    for (let s = 0.1; s <= 6; s += 0.1) { const f = faceAt(s); const ang = Math.acos(Math.min(1, prev.x * f.x + prev.y * f.y + prev.z * f.z)) * 180 / Math.PI; expect(ang, `${s.toFixed(1)} m/s`).toBeLessThan(6); prev = f; }
    expect(prev.x).toBeGreaterThan(0.99); // fast: faces the motion
  });
});

describe('impossible acceleration', () => {
  it('a one-frame tracking glitch out and back through the ball cannot hit it; a hard real swing still does', () => {
    const { t, ball } = ballAtContact(4);
    const g = new CricketGame({ seed: 4, difficulty: 'club', batControl: 'live' }); g.start();
    // Bat held 0.6 m wide of the ball; one frame jumps onto the ball line (0.6 m in 33 ms = 18 m/s, under the chord
    // limit) from rest and back: ~545 m/s^2 at the grip, beyond any real swing (hands peak ~100-200 m/s^2).
    for (let k = 0; k <= 12; k++) { const tt = t - 0.2 + k / 30; step(g, tt); const b = batThrough(ball, k === 6 ? 0 : -0.6); g.batSample(b.grip, b.tip); }
    const s = finish(g);
    expect(s.liveContact).toBeNull();
    expect(s.debug?.rejects?.implausible ?? 0).toBeGreaterThan(0);
  });
});
