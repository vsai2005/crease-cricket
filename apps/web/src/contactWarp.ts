/**
 * Physics V2 step 1: contact that looks real. Camera / phone tracking cannot put the drawn bat exactly on a 75 mm ball
 * at the right millisecond, so (like tennis / baseball / cricket games: decide the hit, then bend the swing to meet
 * it) the drawn bat is warped: in the last moments before a committed hit its sweet spot is pulled onto the ball, it
 * holds on the contact point for a moment, then glides back to the player's real bat. The batter's hands follow the
 * drawn bat (IK), so the whole stroke meets the ball. Physics is unchanged: only what is drawn moves.
 */
import { BAT_GEOMETRY } from '../../../packages/cricket/livebat';
export type P = { x: number; y: number; z: number };
export interface WarpInput {
  /** Engine time now (s). */
  time: number;
  /** Ball position now. */
  ball: P;
  /** Engine time of a committed (not yet struck) impact, or null. */
  pendingImpact: number | null;
  /** The last contact this delivery: engine time and point. */
  lastHit: { t: number; point: P; edge?: boolean } | null;
}
/** Seconds: blend-in before the impact, hold on the contact point, glide back. Sweet spot fraction of grip -> tip. */
export const WARP = { maxReach: .42, lead: 0.18, hold: 0.06, release: 0.28, sweet: BAT_GEOMETRY.sweetCentre / BAT_GEOMETRY.toe } as const;
const smooth = (x: number) => { const t = Math.min(1, Math.max(0, x)); return t * t * (3 - 2 * t); };

export function warpWeight(w: WarpInput): { weight: number; target: P | null } {
  let weight = 0, target: P | null = null;
  if (w.pendingImpact !== null && w.time <= w.pendingImpact && w.pendingImpact - w.time <= WARP.lead) {
    weight = smooth(1 - (w.pendingImpact - w.time) / WARP.lead); target = w.ball;
  }
  if (w.lastHit && w.time >= w.lastHit.t) {
    const d = w.time - w.lastHit.t, k = d <= WARP.hold ? 1 : 1 - smooth((d - WARP.hold) / WARP.release);
    if (k > weight) { weight = k; target = w.lastHit.point; }
  }
  return { weight, target: weight > 0 ? target : null };
}

/** The drawn bat, moved so its sweet spot meets the target by the blend weight (grip and tip move together). */
export function warpBat(bat: { grip: P; tip: P }, w: WarpInput): { grip: P; tip: P; weight: number } {
  const { weight, target } = warpWeight(w);
  if (!target || weight <= 0) return { ...bat, weight: 0 };
  const g = bat.grip, t = bat.tip;
  let s = WARP.sweet, clearance = 0;
  if (w.lastHit?.edge && target === w.lastHit.point) {
    // Let a glancing hit stay on the nearest part of the blade.
    const x=t.x-g.x, y=t.y-g.y, z=t.z-g.z;
    const along=((target.x-g.x)*x+(target.y-g.y)*y+(target.z-g.z)*z)/Math.max(1e-9,x*x+y*y+z*z);
    s=Math.max(BAT_GEOMETRY.shoulder/BAT_GEOMETRY.toe,Math.min(1,along));
    clearance=BAT_GEOMETRY.halfWidth;
  }
  const sweet = { x: g.x + (t.x - g.x) * s, y: g.y + (t.y - g.y) * s, z: g.z + (t.z - g.z) * s };
  // The ball may still be several metres down the pitch. Bound the target
  // before blending so the lead-in and release both taper smoothly.
  const distance=Math.hypot(target.x-sweet.x,target.y-sweet.y,target.z-sweet.z);
  const k=weight*Math.min(WARP.maxReach,Math.max(0,distance-clearance))/Math.max(1e-9,distance);
  const o = { x: (target.x - sweet.x) * k, y: (target.y - sweet.y) * k, z: (target.z - sweet.z) * k };
  return { grip: { x: g.x + o.x, y: g.y + o.y, z: g.z + o.z }, tip: { x: t.x + o.x, y: t.y + o.y, z: t.z + o.z }, weight };
}
