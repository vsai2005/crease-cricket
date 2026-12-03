import { describe, expect, it } from 'vitest';
import { CricketGame } from '../packages/cricket';
import { adaptiveFrameAgeLimit, adaptivePoseGapMs, adaptiveTrackingTimeoutMs, MAX_FRAME_AGE_MS, MAX_POSE_GAP_MS } from '../packages/motion-core';

function advanceTo(game: CricketGame, time: number): void {
  let remaining = time - game.getSnapshot().time;
  while (remaining > 1e-9) { const dt = Math.min(1 / 120, remaining); game.update(dt); remaining -= dt; }
}

describe('device-adaptive pose timing', () => {
  it('keeps the strict limits on fast devices', () => {
    const fast = Array(20).fill(60);
    expect(adaptiveFrameAgeLimit(fast)).toBe(MAX_FRAME_AGE_MS);
    expect(adaptivePoseGapMs(fast)).toBe(MAX_POSE_GAP_MS);
    expect(adaptiveTrackingTimeoutMs(fast, 350)).toBe(350);
  });
  it('accepts a slow but steady device (median ~400 ms) and still rejects outliers', () => {
    const slow = [380, 390, 400, 410, 420, 400, 395, 405, 415, 400];
    const limit = adaptiveFrameAgeLimit(slow);
    expect(limit).toBeGreaterThan(420);
    expect(limit).toBeLessThan(900);
    expect(adaptivePoseGapMs(slow)).toBeGreaterThan(420);
    expect(adaptiveTrackingTimeoutMs(slow, 350)).toBeGreaterThan(420);
  });
  it('never exceeds the hard ceilings', () => {
    const awful = Array(20).fill(5000);
    expect(adaptiveFrameAgeLimit(awful)).toBe(1000);
    expect(adaptivePoseGapMs(awful)).toBe(900);
    expect(adaptiveTrackingTimeoutMs(awful, 350)).toBe(1200);
  });
  it('is permissive until enough samples exist, so the first frames are not all thrown away', () => {
    expect(adaptiveFrameAgeLimit([800])).toBe(1000);
  });
});

describe('camera latency compensation', () => {
  it('dates a lagged swing back so its timing error matches an on-time swing', () => {
    const a = new CricketGame({ seed: 7, difficulty: 'club', target: 18, legacyDeliveries: true });
    const b = new CricketGame({ seed: 7, difficulty: 'club', target: 18, legacyDeliveries: true });
    a.start(); b.start();
    const contact = a.getSnapshot().contactTime;
    advanceTo(a, contact);
    expect(a.swing('straight', 0.8)).toBe(true);
    advanceTo(b, contact + 0.1);
    expect(b.swing('straight', 0.8, 0.1)).toBe(true);
    expect(b.getSnapshot().timingError!).toBeCloseTo(a.getSnapshot().timingError!, 2);
  });
  it('caps compensation and ignores invalid lag', () => {
    const g = new CricketGame({ seed: 7, difficulty: 'club', target: 18 });
    g.start();
    const contact = g.getSnapshot().contactTime;
    advanceTo(g, contact);
    expect(g.swing('straight', 0.8, Number.NaN)).toBe(true);
    expect(Math.abs(g.getSnapshot().timingError!)).toBeLessThan(0.02);
  });
});
