import type { BattingButton, ControlStyle } from './battingInput';

export const BATTING_LAYOUT_KEY = 'crease.battingLayout.v1';
export const MIN_CONTROL_SIZE = 56;
export const MAX_CONTROL_SIZE = 128;
export type LayoutControl = BattingButton | 'aim' | 'move';
export const CONTROL_LABELS: Record<LayoutControl, string> = {
  aim: 'Direction joystick', move: 'Move', front: 'Front Foot', back: 'Back Foot', advance: 'Advance',
  leave: 'Leave', loft: 'Loft', run: 'Run', stop: 'Stop',
};
export const CONTROL_SIZES: Record<LayoutControl, number> = {
  aim: 128, move: 128, front: 98, back: 98, advance: 90, leave: 70, loft: 76, run: 112, stop: 82, // Sai: a little bigger (x1.25)
};

const EASY_LABELS: Partial<Record<LayoutControl, string>> = { front: 'Hit', back: 'Defend' };
const EASY_SIZES: Partial<Record<LayoutControl, number>> = { front: 116, back: 84, advance: 72, loft: 78 };
export const controlLabel = (id: LayoutControl, style: ControlStyle): string => (style === 'easy' && EASY_LABELS[id]) || CONTROL_LABELS[id];
export const controlSize = (id: LayoutControl, style: ControlStyle): number => (style === 'easy' && EASY_SIZES[id]) || CONTROL_SIZES[id];

export const CONTROL_STYLE_KEY = 'crease.controlStyle.v1';
export function loadControlStyle(storage?: LayoutStorage): ControlStyle {
  try { return storage?.getItem(CONTROL_STYLE_KEY) === 'pro' ? 'pro' : 'easy'; } catch { return 'easy'; }
}
export function saveControlStyle(style: ControlStyle, storage?: LayoutStorage): void {
  try { storage?.setItem(CONTROL_STYLE_KEY, style); } catch { /* Keep the current in-memory style. */ }
}

export interface ControlPlacement {
  /** Fractions of the available travel after subtracting the control size. */
  x?: number;
  y?: number;
  size?: number;
}
export type BattingLayout = Partial<Record<LayoutControl, ControlPlacement>>;
type LayoutStorage = Pick<Storage, 'getItem' | 'setItem'>;

export function battingStorage(): Storage | undefined {
  try { return window.localStorage; } catch { return undefined; }
}

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));
const validNumber = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);

export function loadBattingLayout(storage?: LayoutStorage): BattingLayout {
  const layout: BattingLayout = {};
  try {
    const saved = JSON.parse(storage?.getItem(BATTING_LAYOUT_KEY) ?? 'null');
    for (const control of Object.keys(CONTROL_LABELS) as LayoutControl[]) {
      const entry = saved?.[control];
      if (!entry || typeof entry !== 'object') continue;
      const placement: ControlPlacement = {};
      if (validNumber(entry.x) && validNumber(entry.y)) {
        placement.x = clamp(entry.x, 0, 1);
        placement.y = clamp(entry.y, 0, 1);
      }
      if (validNumber(entry.size)) placement.size = clamp(entry.size, MIN_CONTROL_SIZE, MAX_CONTROL_SIZE);
      layout[control] = placement;
    }
  } catch { /* Fall back to the default anchors. */ }
  return layout;
}

export function moveControl(layout: BattingLayout, control: LayoutControl, x: number, y: number): BattingLayout {
  if (!validNumber(x) || !validNumber(y)) return layout;
  return { ...layout, [control]: { ...layout[control], x: clamp(x, 0, 1), y: clamp(y, 0, 1) } };
}

export function resizeControl(layout: BattingLayout, control: LayoutControl, size: number): BattingLayout {
  if (!validNumber(size)) return layout;
  return { ...layout, [control]: { ...layout[control], size: clamp(size, MIN_CONTROL_SIZE, MAX_CONTROL_SIZE) } };
}

export function saveBattingLayout(layout: BattingLayout, storage?: LayoutStorage): void {
  try { storage?.setItem(BATTING_LAYOUT_KEY, JSON.stringify(layout)); } catch { /* Keep the current in-memory layout. */ }
}

export function resetBattingLayout(): BattingLayout { return {}; }
