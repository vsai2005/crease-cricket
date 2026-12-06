/**
 * Deterministic 3D test oracle for Motion V3: a simple articulated person (metres) projected through a pinhole camera
 * into MediaPipe-style normalised landmarks. Because the true 3D state is known, root / head / torso / foot estimates
 * can be checked against ground truth for steps, crouches, rotations and leans. It proves geometry and code paths only;
 * it is NOT evidence of real-camera or real-human accuracy.
 *
 * Camera frame: X = camera right (raw, un-mirrored image +x), Y = up from the floor, Z = distance away from the camera.
 * Person frame: left (person's left), up, forward. Yaw 0 faces the camera; yaw -90 is a right-handed batter side-on
 * with the left (front) shoulder toward the camera/bowler.
 */
import type { PoseFrame } from '../motion-sdk/index.ts';

export type P3 = { x: number; y: number; z: number };
const p3 = (x = 0, y = 0, z = 0): P3 => ({ x, y, z });

export interface PersonSpec {
  /** Pelvis ground position: lateral X and distance Z from the camera (m). */
  x: number; z: number;
  /** Standing height (m). Proportions scale with it unless overridden. */
  height?: number;
  /** Relative limb scale overrides (1 = default proportions). */
  armScale?: number; legScale?: number; shoulderScale?: number;
  yawDeg?: number;
  /** Shoulder yaw relative to the hips (twist), degrees. */
  twistDeg?: number;
  /** Pelvis drop from knee bend (m). Feet stay planted. */
  crouch?: number;
  /** Upper-body lean about the hips: forward (+ toward the person's forward) and to the person's left (+), degrees. */
  leanFwdDeg?: number; leanSideDeg?: number;
  headYawDeg?: number; headPitchDeg?: number; headRollDeg?: number;
  /** Foot positions relative to the default stance, person frame (left, up=lift, forward), metres. */
  footL?: P3; footR?: P3;
  /** Wrist positions relative to the shoulder midpoint, person frame (m). Default: hands together at waist, in front. */
  wristL?: P3; wristR?: P3;
}

export interface CameraSpec { height?: number; tiltDeg?: number; vfovDeg?: number; aspect?: number; mirrored?: boolean }
export interface RenderOptions { noise?: number; seed?: number; visibility?: number; hidden?: number[]; outside?: number[];
  /** Also emit MediaPipe-style world landmarks (metres, hip-centred, camera axes, y down), with this noise (m). */
  world?: boolean; worldNoise?: number }

export const DEFAULT_CAMERA: Required<CameraSpec> = { height: 1.1, tiltDeg: 6, vfovDeg: 50, aspect: 4 / 3, mirrored: false };

const D = Math.PI / 180;
const rotY = (p: P3, a: number): P3 => ({ x: p.x * Math.cos(a) + p.z * Math.sin(a), y: p.y, z: -p.x * Math.sin(a) + p.z * Math.cos(a) });
const rotX = (p: P3, a: number): P3 => ({ x: p.x, y: p.y * Math.cos(a) - p.z * Math.sin(a), z: p.y * Math.sin(a) + p.z * Math.cos(a) });
const rotZ = (p: P3, a: number): P3 => ({ x: p.x * Math.cos(a) - p.y * Math.sin(a), y: p.x * Math.sin(a) + p.y * Math.cos(a), z: p.z });
const add = (a: P3, b: P3) => p3(a.x + b.x, a.y + b.y, a.z + b.z);
const sub = (a: P3, b: P3) => p3(a.x - b.x, a.y - b.y, a.z - b.z);
const scl = (a: P3, s: number) => p3(a.x * s, a.y * s, a.z * s);

/** Two-bone knee in the plane containing hip->ankle and the forward direction (knees bend forward). */
function knee(hip: P3, ankle: P3, l1: number, l2: number, fwd: P3): P3 {
  const d = sub(ankle, hip), L = Math.hypot(d.x, d.y, d.z);
  const dist = Math.min(L, l1 + l2 - 1e-6), u = scl(d, 1 / (L || 1));
  const a = (l1 * l1 - l2 * l2 + dist * dist) / (2 * dist), h = Math.sqrt(Math.max(0, l1 * l1 - a * a));
  const f = sub(fwd, scl(u, fwd.x * u.x + fwd.y * u.y + fwd.z * u.z)), fl = Math.hypot(f.x, f.y, f.z) || 1;
  return add(add(hip, scl(u, a)), scl(f, h / fl));
}

