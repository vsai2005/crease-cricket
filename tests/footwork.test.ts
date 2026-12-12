import { describe, expect, it } from 'vitest';
import { CricketGame, CHARGE_M } from '../packages/cricket';

const toRelease = (g: CricketGame) => { let s = g.getSnapshot(); while (s.phase === 'bowling' && s.releaseTime !== undefined && s.time < s.releaseTime + 0.05) { g.update(1 / 120); s = g.getSnapshot(); } };
const finish = (g: CricketGame) => { for (let i = 0; i < 120 * 30 && !g.getSnapshot().lastResult; i++) g.update(1 / 120); return g.getSnapshot().lastResult; };

describe('footwork: charging down the pitch (round 3)', () => {
  it('a charge that misses a spinner is out: stumped by the keeper standing up, or bowled when it turns onto the stumps', () => {
    let stumped = 0, charged = 0, bowled = 0;
    for (let k = 0; k < 20; k++) {
      const g = new CricketGame({ seed: 12000 + k, difficulty: 'club', bowler: 'offspin' });
      g.requestDelivery({ length: 'good', line: 'off' }); g.start(); toRelease(g);
      if (g.charge()) charged++;
      const d = finish(g)?.dismissal; if (d === 'stumped') stumped++; if (d === 'bowled') bowled++;
    }
    expect(charged).toBe(20);
    // Physics V4 (more grip and 20-25 rev/s spin) turns more of them onto the stumps: measured 6 stumped + 14 bowled
    // of 20 (was 11 + 9).
    expect(stumped + bowled).toBeGreaterThanOrEqual(18);
    expect(stumped).toBeGreaterThanOrEqual(5);
  });
  it('a charge brings the contact earlier, so the swing must come earlier; well timed it is hit', () => {
    const g = new CricketGame({ seed: 12000, difficulty: 'club', bowler: 'offspin' });
    g.requestDelivery({ length: 'good', line: 'off' }); g.start(); toRelease(g);
    const before = g.getSnapshot().contactTime;
    expect(g.charge()).toBe(true);
    const after = g.getSnapshot().contactTime;
    expect(before - after).toBeGreaterThan(0.03); expect(before - after).toBeLessThan(CHARGE_M / 15);
    let s = g.getSnapshot(); while (s.time < after - 1e-9) { g.update(Math.min(1 / 240, after - s.time)); s = g.getSnapshot(); }
    expect(g.swing('straight', 0.8, 0, { angleDeg: 0, elevDeg: 6, speed: 22 })).toBe(true);
    expect(finish(g)?.dismissal).not.toBe('stumped');
    expect(g.getSnapshot().contactQuality).not.toBeNull();
  });
  it('cannot charge once the ball has pitched', () => {
    const g = new CricketGame({ seed: 12000, difficulty: 'club', bowler: 'offspin' });
    g.requestDelivery({ length: 'good', line: 'off' }); g.start();
    let s = g.getSnapshot(); while (s.phase === 'bowling' && (g as unknown as { world: { ball: { bounces: number } } }).world.ball.bounces === 0) { g.update(1 / 120); s = g.getSnapshot(); }
    expect(g.charge()).toBe(false);
  });
});
