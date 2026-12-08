/**
 * Round 3 batting: directional keyboard batting (like the best cricket games: aim anywhere, choose ground or lofted,
 * then time it). Arrow keys held while you swing: left / right aim through the screen's left / right side (off or
 * leg depending on the batting hand), up lofts, down keeps it on the ground (down alone = a defensive block).
 * No arrow held: the selected preset shot (keys 1-6) as before.
 */
import type { SwingShape } from '../../../packages/cricket';

export interface AimKeys { left: boolean; right: boolean; up: boolean; down: boolean }
export const NO_AIM: AimKeys = { left: false, right: false, up: false, down: false };

/** `hand` 1 right-handed, -1 left. Screen right is the off side for a right-hander (the camera is behind the batter). */
export function aimShape(k: AimKeys, hand: 1 | -1): SwingShape | undefined {
  if (!k.left && !k.right && !k.up && !k.down) return undefined;
  if (k.down && !k.left && !k.right && !k.up) return { angleDeg: 0, elevDeg: -4, speed: 2.5 };
  const screen = (k.right ? 1 : 0) - (k.left ? 1 : 0); // -1 left, +1 right
  const angleDeg = screen * hand * 55; // + = off side
  if (k.up) return { angleDeg, elevDeg: 24, speed: 26 };
  return { angleDeg, elevDeg: k.down ? 0 : 4, speed: k.down ? 17 : 22 };
}

export function aimLabel(k: AimKeys, hand: 1 | -1): string | null {
  const s = aimShape(k, hand);
  if (!s) return null;
  if (s.speed < 5) return 'Block';
  const dir = s.angleDeg > 20 ? 'off side' : s.angleDeg < -20 ? 'leg side' : 'straight';
  return `${s.elevDeg > 15 ? 'Lofted' : s.elevDeg <= 0 ? 'Along the ground' : 'Drive'} · ${dir}`;
}
