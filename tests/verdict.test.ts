import { describe, expect, it } from 'vitest';
import { CricketGame, type GameSnapshot } from '../packages/cricket';
import { contactVerdict, missVerdict, verdictLabel } from '../packages/cricket/verdict';

/** Batting feedback comes from verified engine evidence (contact or none), never from a shot label. */
type P = { x: number; y: number; z: number };
const step = (g: CricketGame, to: number) => { let s = g.getSnapshot(); while (s.time < to - 1e-9 && (s.phase === 'bowling' || s.phase === 'flight')) { g.update(Math.min(1 / 120, to - s.time)); s = g.getSnapshot(); } return s; };
const finish = (g: CricketGame) => { for (let i = 0; i < 900 && g.getSnapshot().phase !== 'result'; i++) g.update(1 / 60); return g.getSnapshot(); };
const verdicts = (s: GameSnapshot) => (s.events ?? []).filter(e => e.type === 'verdict').map(e => e.detail);
function ballAtContact(seed: number): { t: number; ball: P } {
  const g = new CricketGame({ seed, difficulty: 'club' }); g.start();
  const t = g.getSnapshot().contactTime; const s = step(g, t);
  return { t, ball: { ...s.ball } };
}
const live = (seed: number) => { const g = new CricketGame({ seed, difficulty: 'club', batControl: 'live' }); g.start(); return g; };
const batThrough = (p: P, off: P = { x: 0, y: 0, z: 0 }) => ({ grip: { x: p.x + off.x, y: p.y + 0.55 + off.y, z: p.z + off.z }, tip: { x: p.x + off.x, y: p.y - 0.3 + off.y, z: p.z + off.z } });

describe('batting verdict rules', () => {
  const w = { early: 0.15, late: 0.09 };
  it('classifies contacts by region, bat speed and timing', () => {
    expect(contactVerdict({ quality: 'perfect', timing: 0.005, ...w, region: 'sweet-spot', batSpeed: 20, exitSpeed: 30 }).kind).toBe('perfect');
    expect(contactVerdict({ quality: 'good', timing: 0.02, ...w, region: 'upper-blade', batSpeed: 20, exitSpeed: 30 }).kind).toBe('clean');
    expect(contactVerdict({ quality: 'edge', timing: 0, ...w, region: 'outside-edge', batSpeed: 20, exitSpeed: 20 }).kind).toBe('edge');
    expect(contactVerdict({ quality: 'good', timing: 0, ...w, region: 'sweet-spot', batSpeed: 2, exitSpeed: 8 }).kind).toBe('defended');
    expect(contactVerdict({ quality: 'good', timing: -0.13, ...w, region: 'sweet-spot', batSpeed: 20, exitSpeed: 30 }).kind).toBe('early');
    expect(contactVerdict({ quality: 'good', timing: 0.08, ...w, region: 'sweet-spot', batSpeed: 20, exitSpeed: 30 }).kind).toBe('late');
    expect(contactVerdict({ quality: 'good', timing: 0, ...w, classicShot: 'defend' }).kind).toBe('defended');
  });
  it('never calls lost tracking a miss, and a leave is not a miss', () => {
    expect(missVerdict({ trackingCovered: false, attempted: true }).kind).toBe('tracking-lost');
    expect(missVerdict({ trackingCovered: true, attempted: true }).kind).toBe('miss');
    expect(missVerdict({ trackingCovered: true, attempted: false }).kind).toBe('left');
  });
});

