import { describe, expect, it } from 'vitest';
import { beatTimes, estimateOffset, loadOffset, saveOffset, BEAT_MS, LEAD_IN } from '../apps/web/src/swingCalibration';

describe('swing timing calibration', () => {
  const beats = beatTimes(1000);
  it('schedules the swing beats after the lead-in', () => {
    expect(beats[0]).toBe(1000 + LEAD_IN * BEAT_MS);
    expect(beats).toHaveLength(5);
  });
  it('the median late offset, robust to one wild swing', () => {
    expect(estimateOffset(beats, beats.map((b, i) => b + [110, 130, 120, 400, 125][i]))).toBe(125);
  });
  it('needs at least three swings near the beats', () => {
    expect(estimateOffset(beats, [beats[0] + 100, beats[1] + 120])).toBeNull();
    expect(estimateOffset(beats, [beats[0] - 2000, beats[0] - 1500, beats[4] + 1500])).toBeNull(); // nowhere near a beat
  });
  it('stores and clamps the offset', () => {
    const m = new Map<string, string>();
    const store = { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) };
    expect(loadOffset(store)).toBe(0);
    saveOffset(140, store); expect(loadOffset(store)).toBe(140);
    saveOffset(9999, store); expect(loadOffset(store)).toBe(350);
  });
});
