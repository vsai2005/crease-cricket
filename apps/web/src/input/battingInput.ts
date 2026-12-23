import { battingDirection, canLeave, type BattingDirection, type BattingFoot, type BattingFormat } from '../../../../packages/cricket/manualStroke';
import type { Handedness } from '../../../../packages/cricket/shots';

export const BINDINGS_KEY = 'crease.battingBindings.v1';
export const DEFAULT_BINDINGS = {
  up: 'ArrowUp', down: 'ArrowDown', left: 'ArrowLeft', right: 'ArrowRight',
  moveLeft: 'KeyQ', moveRight: 'KeyE',
  front: 'KeyW', back: 'KeyS', advance: 'KeyA', leave: 'KeyL', loft: 'ShiftLeft', run: 'KeyR', stop: 'Space',
} as const;
type Binding = keyof typeof DEFAULT_BINDINGS;
export type BattingBindings = Record<Binding, string>;
export type BattingButton = Exclude<Binding, 'up' | 'down' | 'left' | 'right' | 'moveLeft' | 'moveRight'>;
type BindingStorage = Pick<Storage, 'getItem' | 'setItem'>;

/** Easy: one Hit button that picks the foot, and Defend. Pro: the player picks front or back foot. */
export type ControlStyle = 'easy' | 'pro';

export interface BattingIntent {
  direction: BattingDirection;
  foot: BattingFoot;
  advance: boolean;
  leave: boolean;
  loft: boolean;
  /** Block it, along the ground, whatever the aim. */
  defend?: boolean;
  /** Milliseconds on the performance clock. */
  pressTime: number;
}

export type BattingAction = { type: 'bat'; intent: BattingIntent } | { type: 'run' | 'stop'; pressTime: number };

const directionKeys = ['up', 'down', 'left', 'right'] as const;
/** Keys that count for as long as they are held. */
const heldKeys = [...directionKeys, 'moveLeft', 'moveRight'] as const;
const bindingNames = Object.keys(DEFAULT_BINDINGS) as Binding[];
const normalizedCode = (code: string) => code === 'ShiftRight' ? 'ShiftLeft' : code;
const reservedCodes = new Set(['Escape', 'Tab', 'Unidentified', 'ControlLeft', 'ControlRight', 'AltLeft', 'AltRight', 'MetaLeft', 'MetaRight']);
const bindable = (code: unknown): code is string => typeof code === 'string' && /^[A-Za-z][A-Za-z0-9]{0,31}$/.test(code) && !reservedCodes.has(code);

export function loadBattingBindings(storage?: BindingStorage): BattingBindings {
  try {
    const saved = JSON.parse(storage?.getItem(BINDINGS_KEY) ?? 'null');
    // Keys saved before moving had its own: those two take their usual keys, or another free one.
    if (saved && bindingNames.every(key => bindable(saved[key]) || saved[key] === undefined && key.startsWith('move'))) {
      const bindings = { ...DEFAULT_BINDINGS } as BattingBindings, taken = new Set(bindingNames.map(key => saved[key]).filter(bindable).map(normalizedCode));
      for (const key of bindingNames) bindings[key] = saved[key] ? normalizedCode(saved[key]) : [DEFAULT_BINDINGS[key], 'KeyZ', 'KeyX', 'KeyC'].find(code => !taken.has(code))!;
      if (new Set(Object.values(bindings)).size === bindingNames.length) return bindings;
    }
  } catch { /* Storage is optional. */ }
  return { ...DEFAULT_BINDINGS };
}

export const GAMEPAD_DEADZONE = 0.2;
export const SWIPE_MIN_PX = 18;
type Vector = { x: number; y: number };
export const CENTRE: Vector = { x: 0, y: 0 };
const isCentred = ({ x, y }: Vector) => x === 0 && y === 0;

export function stickDirection(x: number, y: number): Vector {
  const length = Math.hypot(x, y);
  if (!Number.isFinite(length) || length <= GAMEPAD_DEADZONE) return CENTRE;
  const scale = (Math.min(length, 1) - GAMEPAD_DEADZONE) / ((1 - GAMEPAD_DEADZONE) * length);
  return { x: x * scale, y: -y * scale };
}

