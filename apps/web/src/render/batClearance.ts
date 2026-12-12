/**
 * Players fix (Sai, 2026-12-12): the bat must never pass through the batter's legs or pads. The blade (bat shoulder to
 * toe) is kept clear of each leg's thigh and shin (pad) capsules: if it is inside one, the bat turns about the top
 * hand's grip, in small steps, away from that leg until it is clear. Pure maths on points (character frame).
 */
import * as THREE from 'three';

export interface P3 { x: number; y: number; z: number }
/** Bat local axis: the handle points along +Y; the blade runs from -BLADE_START to -BLADE_END below the grip. */
export const BLADE_START = 0.13, BLADE_END = 0.78, BLADE_HALF = 0.03;
/** Leg capsule radii (m): thigh, and shin with the pad. */
export const THIGH_R = 0.08, SHIN_R = 0.095;

export interface LegSegments { a: P3; b: P3; r: number; name: string }

type ClosestPoints = { d: number; c1: THREE.Vector3; c2: THREE.Vector3 };
const d1 = new THREE.Vector3(), d2 = new THREE.Vector3(), r = new THREE.Vector3();

/** Closest points between segments p1-q1 and p2-q2 (Ericson); returns the distance and the two points. */
export function segmentDistance(p1: P3, q1: P3, p2: P3, q2: P3, out: ClosestPoints = { d: 0, c1: new THREE.Vector3(), c2: new THREE.Vector3() }): ClosestPoints {
  d1.subVectors(q1, p1); d2.subVectors(q2, p2); r.subVectors(p1, p2);
  const a = d1.dot(d1), e = d2.dot(d2), f = d2.dot(r);
  let s: number, t: number;
  if (a <= 1e-12 && e <= 1e-12) { s = t = 0; }
  else if (a <= 1e-12) { s = 0; t = THREE.MathUtils.clamp(f / e, 0, 1); }
  else {
    const c = d1.dot(r);
    if (e <= 1e-12) { t = 0; s = THREE.MathUtils.clamp(-c / a, 0, 1); }
    else {
      const b = d1.dot(d2), den = a * e - b * b;
      s = den > 1e-12 ? THREE.MathUtils.clamp((b * f - c * e) / den, 0, 1) : 0;
      t = (b * s + f) / e;
      if (t < 0) { t = 0; s = THREE.MathUtils.clamp(-c / a, 0, 1); } else if (t > 1) { t = 1; s = THREE.MathUtils.clamp((b - c) / a, 0, 1); }
    }
  }
  out.c1.copy(p1).addScaledVector(d1, s);
  out.c2.copy(p2).addScaledVector(d2, t);
  out.d = out.c1.distanceTo(out.c2);
  return out;
}

/** Blade end points for a bat at `grip` (character frame) with orientation `batQuat`. */
export function bladeSegment(grip: THREE.Vector3, batQuat: THREE.Quaternion): [THREE.Vector3, THREE.Vector3] {
  const down = new THREE.Vector3(0, -1, 0).applyQuaternion(batQuat);
  return [grip.clone().addScaledVector(down, BLADE_START), grip.clone().addScaledVector(down, BLADE_END)];
}

/** Smallest clearance (m) between the blade and the legs (negative = inside), with the leg and the push direction. */
export function batClearance(grip: THREE.Vector3, batQuat: THREE.Quaternion, legs: readonly LegSegments[]): { clearance: number; leg: string; push: THREE.Vector3; at: THREE.Vector3 } {
  const [s, e] = bladeSegment(grip, batQuat);
  let best = { clearance: Infinity, leg: '', push: new THREE.Vector3(), at: s.clone() };
  for (const leg of legs) {
    const { d, c1, c2 } = segmentDistance(s, e, leg.a, leg.b);
    const clearance = d - leg.r - BLADE_HALF;
    if (clearance < best.clearance) {
      const push = c1.clone().sub(c2); push.y = 0;
      if (push.lengthSq() < 1e-10) push.set(-1, 0, 0); // dead centre: out in front of the batter (toward off)
      best = { clearance, leg: leg.name, push: push.normalize(), at: c1 };
    }
  }
  return best;
}

/**
 * Turn the bat about the grip by the smallest angle that clears every leg (at most `maxDeg`). Searched over 16
 * directions at growing angles (2 deg steps): turning away from the nearest leg alone could push the blade into the
 * other leg. Mutates and returns `batQuat` (unchanged when already clear); returns the final clearance and the angle.
 */
export function keepBatClear(grip: THREE.Vector3, batQuat: THREE.Quaternion, legs: readonly LegSegments[], maxDeg = 70): { clearance: number; turnedDeg: number } {
  const now = batClearance(grip, batQuat, legs).clearance;
  if (now >= 0) return { clearance: now, turnedDeg: 0 };
  const down = new THREE.Vector3(0, -1, 0).applyQuaternion(batQuat);
  const ref = Math.abs(down.y) < 0.9 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0);
  const u = ref.clone().cross(down).normalize(), w = down.clone().cross(u).normalize();
  const q = new THREE.Quaternion(), trial = new THREE.Quaternion(), axis = new THREE.Vector3();
  let best: { deg: number; quat: THREE.Quaternion; clearance: number } | null = null;
  for (let deg = 2; deg <= maxDeg && !best; deg += 2) {
    let top: { quat: THREE.Quaternion; clearance: number } | null = null;
    for (let k = 0; k < 16; k++) {
      const a = (k / 16) * Math.PI * 2;
      axis.copy(u).multiplyScalar(Math.cos(a)).addScaledVector(w, Math.sin(a)).normalize();
      trial.copy(batQuat).premultiply(q.setFromAxisAngle(axis, deg * Math.PI / 180));
      const c = batClearance(grip, trial, legs).clearance;
      if (c >= 0 && (!top || c > top.clearance)) top = { quat: trial.clone(), clearance: c };
    }
    if (top) best = { deg, ...top };
  }
  if (!best) return { clearance: now, turnedDeg: 0 };
  batQuat.copy(best.quat);
  return { clearance: best.clearance, turnedDeg: best.deg };
}
