import { describe, expect, it } from 'vitest';
import {
  BATTING_LAYOUT_KEY, loadBattingLayout, moveControl, resetBattingLayout, resizeControl, saveBattingLayout,
} from '../apps/web/src/input/battingLayout';
import { calibrationOffset, TAP_BEATS, TAP_PERIOD_MS } from '../apps/web/src/input/battingCalibration';

function storage() {
  const values = new Map<string, string>();
  return { getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => { values.set(key, value); } };
}

describe('batting layout', () => {
  it('clamps moves and sizes and keeps other controls at their defaults', () => {
    const moved = moveControl({}, 'front', -0.2, 1.2);
    expect(moved).toEqual({ front: { x: 0, y: 1 } });
    const resized = resizeControl(resizeControl(moved, 'front', 40), 'aim', 180);
    expect(resized).toEqual({ front: { x: 0, y: 1, size: 56 }, aim: { size: 128 } });
    expect(moved.front?.size).toBeUndefined();
    expect(moveControl(resized, 'front', NaN, 1)).toBe(resized);
  });

  it('persists custom placements and a reset across loads', () => {
    const store = storage();
    const layout = moveControl(resizeControl({}, 'loft', 80), 'loft', 0.25, 0.75);
    saveBattingLayout(layout, store);
    expect(loadBattingLayout(store)).toEqual(layout);
    saveBattingLayout(resetBattingLayout(), store);
    expect(loadBattingLayout(store)).toEqual({});
  });

  it('recovers the valid parts of stored layouts and handles corrupt storage', () => {
    const store = storage();
    store.setItem(BATTING_LAYOUT_KEY, '{"front":{"x":4,"y":0.7,"size":44},"aim":{"x":0.1,"y":"x","size":100},"unknown":{}}');
    expect(loadBattingLayout(store)).toEqual({ front: { x: 1, y: 0.7, size: 56 }, aim: { size: 100 } });
    store.setItem(BATTING_LAYOUT_KEY, '{');
    expect(loadBattingLayout(store)).toEqual({});
  });
});

describe('eight-beat timing calibration', () => {
  const start = 1200;
  const beat = (i: number) => start + i * TAP_PERIOD_MS;

  it('averages the two middle deltas and corrects for the direction of the delay', () => {
    expect(calibrationOffset(start, [15, 105, 20, 25, 40, 41, 200, -10].map((delta, i) => beat(i) + delta))).toBe(-32);
    expect(calibrationOffset(start, Array.from({ length: TAP_BEATS }, (_, i) => beat(i) - 45))).toBe(45);
  });

  it('uses distinct beats and ignores extra taps and out-of-window samples', () => {
    const incomplete = Array.from({ length: TAP_BEATS - 1 }, (_, i) => beat(i) + 20);
    expect(calibrationOffset(start, [...incomplete, beat(0) + 5, beat(7) - 310, NaN])).toBeNull();
    expect(calibrationOffset(start, [...incomplete, beat(0) + 5, beat(7) + 20])).toBe(-20);
  });
});