/** Swipe length up the screen (CSS px) that lofts a swipe shot. */
export const SWIPE_LOFT_PX = 110;
export function swipeDirection(dx: number, dy: number): Vector | null {
  return Math.hypot(dx, dy) >= SWIPE_MIN_PX ? { x: dx, y: -dy } : null;
}

// Labels use the standard gamepad mapping with Xbox-style glyphs.
const padButtons = {
  // Apply loft before a shot when the same poll sees both presses.
  loft: [5, 'RB'],
  front: [0, 'Ⓐ'], back: [1, 'Ⓑ'], advance: [2, 'Ⓧ'], leave: [3, 'Ⓨ'],
  run: [7, 'RT'], stop: [6, 'LT'],
} as const satisfies Record<BattingButton, readonly [number, string]>;
export const gamepadHint = (button: BattingButton): string => padButtons[button][1];
type Pad = Pick<Gamepad, 'mapping' | 'axes' | 'buttons' | 'index'>;

/** Input state independent of event listeners. Pointer surfaces and touch buttons use the same methods as keyboard/pad. */
export class BattingInput {
  private bindings: BattingBindings;
  private keys = new Set<string>();
  private pointer = CENTRE;
  private stick = CENTRE;
  private touchMove = 0;
  private padMove = 0;
  private padIndex: number | null = null;
  private heldPad = new Set<number>();
  loft = false;
  hand: Handedness = 'right';
  format: BattingFormat = 'open';
  style: ControlStyle = 'pro';
  lastDevice: 'keyboard' | 'pointer' | 'gamepad' = 'keyboard';

  constructor(private readonly emit: (action: BattingAction) => void, private readonly storage?: BindingStorage) {
    this.bindings = loadBattingBindings(storage);
  }

  get keyboardBindings(): BattingBindings { return { ...this.bindings }; }

  rebind(binding: Binding, code: string): boolean {
    if (!bindable(code)) return false;
    const next = normalizedCode(code);
    const conflict = bindingNames.find(key => this.bindings[key] === next);
    if (conflict) this.bindings[conflict] = this.bindings[binding];
    this.bindings[binding] = next;
    this.keys.clear();
    try { this.storage?.setItem(BINDINGS_KEY, JSON.stringify(this.bindings)); } catch { /* Use the in-memory bindings. */ }
    return true;
  }

  get aim(): Vector {
    const down = (key: Binding) => Number(this.keys.has(this.bindings[key]));
    const keys = { x: down('right') - down('left'), y: down('up') - down('down') };
    return directionKeys.some(key => down(key)) ? keys : isCentred(this.stick) ? this.pointer : this.stick;
  }

  get direction(): BattingDirection {
    const { x, y } = this.aim;
    return battingDirection(x, y, this.hand);
  }

  /** Moving across the crease while held: -1 the screen's left, 1 its right. */
  get move(): number {
    const keys = Number(this.keys.has(this.bindings.moveRight)) - Number(this.keys.has(this.bindings.moveLeft));
    return keys || this.touchMove || this.padMove;
  }
  setMove(way: number): void { if (way) this.lastDevice = 'pointer'; this.touchMove = Math.sign(way); }

  /** Joystick gives a vector from its centre. Call with (0, 0) to recenter. */
  setJoystick(x: number, y: number): void { this.lastDevice = 'pointer'; this.pointer = { x, y }; }

  /** Mouse drags and left-side touch swipes latch a direction between shots. */
  aimSwipe(dx: number, dy: number): boolean {
    const aim = swipeDirection(dx, dy);
    if (!aim) return false;
    this.setJoystick(aim.x, aim.y);
    return true;
  }

  /** Swipe batting (right half of a touch screen, as in the top mobile cricket games): one swipe sets the direction and
   * plays the shot, timed from the touch-down; the foot is chosen from the length (autoFoot). A long, mostly upward
   * swipe lofts this shot whatever the Loft toggle says. Returns false for a swipe too short to count. */
  swipeShot(dx: number, dy: number, pressTime: number): boolean {
    const aim = swipeDirection(dx, dy);
    if (!aim) return false;
    this.lastDevice = 'pointer';
    this.setJoystick(aim.x, aim.y);
    const loft = this.loft || (-dy >= SWIPE_LOFT_PX && -dy > Math.abs(dx) * 1.5);
    this.emit({ type: 'bat', intent: { direction: this.direction, foot: 'auto', advance: false, leave: false, loft, pressTime } });
    return true;
  }

