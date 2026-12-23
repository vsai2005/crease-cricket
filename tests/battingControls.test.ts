import { describe, expect, it } from 'vitest';
import {
  BATTING_LAYOUT_KEY, loadBattingLayout, moveControl, resetBattingLayout, resizeControl, saveBattingLayout,
} from '../apps/web/src/input/battingLayout';
import { calibrationOffset, INPUT_OFFSET_KEY, LEARN, learnOffset, loadInputOffset, TAP_BEATS, TAP_PERIOD_MS, TOUCH_DELAY_MS } from '../apps/web/src/input/battingCalibration';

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

describe('getting used to the player', () => {
  /** A player who is `habit` ms late on this screen and `spread` ms out from shot to shot. */
  const play = (habit: number, spread: number, shots: number, offset = -TOUCH_DELAY_MS) => {
    let seed = 11; const dice = () => { seed = seed * 16807 % 2147483647; return seed / 2147483647; }, all: number[] = [];
    for (let i = 0; i < shots; i++) { const error = habit + offset + spread * Math.sqrt(-2 * Math.log(dice())) * Math.cos(6.2832 * dice()); offset = learnOffset(error, offset, i); all.push(offset); }
    return all;
  };
  it('takes off what is the same from shot to shot', () => {
    expect(play(90, 0, 14).at(-1)!).toBeLessThan(-80);
    expect(play(0, 0, 14).at(-1)!).toBeGreaterThan(-10);
    for (const habit of [0, 60, 90]) for (const o of play(habit, 45, 200).slice(20)) expect(Math.abs(o + habit)).toBeLessThan(45); // it does not wander off with the luck of a few shots
  });
  it('stays within reason, keeps what was set by hand, and ignores a swing at nothing', () => {
    expect(play(400, 0, 60).at(-1)!).toBeGreaterThanOrEqual(LEARN.late);
    expect(learnOffset(150, -200, 0)).toBe(-200);
    expect(learnOffset(-400, -45, 0)).toBe(-45); expect(learnOffset(NaN, -45, 0)).toBe(-45);
  });
  it('begins with the delay of a usual touch screen, until something is saved', () => {
    const store = storage(); expect(loadInputOffset(true, store)).toBe(-TOUCH_DELAY_MS); expect(loadInputOffset(false, store)).toBe(0);
    store.setItem(INPUT_OFFSET_KEY, '0'); expect(loadInputOffset(true, store)).toBe(0);
    store.setItem(INPUT_OFFSET_KEY, '-900'); expect(loadInputOffset(true, store)).toBe(-250);
  });
});
