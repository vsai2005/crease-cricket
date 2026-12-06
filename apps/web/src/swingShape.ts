/**
 * Physics V2 (docs/PHYSICS_V2.md): turn what the sensors measured into a SwingShape the impact model uses, so the
 * player's own swing decides direction, lift and power. Beginner / Easy then nudge it toward playable shots.
 */
import type { SwingShape } from '../../../packages/cricket';
import type { NaturalSwingEvent } from '../../../packages/bat-tracking/swing';
import type { Vec3 } from '../../../packages/phone-link/protocol';

const clamp = (x: number, a: number, b: number) => Math.min(b, Math.max(a, x));
const R2D = 180 / Math.PI;

/** Camera swing: sideways hand travel sets the direction, the rise sets the lift, peak hand speed the bat speed. */
export function cameraShape(e: Pick<NaturalSwingEvent, 'shot' | 'peakSpeed' | 'delta'>): SwingShape {
  const dx = Number.isFinite(e.delta.x) ? e.delta.x : 0, dy = Number.isFinite(e.delta.y) ? e.delta.y : 0;
  // + = off side (cut / cover), - = leg side (pull / hook / sweep): handedness-relative body coordinates.
  let angleDeg = dx >= 0 ? clamp(dx * 60, 0, 75) : clamp(dx * 85, -125, 0);
  if (e.shot === 'sweep' || e.shot === 'reverse-sweep') angleDeg = e.shot === 'sweep' ? -135 : 90;
  if (e.shot === 'late-cut') angleDeg = 100;
  const elevDeg = e.shot === 'loft' || e.shot === 'scoop' ? 22 : e.shot === 'defend' ? -4 : e.shot === 'pull' || e.shot === 'hook' ? 10 : e.shot === 'sweep' ? 2 : clamp(4 + dy * 6, -4, 12);
  const speed = e.shot === 'defend' ? 2 : clamp(5 + (Number.isFinite(e.peakSpeed) ? e.peakSpeed : 4) * 2.4, 8, 30);
  return { angleDeg, elevDeg, speed };
}

/**
 * Phone swing: `tipVel` is the bat's velocity at the sweet spot in game coordinates (x right, y up, z toward the
 * camera; the bowler is at -z) around the gyro peak. `hand` 1 right-handed, -1 left.
 */
export function phoneShape(tipVel: Vec3, hand: 1 | -1): SwingShape {
  const h = Math.hypot(tipVel.x, tipVel.z), speed = Math.hypot(tipVel.x, tipVel.y, tipVel.z);
  const angleDeg = h > 1e-6 ? Math.atan2(tipVel.x * hand, -tipVel.z) * R2D : 0;
  const elevDeg = Math.atan2(tipVel.y, Math.max(1e-6, h)) * R2D;
  return { angleDeg: clamp(angleDeg, -170, 120), elevDeg: clamp(elevDeg, -20, 45), speed: clamp(speed, 0, 36) };
}

/**
 * Assist: Beginner pulls the direction into the field in front of square, caps the lift and gives every swing enough
 * pace to reach the field; Easy does half of that. Natural: unchanged.
 */
export function guideShape(s: SwingShape, level: 'beginner' | 'easy' | 'natural'): SwingShape {
  if (level === 'natural') return s;
  const g = level === 'beginner' ? 0.55 : 0.3;
  const angleDeg = s.angleDeg * (1 - g) + clamp(s.angleDeg, -70, 60) * g;
  // Lift is guided harder than direction: high swings are what get caught (shot lab: 12/14 Beginner catches had
  // 15-24 deg of lift), so Beginner keeps most shots along the ground or just over the infield.
  // Realism loop 5: Easy lost a wicket ~1 ball in 7 (caught 8 %); its lift guidance is now stronger too.
  const gE = level === 'beginner' ? 0.8 : 0.55;
  const elevDeg = s.elevDeg * (1 - gE) + clamp(s.elevDeg, -2, level === 'beginner' ? 12 : 18) * gE;
  const speed = s.speed < 5 ? s.speed : Math.max(s.speed, level === 'beginner' ? 15 : 11); // a block stays a block
  return { angleDeg, elevDeg, speed };
}
