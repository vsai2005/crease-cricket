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
