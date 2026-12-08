/**
 * Deterministic synthetic landmark generator for replay tests. It renders a body (any image position, distance/scale,
 * yaw, handedness) holding a bat whose grip follows a body-relative path. This proves invariance and code paths only;
 * it is NOT evidence of real-human accuracy.
 */
import type { Handedness, PoseFrame } from '../motion-sdk/index.ts';
import { DEPTH_TRUST, LM, type Vec3 } from './index.ts';
import type { NaturalShot } from './swing.ts';

export interface BodySpec {
  /** Shoulder midpoint, raw normalised image coordinates (0..1). */
  cx: number; cy: number;
  /** Torso length as a fraction of image height (distance from camera). */
  torso: number;
  /** 0 = facing the camera, 90 = side-on. */
  yawDeg: number;
  hand: Handedness;
  aspect?: number;
  noise?: number;
  seed?: number;
  /** Simulates a mirrored (selfie) camera feed: raw x is flipped. */
  mirrored?: boolean;
}

export function rng(seed: number) { let s = seed >>> 0 || 1; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32) * 2 - 1; }

/** Render one frame. `grip` is in body coordinates (u off side, v up, d toward camera), `dir` the bat direction. */
export function renderFrame(t: number, spec: BodySpec, grip: Vec3, dir: Vec3, rand: () => number, visibility = 0.95): PoseFrame {
  const a = spec.aspect ?? 4 / 3, T = spec.torso, hs = spec.hand === 'left' ? -1 : 1, n = spec.noise ?? 0.004;
  const yaw = spec.yawDeg * Math.PI / 180;
  const l = new Float32Array(33 * 4);
  const ox = spec.cx * a, oy = spec.cy;
  const put = (id: number, xa: number, y: number, z: number, v = visibility) => {
    let x = xa / a + rand() * n; if (spec.mirrored) x = 1 - x;
    l.set([x, y + rand() * n, z / a, v], id * 4);
  };
  // Body-relative point -> image (inverse of toBody).
  const img = (p: Vec3) => [ox - p.x * T * hs, oy - p.y * T, -(p.z / DEPTH_TRUST) * T] as const;
  const sw = 0.76 * T;
  put(LM.lShoulder, ox + Math.cos(yaw) * sw / 2, oy, -Math.sin(yaw) * sw / 2);
  put(LM.rShoulder, ox - Math.cos(yaw) * sw / 2, oy, Math.sin(yaw) * sw / 2);
  put(LM.lHip, ox + Math.cos(yaw) * 0.3 * T, oy + T, 0);
  put(LM.rHip, ox - Math.cos(yaw) * 0.3 * T, oy + T, 0);
  put(LM.nose, ox, oy - 0.32 * T, -0.1 * T);
  const nd = Math.hypot(dir.x, dir.y, dir.z) || 1, d = { x: dir.x / nd, y: dir.y / nd, z: dir.z / nd };
  for (const [w, e, i, p, off] of [[LM.lWrist, LM.lElbow, LM.lIndex, LM.lPinky, 0.07], [LM.rWrist, LM.rElbow, LM.rIndex, LM.rPinky, -0.07]] as const) {
    const W = { x: grip.x + d.x * off, y: grip.y + d.y * off, z: grip.z + d.z * off };
    const E = { x: W.x - d.x * 0.55, y: W.y - d.y * 0.55, z: W.z - d.z * 0.55 };
    const I = { x: W.x + d.x * 0.12, y: W.y + d.y * 0.12, z: W.z + d.z * 0.12 };
    put(w, ...img(W)); put(e, ...img(E)); put(i, ...img(I)); put(p, ...img({ ...I, y: I.y - 0.02 }));
  }
  return { timestamp: t, aspectRatio: a, capabilities: { image2D: true, estimatedDepth: true }, landmarks: l };
}

type Key = [t: number, u: number, v: number, d: number, du: number, dv: number, dd: number];
const STANCE: Key = [0, 0, -1, 0.4, 0.2, -0.9, 0.3];

