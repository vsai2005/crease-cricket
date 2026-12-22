import { describe, expect, it } from 'vitest';
import { AdaptiveRender, DYNAMIC_SCALE, FrameScaler } from '../apps/web/src/adaptive';

const run = (s: FrameScaler, ms: number, seconds: number, t0: number) => {
  let t = t0; const changes: number[] = [];
  for (; t < t0 + seconds * 1000; t += ms) { const c = s.update(ms, t); if (c !== null) changes.push(c); }
  return { t, changes };
};

describe('dynamic render scale (Graphics V3 step 10)', () => {
  it.each([0.6, 0.7])('steps down in 0.05 steps to its %s floor under sustained overload', floor => {
    const s = new FrameScaler(1000 / 60, floor);
    const { changes } = run(s, 40, 20, 0);
    expect(changes[0]).toBe(0.95);
    expect(s.scale).toBe(floor);
    expect(Math.min(...changes)).toBe(floor);
    expect(s.stepDown()).toBe(false);
  });

  it('ignores a short spike (hysteresis) and load hitches over 250 ms', () => {
    const s = new FrameScaler(1000 / 60);
    let { t } = run(s, 16.7, 2, 0);
    ({ t } = run(s, 30, 0.4, t));
    expect(s.update(900, t)).toBeNull();
    run(s, 16.7, 3, t);
    expect(s.scale).toBe(1);
  });

  it('climbs back on a vsync-locked display (frames never shorter than the budget)', () => {
    const s = new FrameScaler(1000 / 60);
    let { t } = run(s, 40, 10, 0);
    expect(s.scale).toBe(DYNAMIC_SCALE.min);
    run(s, 16.7, 40, t);
    expect(s.scale).toBe(1);
  });

  it('keeps the picture sharp when the processor, not the graphics chip, makes frames late', () => {
    const s = new FrameScaler(1000 / 30);
    for (let t = 0; t < 20_000; t += 55) expect(s.update(55, t, 45)).toBeNull();
    expect(s.scale).toBe(1);
    for (let t = 20_000; t < 40_000; t += 55) s.update(55, t, 4);
    expect(s.scale).toBe(DYNAMIC_SCALE.min);
  });

  it('backs off when each step up overshoots (no oscillation)', () => {
    const s = new FrameScaler(1000 / 60);
    // Fits at 0.8, too slow at 0.85.
    let t = 0, ups = 0;
    for (; t < 120_000; t += 16.7) {
      const ms = s.scale > 0.8 ? 22 : 16.7;
      const prev = s.scale, c = s.update(ms, t);
      if (c !== null && c > prev) ups++;
    }
    expect(ups).toBeLessThan(8);
  });

  it('is tried before a camera-play tier drop', () => {
    const a = new AdaptiveRender(), s = new FrameScaler();
    a.beforeDrop = () => s.stepDown();
    const bad = { posesPerSec: 8, ageP95Ms: 250 };
    let drops = 0;
    for (let t = 0; t < 45_000; t += 1000) if (a.update(bad, t)) drops++;
    expect(s.scale).toBe(DYNAMIC_SCALE.min);
    expect(drops).toBeGreaterThan(0); // only after the scale reached its floor
    const first = new AdaptiveRender(), s2 = new FrameScaler();
    first.beforeDrop = () => s2.stepDown();
    for (let t = 0; t <= 3000; t += 1000) expect(first.update(bad, t)).toBeNull();
    expect(s2.scale).toBe(0.95);
  });
});
