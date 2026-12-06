import { describe, expect, it } from 'vitest';
import { CricketGame, type GameSnapshot } from '../packages/cricket';
import { sweepContact, MAX_BAT_SPEED } from '../packages/cricket/livebat';

type P = { x: number; y: number; z: number };
const step = (g: CricketGame, to: number) => { let s = g.getSnapshot(); while (s.time < to - 1e-9 && s.phase === 'bowling') { g.update(Math.min(1 / 120, to - s.time)); s = g.getSnapshot(); } return s; };

/** Ball position when the delivery reaches the batter, from an identical unstruck game. */
function ballAtContact(seed: number): { t: number; ball: P } {
  const g = new CricketGame({ seed, difficulty: 'club' }); g.start();
  const t = g.getSnapshot().contactTime; const s = step(g, t);
  return { t, ball: { ...s.ball } };
}
/** A seeded club delivery that reaches the batting point at bat height (0.3-1.0 m): the tests below put a vertical bat
 * through it. Hard-coded seeds broke whenever the bowling changed (realism loop 3 moved the line to the corridor). */
const atBatHeight = (from: number) => { for (let s = from; s < from + 60; s++) { const y = ballAtContact(s).ball.y; if (y > 0.3 && y < 1.0) return s; } return from; };
const S3 = atBatHeight(3);
const live = (seed: number, extra: object = {}) => { const g = new CricketGame({ seed, difficulty: 'club', batControl: 'live', ...extra }); g.start(); return g; };
/** Vertical bat whose blade passes through `p` (grip above, tip below), shifted by `off`. */
const batThrough = (p: P, off: P = { x: 0, y: 0, z: 0 }) => ({ grip: { x: p.x + off.x, y: p.y + 0.55 + off.y, z: p.z + off.z }, tip: { x: p.x + off.x, y: p.y - 0.3 + off.y, z: p.z + off.z } });
const finish = (g: CricketGame) => { for (let i = 0; i < 600 && g.getSnapshot().phase !== 'result'; i++) g.update(1 / 60); return g.getSnapshot(); };