/** Body-relative grip/bat keyframes per shot (time 0..1 of the swing). */
export const SHOT_PATHS: Record<Exclude<NaturalShot, 'unclassified'>, Key[]> = {
  straight: [STANCE, [0.3, -0.15, -0.1, 0.0, -0.1, 0.9, -0.3], [0.6, 0, -1.0, 0.6, 0, -1, 0.2], [1, 0, -0.25, 0.9, 0, 0.6, 0.7]],
  cover: [STANCE, [0.3, -0.1, -0.1, 0.0, -0.1, 0.9, -0.3], [0.6, 0.6, -1.0, 0.6, 0.3, -0.9, 0.2], [1, 1.3, -0.5, 0.6, 0.8, 0.3, 0.3]],
  pull: [STANCE, [0.3, 0, -0.1, 0.0, 0, 0.9, -0.3], [0.6, -0.4, -0.6, 0.5, -0.5, -0.5, 0.4], [1, -1.4, -0.55, 0.2, -0.9, 0.1, -0.2]],
  hook: [STANCE, [0.3, 0, 0.15, 0.0, 0, 0.9, -0.3], [0.6, -0.4, -0.1, 0.5, -0.6, 0.2, 0.4], [1, -1.3, 0.2, 0.1, -0.9, 0.4, -0.2]],
  sweep: [STANCE, [0.35, 0.3, -1.65, 0.5, 0.6, -0.7, 0.3], [1, -1.3, -1.7, 0.3, -0.9, -0.3, 0.1]],
  'reverse-sweep': [STANCE, [0.35, -0.3, -1.65, 0.5, -0.6, -0.7, 0.3], [1, 1.3, -1.6, 0.3, 0.9, -0.3, 0.1]],
  scoop: [STANCE, [0.4, 0, -1.65, 0.6, 0, -0.6, 0.8], [0.8, 0, 0.3, -0.2, 0, 0.9, -0.4], [1, 0, 0.8, -0.5, 0, 0.9, -0.5]],
  loft: [STANCE, [0.3, -0.1, -0.1, 0.0, -0.1, 0.9, -0.3], [0.6, 0, -1.1, 0.6, 0, -1, 0.2], [1, 0.1, 0.8, 0.6, 0.1, 0.9, 0.4]],
  cut: [STANCE, [0.3, -0.1, 0.0, 0.0, -0.1, 0.9, -0.3], [0.6, 0.7, -0.45, 0.4, 0.8, -0.3, 0.2], [1, 1.45, -0.5, 0.0, 0.9, 0.1, -0.3]],
  'late-cut': [STANCE, [0.3, -0.1, -0.1, 0.0, -0.1, 0.9, -0.3], [0.6, 0.6, -1.0, 0.2, 0.6, -0.7, 0.0], [1, 1.1, -1.4, -0.6, 0.5, -0.5, -0.7]],
  flick: [STANCE, [0.5, -0.2, -1.1, 0.6, -0.2, -0.9, 0.3], [1, -0.85, -0.9, 0.4, -0.8, -0.4, 0.2]],
  // Forward defence: ~0.6 torso lengths (~30 cm) forward over ~0.45 s, bat pointing down.
  defend: [STANCE, [1, 0.05, -0.95, 1.0, 0.05, -0.95, 0.3]],
};

const lerp = (a: number, b: number, k: number) => a + (b - a) * k;
function sample(keys: Key[], k: number): [Vec3, Vec3] {
  let i = 1; while (i < keys.length - 1 && keys[i][0] < k) i++;
  const A = keys[i - 1], B = keys[i];
  const f = B[0] > A[0] ? Math.min(1, Math.max(0, (k - A[0]) / (B[0] - A[0]))) : 1;
  const e = f * f * (3 - 2 * f);
  return [{ x: lerp(A[1], B[1], e), y: lerp(A[2], B[2], e), z: lerp(A[3], B[3], e) }, { x: lerp(A[4], B[4], e), y: lerp(A[5], B[5], e), z: lerp(A[6], B[6], e) }];
}

export interface SwingOptions { durationMs?: number; fps?: number; idleMs?: number; amplitude?: number; stopAt?: number; seed?: number }

/** Frames for: idle stance, the shot, idle follow-through hold. `stopAt` (0..1) freezes the swing part-way through. */
export function shotFrames(shot: keyof typeof SHOT_PATHS, spec: BodySpec, o: SwingOptions = {}): PoseFrame[] {
  const fps = o.fps ?? 30, dt = 1000 / fps, dur = o.durationMs ?? (shot === 'defend' ? 450 : 520), idle = o.idleMs ?? 900, amp = o.amplitude ?? 1;
  const rand = rng(o.seed ?? spec.seed ?? 7), keys = SHOT_PATHS[shot], frames: PoseFrame[] = [];
  const total = idle + dur + idle;
  for (let t = 0; t <= total; t += dt) {
    let k = t < idle ? 0 : Math.min(1, (t - idle) / dur);
    if (o.stopAt !== undefined) k = Math.min(k, o.stopAt);
    const [g, d] = sample(keys, k);
    const base = { x: STANCE[1], y: STANCE[2], z: STANCE[3] };
    const grip = { x: base.x + (g.x - base.x) * amp, y: base.y + (g.y - base.y) * amp, z: base.z + (g.z - base.z) * amp };
    frames.push(renderFrame(1000 + t, spec, grip, d, rand));
  }
  return frames;
}

/** Ordinary non-batting movement: walking across the frame, stepping toward/away, shifting weight, scratching. */
export function idleFrames(spec: BodySpec, ms: number, seed = 3, fps = 30): PoseFrame[] {
  const rand = rng(seed), out: PoseFrame[] = [];
  for (let t = 0; t <= ms; t += 1000 / fps) {
    const walk = Math.sin(t / 1800) * 0.18, closer = 1 + Math.sin(t / 2600) * 0.18;
    const s = { ...spec, cx: spec.cx + walk, torso: spec.torso * closer };
    const drift = { x: Math.sin(t / 700) * 0.12, y: -1 + Math.sin(t / 900) * 0.12, z: 0.4 + Math.sin(t / 1100) * 0.08 };
    out.push(renderFrame(1000 + t, s, drift, { x: 0.2, y: -0.9, z: 0.3 }, rand));
  }
  return out;
}