describe('engine verdict events', () => {
  it('classic: a well-timed swing gives one contact verdict; no swing is a leave', () => {
    const hit = new CricketGame({ seed: 3, difficulty: 'club' }); hit.start();
    const t = hit.getSnapshot().contactTime; step(hit, t - 0.005); hit.swing('straight', 0.8);
    const sh = finish(hit);
    expect(verdicts(sh)).toHaveLength(1);
    // Contact verdict from the physical contact (this ball is met low, on the toe: an edge, though the timing is perfect).
    expect(['perfect', 'clean', 'edge']).toContain(sh.verdict!.kind);
    expect(sh.liveContact ?? sh.launchVelocity).toBeTruthy();
    const leave = new CricketGame({ seed: 3, difficulty: 'club' }); leave.start();
    expect(verdicts(finish(leave))).toEqual(['left']);
  });
  it('classic: a swing too late to reach the ball is a late miss, not a leave, and is not a stroke for the rules', () => {
    const g = new CricketGame({ seed: 3, difficulty: 'club' }); g.start();
    const s0 = g.getSnapshot(); step(g, s0.contactTime + 0.07); expect(g.getSnapshot().phase).toBe("bowling");
    expect(g.swing('straight', 0.8)).toBe(false);
    const s = finish(g);
    expect(verdicts(s)).toEqual(['miss']);
    expect(s.verdict!.timing).toBeGreaterThan(0);
  });
  it('classic: a well-timed stroke that cannot reach the ball is a plain miss, not "early" or "late"', () => {
    let found = 0;
    for (let seed = 1; seed <= 60 && found < 3; seed++) {
      const g = new CricketGame({ seed, difficulty: 'club' }); g.start();
      step(g, g.getSnapshot().contactTime - 0.003);
      g.swing('sweep', 0.8); // sweep reaches only balls below 0.89 m: bouncers and most short balls are out of reach
      const s = finish(g);
      if (s.verdict?.kind !== 'miss') continue;
      found++;
      expect(s.verdict.timing, `seed ${seed}`).toBeNull();
      expect(verdictLabel(s.verdict)).toBe('Swing and miss');
    }
    expect(found).toBeGreaterThan(0);
  }, 30000);
  it('live: a still bat in the line is a defensive block from real contact', () => {
    const { t, ball } = ballAtContact(3); const g = live(3);
    for (let tt = t - 0.3; tt <= t + 0.1; tt += 1 / 30) { step(g, tt); const b = batThrough(ball); g.batSample(b.grip, b.tip); }
    const s = finish(g);
    expect(s.liveContact).toBeTruthy();
    expect(verdicts(s)).toEqual(['defended']);
  });
  it('live: a fast swing that passes 60 cm wide is a swing and miss, a still bat away from the line is a leave', () => {
    const { t, ball } = ballAtContact(4);
    const swing = live(4);
    for (let k = 0; k <= 15; k++) { const tt = t - 0.3 + k / 30; step(swing, tt); const b = batThrough(ball, { x: -0.6, y: 0, z: -1.5 + k * 0.2 }); swing.batSample(b.grip, b.tip); }
    const sm = finish(swing);
    expect(sm.liveContact).toBeNull();
    expect(verdicts(sm)).toEqual(['miss']);
    const still = live(4);
    for (let k = 0; k <= 15; k++) { const tt = t - 0.3 + k / 30; step(still, tt); const b = batThrough(ball, { x: -0.6, y: 0, z: 0 }); still.batSample(b.grip, b.tip); }
    expect(verdicts(finish(still))).toEqual(['left']);
  });
  it('live: a camera miss is explained by how far and which way the MEASURED bat missed', () => {
    const { t, ball } = ballAtContact(4);
    const swing = live(4);
    // Measured bat sweeps across 14 cm to the leg side of the ball's line, arriving just after the ball (late).
    for (let k = 0; k <= 15; k++) { const tt = t - 0.3 + k / 30; step(swing, tt); const b = batThrough(ball, { x: -0.2, y: 0, z: -1.5 + k * 0.2 }); swing.batSample(b.grip, b.tip); }
    const s = finish(swing);
    expect(s.verdict?.kind).toBe('miss');
    expect(s.verdict?.missBy).toBeGreaterThan(0.05); expect(s.verdict?.missBy).toBeLessThan(0.25);
    expect(verdictLabel(s.verdict!)).toMatch(/^Swing and miss · (early|late) by \d+ cm$/);
  });
  it('live: untrusted / lost bat around the arrival is tracking lost, not a miss', () => {
    const { t, ball } = ballAtContact(4); const g = live(4);
    for (let k = 0; k <= 15; k++) { const tt = t - 0.3 + k / 30; step(g, tt); const b = batThrough(ball, { x: -0.6, y: 0, z: 0 }); if (k < 5) g.batSample(b.grip, b.tip); else g.batLost(); }
    const s = finish(g);
    expect(verdicts(s)).toEqual(['tracking-lost']);
  });
  it('live: a late-arriving (latency compensated) contact is not preceded by a miss verdict', () => {
    const { t, ball } = ballAtContact(3); const g = live(3);
    for (let k = 0; k <= 15; k++) { const tt = t - 0.3 + k / 30; step(g, tt); const b = batThrough(ball, { x: -0.7 * Math.min(1, Math.max(0, (12 - k) / 3)), y: 0, z: 0 }) /* moves onto the line over 3 frames (~7 m/s): physical, not a teleport */; g.batSample(b.grip, b.tip, 0.12); }
    const s = finish(g);
    expect(s.liveContact).toBeTruthy();
    expect(verdicts(s)).toHaveLength(1);
    expect(verdicts(s)[0]).not.toBe('miss');
  });
});