describe('live kinematic bat', () => {
  it('a still bat in the ball line blocks it (defensive contact, ball goes back toward the bowler slowly)', () => {
    const { t, ball } = ballAtContact(S3); const g = live(S3);
    for (let tt = t - 0.3; tt <= t + 0.1; tt += 1 / 30) { step(g, tt); const b = batThrough(ball); g.batSample(b.grip, b.tip); }
    const s: GameSnapshot = g.getSnapshot();
    expect(s.liveContact).toBeTruthy();
    expect(s.launchVelocity!.z).toBeLessThan(0);
    expect(Math.hypot(s.launchVelocity!.x, s.launchVelocity!.y, s.launchVelocity!.z)).toBeLessThan(15);
  });
  it('a bat swung across the line toward the off side drives the ball to the off side, faster than a block', () => {
    const { t, ball } = ballAtContact(S3); const g = live(S3);
    for (let tt = t - 0.3; tt <= t + 0.15; tt += 1 / 30) {
      step(g, tt);
      const k = (tt - t) * 6; // bat moves +x (off side) and toward the bowler through contact
      const b = batThrough(ball, { x: k * 1.2, y: 0, z: -k * 1.5 }); g.batSample(b.grip, b.tip);
    }
    const v = g.getSnapshot().launchVelocity!;
    expect(v.x).toBeGreaterThan(0);
    expect(v.z).toBeLessThan(0);
    expect(Math.hypot(v.x, v.y, v.z)).toBeGreaterThan(10);
  });
  it('a bat away from the line misses: no contact, and the delivery still resolves (dot or bowled)', () => {
    const { t, ball } = ballAtContact(4); const g = live(4);
    for (let tt = t - 0.3; tt <= t + 0.2; tt += 1 / 30) { step(g, tt); const b = batThrough(ball, { x: -0.6, y: 0, z: 0 }); g.batSample(b.grip, b.tip); }
    const s = finish(g);
    expect(s.liveContact).toBeNull();
    expect(['dot', 'bowled']).toContain(s.lastResult!.outcome);
  });
  it('does not tunnel: a 35 m/s bat sampled at 30 Hz still meets the ball', () => {
    const ball = (t: number) => ({ t, position: { x: 0, y: 0.6, z: 9 + (t - 1) * 30 }, velocity: { x: 0, y: 0, z: 30 } });
    const balls = Array.from({ length: 9 }, (_, i) => ball(0.98 + i / 120));
    const a = { t: 0.985, grip: { x: -0.6, y: 1.2, z: 9.0 }, tip: { x: -0.6, y: 0.3, z: 9.0 }, trusted: true };
    const b = { t: 1.0183, grip: { x: 0.57, y: 1.2, z: 9.0 }, tip: { x: 0.57, y: 0.3, z: 9.0 }, trusted: true };
    expect(Math.abs(b.grip.x - a.grip.x) / (b.t - a.t)).toBeGreaterThan(MAX_BAT_SPEED);
    const hit = sweepContact(a, b, balls);
    expect(hit).toBeTruthy();
    expect(Math.hypot(hit!.batVelocity.x, hit!.batVelocity.y, hit!.batVelocity.z)).toBeLessThanOrEqual(MAX_BAT_SPEED + 1e-6);
  });
  it('compensates camera latency: a sample arriving 120 ms late that shows the bat at the ball still counts', () => {
    const { t, ball } = ballAtContact(S3); const g = live(S3);
    // Integer sample index: sample 12 (t + 0.1) is the first on-line one. Accumulating tt += 1/30 made that boundary
    // depend on floating-point rounding of the absolute time (it flipped when the run-up moved release to ~3.6 s).
    for (let k = 0; k <= 15; k++) { const tt = t - 0.3 + k / 30; step(g, tt); const b = batThrough(ball, { x: -0.7 * Math.min(1, Math.max(0, (12 - k) / 3)), y: 0, z: 0 }) /* moves onto the line over 3 frames (~7 m/s): physical, not a teleport */; g.batSample(b.grip, b.tip, 0.12); }
    step(g, t + 0.25);
    expect(g.getSnapshot().liveContact).toBeTruthy();
  });
  it('ignores untrusted samples and duplicate timestamps (no contact from them)', () => {
    const { t, ball } = ballAtContact(S3); const g = live(S3);
    for (let tt = t - 0.3; tt <= t + 0.1; tt += 1 / 30) { step(g, tt); const b = batThrough(ball); g.batSample(b.grip, b.tip, 0, false); g.batSample(b.grip, b.tip, 0, false); }
    expect(finish(g).liveContact).toBeNull();
  });
  it('a recognised shot label alone never strikes the ball in Natural (live, no assistance) mode', () => {
    const { t } = ballAtContact(S3); const g = live(S3);
    step(g, t);
    expect(g.swing('cover', 1)).toBe(false);
    expect(finish(g).liveContact).toBeNull();
  });
  it('Easy-mode contact assistance is bounded: a 15 cm miss becomes a hit, a 60 cm miss does not', () => {
    for (const [off, assist, expected] of [[0.15, 0, false], [0.15, 0.12, true], [0.6, 0.2, false]] as const) {
      const { t, ball } = ballAtContact(S3); const g = live(S3, { assist });
      for (let tt = t - 0.3; tt <= t + 0.1; tt += 1 / 30) { step(g, tt); const b = batThrough(ball, { x: -off, y: 0, z: 0 }); g.batSample(b.grip, b.tip); }
      expect(!!finish(g).liveContact, `offset ${off} assist ${assist}`).toBe(expected);
    }
  });
  it('a contact near the handle is an edge', () => {
    const { t, ball } = ballAtContact(S3); const g = live(S3);
    for (let tt = t - 0.3; tt <= t + 0.1; tt += 1 / 30) { step(g, tt); g.batSample({ x: ball.x, y: ball.y + 0.25, z: ball.z }, { x: ball.x, y: ball.y - 0.6, z: ball.z }); }
    expect(g.getSnapshot().liveContact?.quality).toBe('edge');
  });
  it('a ball clipping the side of the blade is a thin edge; dead centre is not', () => {
    for (const [off, edge] of [[0.075, true], [0, false]] as const) {
      const { t, ball } = ballAtContact(S3); const g = live(S3);
      for (let tt = t - 0.3; tt <= t + 0.1; tt += 1 / 30) { step(g, tt); const b = batThrough(ball, { x: off, y: 0, z: 0 }); g.batSample(b.grip, b.tip); }
      expect(g.getSnapshot().liveContact?.quality === 'edge', `offset ${off}`).toBe(edge);
    }
  });
  it('classic mode is unchanged: batSample is ignored', () => {
    const { t, ball } = ballAtContact(S3); const g = new CricketGame({ seed: 3, difficulty: 'club' }); g.start();
    step(g, t); const b = batThrough(ball); g.batSample(b.grip, b.tip);
    expect(g.getSnapshot().liveContact).toBeNull();
  });
});