/** True 3D joints of the person in person-local coordinates (origin on the floor under the standing pelvis). */
export function personJoints(spec: PersonSpec): Record<number, P3> {
  const H = spec.height ?? 1.75, k = H / 1.75;
  const leg = (spec.legScale ?? 1) * k, arm = (spec.armScale ?? 1) * k, sh = (spec.shoulderScale ?? 1) * k;
  const thigh = 0.43 * leg, shin = 0.43 * leg, ankleY = 0.08 * k;
  const standHipY = ankleY + thigh + shin;
  const hipY = standHipY - (spec.crouch ?? 0);
  const torso = 0.5 * k;
  const j: Record<number, P3> = {};
  const twist = (spec.twistDeg ?? 0) * D;
  // Hips.
  j[23] = p3(0.09 * k, hipY, 0); j[24] = p3(-0.09 * k, hipY, 0);
  const hipMid = p3(0, hipY, 0);
  // Upper body built upright about the hip centre, then leaned and twisted.
  const upper = (p: P3) => {
    let q = rotY(p, twist);
    q = rotX(q, (spec.leanFwdDeg ?? 0) * D); // +x rotation tips +y toward +z (forward)
    q = rotZ(q, -(spec.leanSideDeg ?? 0) * D); // positive leans toward the person's left (+x)
    return add(hipMid, q);
  };
  const sw = 0.2 * sh;
  j[11] = upper(p3(sw, torso, 0)); j[12] = upper(p3(-sw, torso, 0));
  // Head about the neck (shoulder midpoint + 0.08).
  const neck = p3(0, torso + 0.08 * k, 0);
  const head = (p: P3) => {
    let q = rotZ(p, -(spec.headRollDeg ?? 0) * D);
    q = rotX(q, (spec.headPitchDeg ?? 0) * D); // + looks down (nose toward forward-down)
    q = rotY(q, (spec.headYawDeg ?? 0) * D); // + turns toward the person's left
    return upper(add(neck, q));
  };
  j[0] = head(p3(0, 0.12 * k, 0.1 * k));
  j[2] = head(p3(0.033 * k, 0.15 * k, 0.085 * k)); j[5] = head(p3(-0.033 * k, 0.15 * k, 0.085 * k));
  j[1] = head(p3(0.02 * k, 0.15 * k, 0.09 * k)); j[3] = head(p3(0.045 * k, 0.15 * k, 0.08 * k));
  j[4] = head(p3(-0.02 * k, 0.15 * k, 0.09 * k)); j[6] = head(p3(-0.045 * k, 0.15 * k, 0.08 * k));
  j[7] = head(p3(0.075 * k, 0.13 * k, 0)); j[8] = head(p3(-0.075 * k, 0.13 * k, 0));
  j[9] = head(p3(0.025 * k, 0.07 * k, 0.09 * k)); j[10] = head(p3(-0.025 * k, 0.07 * k, 0.09 * k));
  // Arms: wrists relative to the shoulder midpoint (in the upper-body frame), elbows bent outward/down.
  const wl = spec.wristL ?? p3(0.02, -0.42 * arm, 0.3 * arm), wr = spec.wristR ?? p3(-0.02, -0.42 * arm, 0.3 * arm);
  const shoulderMidLocal = p3(0, torso, 0);
  for (const [s, w, e, wi, ix, pk, th, side] of [[11, wl, 13, 15, 19, 17, 21, 1], [12, wr, 14, 16, 20, 18, 22, -1]] as const) {
    const sl = p3(side * sw, torso, 0), wristLocal = add(shoulderMidLocal, w);
    const elbowLocal = add(scl(add(sl, wristLocal), 0.5), p3(side * 0.12 * arm, -0.08 * arm, -0.02));
    const dir = sub(wristLocal, elbowLocal), dl = Math.hypot(dir.x, dir.y, dir.z) || 1;
    const hand = (o: number, lat: number) => add(add(wristLocal, scl(dir, o / dl)), p3(lat, 0, 0));
    j[e] = upper(elbowLocal); j[wi] = upper(wristLocal);
    j[ix] = upper(hand(0.09 * arm, side * 0.01)); j[pk] = upper(hand(0.07 * arm, -side * 0.03)); j[th] = upper(hand(0.04 * arm, side * 0.03));
    void s;
  }
  // Legs: ankles from the stance plus foot offsets; knees solved forward.
  const fwd = p3(0, 0, 1);
  for (const [hipId, kneeId, ankleId, heelId, toeId, off] of [[23, 25, 27, 29, 31, spec.footL ?? p3()], [24, 26, 28, 30, 32, spec.footR ?? p3()]] as const) {
    const side = hipId === 23 ? 1 : -1;
    const ankle = p3(side * 0.13 * k + off.x, ankleY + off.y, off.z);
    j[ankleId] = ankle;
    j[kneeId] = knee(j[hipId], ankle, thigh, shin, fwd);
    j[heelId] = add(ankle, p3(0, -0.05 * k, -0.06 * k));
    j[toeId] = add(ankle, p3(0, -0.07 * k, 0.16 * k));
  }
  return j;
}

function rng(seed: number) { let s = seed >>> 0 || 1; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32) * 2 - 1; }

