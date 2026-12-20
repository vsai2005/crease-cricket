import type { FielderView } from '../../../../packages/cricket';

/** Where the striker stands (m), the centre of the map. */
const STRIKER_Z = 9.5;
/** Distance (m) drawn at the rim. */
const RIM = 78;
/** A fielder this close (degrees) to the aimed line is in the way. */
const COVERED_DEGREES = 11;

export interface MapDot { x: number; y: number }

/** Fielders as seen from the striker: x to screen right, y up towards the bowler, both -1 to 1. Where each will wait. */
export function fieldMap(fielders: readonly Pick<FielderView, 'role' | 'targetX' | 'targetZ'>[]): MapDot[] {
  return fielders.filter(f => f.role === 'fielder').map(f => {
    const dx = f.targetX, dy = STRIKER_Z - f.targetZ, distance = Math.hypot(dx, dy) || 1;
    // Square root spacing, so the close men and the ring do not pile up in the middle.
    const radius = Math.sqrt(Math.min(1, distance / RIM)) / distance;
    return { x: Math.round(dx * radius * 100) / 100, y: Math.round(dy * radius * 100) / 100 };
  });
}

/** Whether a fielder stands on the aimed line. */
export function aimCovered(dots: readonly MapDot[], aim: MapDot): boolean {
  if (aim.x === 0 && aim.y === 0) return false;
  return dots.some(dot => {
    const gap = Math.atan2(dot.x, dot.y) - Math.atan2(aim.x, aim.y);
    return Math.abs(Math.atan2(Math.sin(gap), Math.cos(gap))) * 180 / Math.PI < COVERED_DEGREES;
  });
}