  /** One-tap batting (a tap on the pitch area): the aimed direction, foot from the length (autoFoot). */
  autoShot(pressTime: number): void {
    this.emit({ type: 'bat', intent: { direction: this.direction, foot: 'auto', advance: false, leave: false, loft: this.loft, pressTime } });
  }

  press(button: BattingButton, pressTime: number, device: BattingInput['lastDevice'] = 'pointer'): void {
    this.lastDevice = device;
    if (button === 'loft') { this.loft = !this.loft; return; }
    if (button === 'run' || button === 'stop') { this.emit({ type: button, pressTime }); return; }
    if (button === 'leave' && !canLeave(this.format)) return;
    // Easy reuses the same two places, keys and pad buttons: Front is Hit, Back is Defend.
    if (this.style === 'easy' && button === 'front') { this.autoShot(pressTime); return; }
    if (this.style === 'easy' && button === 'back') {
      this.emit({ type: 'bat', intent: { direction: battingDirection(0, 0, this.hand), foot: 'auto', advance: false, leave: false, loft: false, defend: true, pressTime } });
      return;
    }
    this.emit({ type: 'bat', intent: {
      direction: this.direction, foot: button === 'front' || button === 'back' ? button : 'auto',
      advance: button === 'advance', leave: button === 'leave', loft: this.loft, pressTime,
    } });
  }

  keyDown(code: string, pressTime: number, repeat = false): boolean {
    const binding = bindingNames.find(key => this.bindings[key] === normalizedCode(code));
    if (!binding) return false;
    this.lastDevice = 'keyboard';
    if (heldKeys.some(key => key === binding)) this.keys.add(normalizedCode(code));
    else if (!repeat) this.press(binding as BattingButton, pressTime, 'keyboard');
    return true;
  }

  keyUp(code: string): void { this.keys.delete(normalizedCode(code)); }
  clearKeys(): void { this.keys.clear(); }
  endBall(): void { this.loft = false; }
  reset(): void { this.clearKeys(); this.pointer = this.stick = CENTRE; this.touchMove = this.padMove = 0; this.lastDevice = 'keyboard'; this.endBall(); }

  pollGamepad(pad: Pad | null, now: number, enabled = true): void {
    if (!pad || pad.mapping !== 'standard') {
      this.padIndex = null;
      this.heldPad.clear();
      this.stick = CENTRE;
      this.padMove = 0;
      return;
    }
    const pressed = (i: number) => Number(!!pad.buttons[i]?.pressed);
    const dpad = { x: pressed(15) - pressed(14), y: pressed(12) - pressed(13) };
    const nextStick = !enabled ? CENTRE : !isCentred(dpad) ? dpad : stickDirection(pad.axes[0], pad.axes[1]);
    if (!isCentred(nextStick) && (nextStick.x !== this.stick.x || nextStick.y !== this.stick.y)) this.lastDevice = 'gamepad';
    this.stick = nextStick;
    // The right stick, as in the console games.
    const across = enabled ? pad.axes[2] ?? 0 : 0;
    this.padMove = Math.abs(across) > .35 ? Math.sign(across) : 0;
    if (this.padMove) this.lastDevice = 'gamepad';
    const samePad = this.padIndex === pad.index;
    this.padIndex = pad.index;
    const held = new Set<number>();
    for (const button of Object.keys(padButtons) as BattingButton[]) {
      const [index] = padButtons[button];
      if (pressed(index)) {
        held.add(index);
        if (enabled && samePad && !this.heldPad.has(index)) this.press(button, now, 'gamepad');
      }
    }
    this.heldPad = held;
  }
}

/** Older engines can report epoch-based timestamps. Preserve the captured time on the performance clock. */
export function eventPressTime(timeStamp: number, timeOrigin: number): number {
  return timeStamp >= timeOrigin ? timeStamp - timeOrigin : timeStamp;
}
