import { describe, expect, it } from 'vitest';
import { BattingInput, BINDINGS_KEY, DEFAULT_BINDINGS, eventPressTime, stickDirection, type BattingAction } from '../apps/web/src/input/battingInput';
import { EngineClock } from '../apps/web/src/engineClock';

function controls() {
  const actions: BattingAction[] = [];
  const values = new Map<string, string>();
  const storage = { getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => { values.set(key, value); } };
  const input = new BattingInput(action => actions.push(action), storage);
  return { input, actions, storage };
}

describe('manual batting input', () => {
  it('sets aim, emits all default button actions once, and keeps the event timestamp', () => {
    const { input, actions } = controls();
    expect(input.keyboardBindings).toEqual(DEFAULT_BINDINGS);
    input.keyDown('ArrowRight', 10);
    input.keyDown('ShiftRight', 11);
    input.keyDown('KeyW', 12);
    input.keyDown('KeyW', 13, true);
    input.keyUp('ArrowRight');
    input.endBall();
    input.keyDown('KeyS', 14);
    input.keyDown('KeyA', 15);
    input.keyDown('KeyL', 16);
    input.keyDown('KeyR', 17);
    input.keyDown('Space', 18);
    expect(actions).toEqual([
      { type: 'bat', intent: { direction: { angle: 90, sector: 'off' }, foot: 'front', loft: true, advance: false, leave: false, pressTime: 12 } },
      ...(['back', 'advance', 'leave'] as const).map((button, index) => ({ type: 'bat', intent: {
        direction: { angle: 0, sector: 'straight' }, foot: button === 'back' ? 'back' : 'auto',
        loft: false, advance: button === 'advance', leave: button === 'leave', pressTime: 14 + index,
      } })),
      { type: 'run', pressTime: 17 }, { type: 'stop', pressTime: 18 },
    ]);
  });

  it('swaps conflicting keyboard bindings, saves, reloads and handles invalid storage', () => {
    const { input, storage, actions } = controls();
    expect(input.rebind('front', 'KeyS')).toBe(true);
    const reloaded = new BattingInput(action => actions.push(action), storage);
    expect(reloaded.keyboardBindings.back).toBe('KeyW');
    reloaded.keyDown('KeyS', 20);
    expect(actions[0]).toMatchObject({ type: 'bat', intent: { foot: 'front' } });
    expect(reloaded.rebind('front', '')).toBe(false);
    storage.setItem(BINDINGS_KEY, '{malformed');
    expect(new BattingInput(() => {}, storage).keyboardBindings).toEqual(DEFAULT_BINDINGS);
  });

  it('supports swipe and joystick aim, handedness, and format-gated leave', () => {
    const { input, actions } = controls();
    expect(input.aimSwipe(9, 0)).toBe(false);
    expect(input.aimSwipe(-25, 25)).toBe(true);
    expect(input.direction.sector).toBe('fine-leg');
    input.hand = 'left';
    expect(input.direction.sector).toBe('back-off');
    input.setJoystick(0, 0);
    expect(input.direction.sector).toBe('straight');
    for (const format of ['t20', 'odi'] as const) {
      input.format = format;
      input.press('leave', 50);
    }
    expect(actions).toHaveLength(0);
    input.format = 'test';
    input.press('leave', 51);
    expect(actions).toMatchObject([{ type: 'bat', intent: { leave: true, pressTime: 51 } }]);
  });

  it('uses a radial 0.2 deadzone and edge-triggered standard buttons', () => {
    const { input, actions } = controls();
    const pad = { mapping: 'standard' as const, index: 0, axes: [0.2, 0], buttons: Array.from({ length: 16 }, () => ({ pressed: false, touched: false, value: 0 })) };
    expect(stickDirection(0.2, 0)).toEqual({ x: 0, y: 0 });
    expect(stickDirection(0.15, 0.15).x).toBeGreaterThan(0);
    input.pollGamepad(pad, 50);
    expect(input.direction.sector).toBe('straight');
    pad.axes = [0.8, 0];
    pad.buttons[5].pressed = pad.buttons[0].pressed = true;
    input.pollGamepad(pad, 60);
    input.pollGamepad(pad, 70);
    expect(actions).toMatchObject([{ type: 'bat', intent: { direction: { sector: 'off' }, foot: 'front', loft: true, pressTime: 60 } }]);
    pad.buttons[6].pressed = true;
    input.pollGamepad(pad, 80, false);
    input.pollGamepad(pad, 90);
    expect(actions).toHaveLength(1);
    input.pollGamepad(null, 91);
    expect(input.direction.sector).toBe('straight');
  });

  it('uses the DOM timestamp on the engine clock, including between frame callbacks', () => {
    const clock = new EngineClock();
    clock.record(100, 1);
    clock.record(120, 1.02);
    expect(eventPressTime(115, 1_000)).toBe(115);
    expect(clock.pressAt(eventPressTime(1_115, 1_000), 0.25)).toBeCloseTo(1.015);
    expect(clock.pressAt(138, 0.25)).toBeCloseTo(1.038);
    expect(clock.pressAt(600, 0.25)).toBeCloseTo(1.27);
  });
});