/** Person joints in the camera frame (metres). */
export function cameraJoints(spec: PersonSpec): Record<number, P3> {
  const j = personJoints(spec), yaw = (spec.yawDeg ?? 0) * D;
  const out: Record<number, P3> = {};
  // Person frame (left, up, forward) -> camera frame: forward(yaw) = (sin, -cos), left(yaw) = (cos, sin).
  for (const [id, p] of Object.entries(j)) {
    const lx = Math.cos(yaw), lz = Math.sin(yaw), fx = Math.sin(yaw), fz = -Math.cos(yaw);
    out[+id] = p3(spec.x + p.x * lx + p.z * fx, p.y, spec.z + p.x * lz + p.z * fz);
  }
  return out;
}

/** Project a person to a MediaPipe-style PoseFrame (normalised x, y; z relative to the hip midpoint, width units). */
export function renderPerson(t: number, spec: PersonSpec, cam: CameraSpec = {}, o: RenderOptions = {}): PoseFrame {
  const c = { ...DEFAULT_CAMERA, ...cam };
  const j = cameraJoints(spec);
  const f = 0.5 / Math.tan(c.vfovDeg * D / 2), tilt = c.tiltDeg * D;
  const toCam = (p: P3) => { const y = p.y - c.height; return { x: p.x, y: y * Math.cos(tilt) + p.z * Math.sin(tilt), z: -y * Math.sin(tilt) + p.z * Math.cos(tilt) }; };
  const hipMid = toCam(scl(add(j[23], j[24]), 0.5));
  const rand = rng(o.seed ?? 11), n = o.noise ?? 0, vis = o.visibility ?? 0.95;
  const l = new Float32Array(33 * 4);
  const w = o.world ? new Float32Array(33 * 3) : undefined, wn = o.worldNoise ?? 0;
  for (let id = 0; id < 33; id++) {
    const q = toCam(j[id]);
    if (w) w.set([q.x - hipMid.x + rand() * wn, -(q.y - hipMid.y) + rand() * wn, q.z - hipMid.z + rand() * wn], id * 3);
    let x = (0.5 * c.aspect + f * q.x / q.z) / c.aspect + rand() * n;
    const y = 0.5 - f * q.y / q.z + rand() * n;
    const z = (q.z - hipMid.z) * f / hipMid.z / c.aspect + rand() * n * 2;
    if (c.mirrored) x = 1 - x;
    let v = vis;
    if (o.hidden?.includes(id)) v = 0.1;
    if (o.outside?.includes(id)) { l.set([x, 1.3, z, 0.05], id * 4); continue; }
    l.set([x, y, z, v], id * 4);
  }
  if (c.mirrored) {
    const swap = (a: number, b: number) => { for (let k = 0; k < 4; k++) { const tt = l[a * 4 + k]; l[a * 4 + k] = l[b * 4 + k]; l[b * 4 + k] = tt; } };
    for (const [a, b] of [[11, 12], [13, 14], [15, 16], [17, 18], [19, 20], [21, 22], [23, 24], [25, 26], [27, 28], [29, 30], [31, 32], [1, 4], [2, 5], [3, 6], [7, 8], [9, 10]]) swap(a, b);
  }
  return { timestamp: t, aspectRatio: c.aspect, capabilities: { image2D: true, estimatedDepth: true }, landmarks: l, ...(w ? { world: w } : {}) };
}

/** A sequence of frames interpolating person specs over time (numeric fields lerped). */
export function sequence(keys: { t: number; spec: PersonSpec }[], fps = 30, cam: CameraSpec = {}, o: RenderOptions = {}): PoseFrame[] {
  const frames: PoseFrame[] = [], dt = 1000 / fps, end = keys[keys.length - 1].t;
  const lerpSpec = (a: PersonSpec, b: PersonSpec, k: number): PersonSpec => {
    const out: Record<string, unknown> = { ...a };
    for (const key of Object.keys(b) as (keyof PersonSpec)[]) {
      const av = a[key], bv = b[key];
      if (typeof bv === 'number') out[key] = (typeof av === 'number' ? av : 0) + ((bv - (typeof av === 'number' ? av : 0)) * k);
      else if (bv && typeof bv === 'object') { const A = (av as P3 | undefined) ?? p3(), B = bv as P3; out[key] = p3(A.x + (B.x - A.x) * k, A.y + (B.y - A.y) * k, A.z + (B.z - A.z) * k); }
    }
    return out as unknown as PersonSpec;
  };
  let i = 0;
  for (let t = keys[0].t; t <= end + 1e-6; t += dt) {
    while (i < keys.length - 2 && t > keys[i + 1].t) i++;
    const A = keys[i], B = keys[Math.min(i + 1, keys.length - 1)];
    const k = B.t > A.t ? Math.min(1, Math.max(0, (t - A.t) / (B.t - A.t))) : 1;
    const e = k * k * (3 - 2 * k);
    frames.push(renderPerson(t, lerpSpec(A.spec, B.spec, e), cam, { ...o, seed: (o.seed ?? 11) + frames.length * 7 }));
  }
  return frames;
}
