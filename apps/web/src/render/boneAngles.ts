/**
 * Realistic players plan step 1: joint angles for checks and tests. Pure maths on points (Node tests) plus helpers
 * for three.js bones (browser probes). Angles are in degrees; 180 = a straight limb.
 */
import type * as THREE from 'three';

export interface P3 { x: number; y: number; z: number }

/** Interior angle at b between the segments b->a and b->c (deg; 180 = straight). */
export function jointAngleDeg(a: P3, b: P3, c: P3): number {
  const ux = a.x - b.x, uy = a.y - b.y, uz = a.z - b.z, vx = c.x - b.x, vy = c.y - b.y, vz = c.z - b.z;
  const nu = Math.hypot(ux, uy, uz), nv = Math.hypot(vx, vy, vz);
  if (nu < 1e-9 || nv < 1e-9) return NaN;
  const cos = Math.max(-1, Math.min(1, (ux * vx + uy * vy + uz * vz) / (nu * nv)));
  return Math.acos(cos) * 180 / Math.PI;
}

/** Angle (deg) of a segment from the vertical (0 = upright). */
export function fromVerticalDeg(lower: P3, upper: P3): number {
  const dx = upper.x - lower.x, dy = upper.y - lower.y, dz = upper.z - lower.z, n = Math.hypot(dx, dy, dz);
  return n < 1e-9 ? NaN : Math.acos(Math.max(-1, Math.min(1, dy / n))) * 180 / Math.PI;
}

/** Elbow extension over a time series of elbow angles (deg): the largest straightening after the point of most flexion
 * (ICC: a legal delivery may straighten the elbow by at most 15 deg between the arm reaching horizontal and release). */
export function elbowExtensionDeg(angles: readonly number[]): number {
  let minSoFar = Infinity, ext = 0;
  for (const a of angles) { if (!Number.isFinite(a)) continue; minSoFar = Math.min(minSoFar, a); ext = Math.max(ext, a - minSoFar); }
  return ext;
}

/** World position of a named bone through a lookup (e.g. HumanRig.b). */
export function boneWorld(lookup: (name: string) => THREE.Object3D, name: string, out: THREE.Vector3): P3 {
  const o = lookup(name); o.updateWorldMatrix(true, false); o.getWorldPosition(out);
  return { x: out.x, y: out.y, z: out.z };
}

/** Standard limb angles of a rigged human (mannequin bone names): knees, elbows, trunk lean. */
export function limbAngles(lookup: (name: string) => THREE.Object3D, tmp: THREE.Vector3): Record<string, number> {
  const p = (n: string) => boneWorld(lookup, n, tmp);
  const r = (x: number) => Math.round(x * 10) / 10;
  return {
    kneeL: r(jointAngleDeg(p('thigh_l'), p('calf_l'), p('foot_l'))), kneeR: r(jointAngleDeg(p('thigh_r'), p('calf_r'), p('foot_r'))),
    elbowL: r(jointAngleDeg(p('upperarm_l'), p('lowerarm_l'), p('hand_l'))), elbowR: r(jointAngleDeg(p('upperarm_r'), p('lowerarm_r'), p('hand_r'))),
    trunk: r(fromVerticalDeg(p('pelvis'), p('neck_01'))),
    footSpan: r(Math.hypot(p('foot_l').x - p('foot_r').x, p('foot_l').z - p('foot_r').z) * 100), // cm
    headY: r(p('Head').y * 100), // cm
  };
}
