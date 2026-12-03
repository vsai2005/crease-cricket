/**
 * Swing intent + shot classification on the continuous bat path (body coordinates, torso lengths).
 * No stance, backlift or "return to stance" is required: any deliberate fast hand movement relative to the body is a
 * swing; walking or repositioning moves the body origin too, so it produces no body-relative hand speed.
 * The shot label is for feedback/analytics and Easy-mode assistance; it never moves the bat.
 */
import type { MovementMode } from '../motion-sdk/index.ts';
import type { BatPose, ControlMode, Vec3 } from './index.ts';

export const NATURAL_SHOTS = ['straight', 'cover', 'pull', 'sweep', 'defend', 'loft', 'scoop', 'flick', 'cut', 'hook', 'reverse-sweep', 'late-cut', 'unclassified'] as const;
export type NaturalShot = typeof NATURAL_SHOTS[number];
export const ORIGINAL_SHOTS = ['straight', 'cover', 'pull', 'sweep', 'defend', 'loft'] as const;
export type OriginalShot = typeof ORIGINAL_SHOTS[number];

/** Nearest original-six shot, used only for Easy-mode assistance through the classic engine path. */
export const TO_CLASSIC: Record<NaturalShot, OriginalShot> = {
  straight: 'straight', cover: 'cover', pull: 'pull', sweep: 'sweep', defend: 'defend', loft: 'loft',
  scoop: 'loft', flick: 'pull', cut: 'cover', hook: 'pull', 'reverse-sweep': 'sweep', 'late-cut': 'cover', unclassified: 'straight',
};

export interface NaturalSwingEvent {
  startTime: number;
  peakTime: number;
  endTime: number;
  shot: NaturalShot;
  confidence: number;
  /** 0..1 from peak hand speed. */
  power: number;
  peakSpeed: number;
  /** Net hand displacement over the swing (body coordinates). */
  delta: Vec3;
}

/** Per-mode thresholds in torso lengths (per second). `sensitivity` > 1 lowers them. */
const THRESHOLDS: Record<MovementMode, { start: number; minPath: number }> = {
  compact: { start: 0.8, minPath: 0.45 },
  full: { start: 0.95, minPath: 0.65 },
};

type S = { t: number; g: Vec3; speed: number };

export class SwingIntent {
  private ring: S[] = [];
  private active: S[] | null = null;
  private lowSince = -Infinity;
  private refractoryUntil = -Infinity;
  private lastT = -Infinity;
  private lastG: Vec3 | null = null;
  private speed = 0;
  sensitivity = 1;
  constructor(private movement: MovementMode = 'compact', private control: ControlMode = 'easy') {}
  get swinging() { return this.active !== null; }
  reset() { this.ring = []; this.active = null; this.lastG = null; this.speed = 0; this.lowSince = -Infinity; }

  push(pose: BatPose): NaturalSwingEvent | null {
    const t = pose.timestamp;
    if (!(t > this.lastT)) return null;
    if (!pose.trusted) { this.active = null; this.lastT = t; this.lastG = null; return null; }
    const g = pose.grip;
    if (this.lastG && t - this.lastT < 600) {
      const raw = Math.hypot(g.x - this.lastG.x, g.y - this.lastG.y, g.z - this.lastG.z) / ((t - this.lastT) / 1000);
      this.speed = this.speed * 0.35 + raw * 0.65;
    } else this.speed = 0;
    this.lastT = t; this.lastG = g;
    const s: S = { t, g, speed: this.speed };
    this.ring.push(s); while (this.ring.length && t - this.ring[0].t > 1200) this.ring.shift();
    const th = THRESHOLDS[this.movement], sens = Math.min(1.8, Math.max(0.6, this.sensitivity)) * (this.control === 'easy' ? 1.15 : 1);
    const start = th.start / sens;
    if (!this.active) {
      if (t < this.refractoryUntil || this.speed < start) return null;
      // Pre-roll: include the ~150 ms before the threshold crossing so the swing's start is not lost.
      this.active = this.ring.filter(x => t - x.t <= 150);
      this.lowSince = -Infinity;
      return null;
    }
    this.active.push(s);
    const peak = Math.max(...this.active.map(x => x.speed));
    const duration = t - this.active[0].t;
    if (this.speed < Math.max(0.45, peak * 0.3)) { if (this.lowSince === -Infinity) this.lowSince = t; }
    else this.lowSince = -Infinity;
    const ended = (this.lowSince !== -Infinity && t - this.lowSince >= 60) || duration > 1300;
    if (!ended) return null;
    const samples = this.active;
    this.active = null;
    this.refractoryUntil = t + 300;
    let path = 0;
    for (let i = 1; i < samples.length; i++) path += Math.hypot(samples[i].g.x - samples[i - 1].g.x, samples[i].g.y - samples[i - 1].g.y, samples[i].g.z - samples[i - 1].g.z);
    // A defensive push is short and slow but clearly forward (toward the bowler); anything else must travel far enough.
    const forwardPush = samples[samples.length - 1].g.z - samples[0].g.z > 0.25 && path >= 0.3;
    if (peak < start * (forwardPush ? 0.8 : 1.1) || (path < th.minPath / sens && !forwardPush)) return null; // fidget / small adjustment
    return classify(samples, path);
  }
}

function classify(samples: S[], path: number): NaturalSwingEvent {
  const first = samples[0], last = samples[samples.length - 1];
  const peakS = samples.reduce((a, b) => (b.speed > a.speed ? b : a));
  // Strike phase: from the top of any backlift (highest point BEFORE the swing's lowest point) to the end.
  const iLow = samples.reduce((bi, s, i) => (s.g.y < samples[bi].g.y ? i : bi), 0);
  const iTop = samples.slice(0, iLow + 1).reduce((bi, s, i) => (s.g.y > samples[bi].g.y ? i : bi), 0);
  const strike = samples.slice(iTop);
  const s0 = strike[0];
  const minV = Math.min(...strike.map(s => s.g.y));
  const du = last.g.x - s0.g.x, dd = last.g.z - s0.g.z, rise = last.g.y - minV;
  const delta = { x: last.g.x - first.g.x, y: last.g.y - first.g.y, z: last.g.z - first.g.z };
  const peakSpeed = peakS.speed;
  // Height of the hands while they travel sideways (lateral-speed-weighted): separates cut/cover and hook/pull.
  let wsum = 0, hsum = 0;
  for (let i = 1; i < samples.length; i++) { const w = Math.abs(samples[i].g.x - samples[i - 1].g.x); wsum += w; hsum += w * (samples[i].g.y + samples[i - 1].g.y) / 2; }
  const sideHeight = wsum > 1e-6 ? hsum / wsum : minV;
  let shot: NaturalShot, margin: number;
  const m = (x: number, th: number, scale = 0.5) => Math.min(1, Math.abs(x - th) / scale);
  if (peakSpeed < 2.6 && path < 1.1) { shot = 'defend'; margin = m(peakSpeed, 2.6, 1.2); }
  else if (du >= 0.45 && dd < -0.45) { shot = 'late-cut'; margin = Math.min(m(du, 0.45), m(dd, -0.45, 0.3)); }
  else if (minV < -1.4 && rise > 1.2 && Math.abs(du) < 0.6) { shot = 'scoop'; margin = Math.min(m(rise, 1.2), m(Math.abs(du), 0.6, 0.3)); }
  else if (minV < -1.4 && Math.abs(du) >= 0.5) { shot = du < 0 ? 'sweep' : 'reverse-sweep'; margin = Math.min(m(Math.abs(du), 0.5), m(minV, -1.4, 0.3)); }
  else if (du <= -0.55) {
    if (sideHeight > -0.3) { shot = 'hook'; margin = Math.min(m(du, -0.55), m(sideHeight, -0.3, 0.25)); }
    else if (path < 1.5 && peakSpeed < 4.2) { shot = 'flick'; margin = Math.min(m(path, 1.5), m(peakSpeed, 4.2, 1)); }
    else { shot = 'pull'; margin = Math.min(m(du, -0.55), m(sideHeight, -0.3, 0.25)); }
  } else if (du >= 0.55) {
    if (sideHeight > -0.62) { shot = 'cut'; margin = Math.min(m(sideHeight, -0.62, 0.2), m(du, 0.55)); }
    else { shot = 'cover'; margin = Math.min(m(du, 0.55), m(sideHeight, -0.62, 0.2)); }
  } else if (last.g.y > 0.3 && minV < -0.7) { shot = 'loft'; margin = Math.min(m(last.g.y, 0.3), m(Math.abs(du), 0.55, 0.3)); }
  else if (Math.abs(du) < 0.55) { shot = 'straight'; margin = m(Math.abs(du), 0.55, 0.3); }
  else { shot = 'unclassified'; margin = 0; }
  const confidence = Math.round((0.45 + 0.55 * margin) * 100) / 100;
  return {
    startTime: first.t, peakTime: peakS.t, endTime: last.t, shot, confidence,
    power: Math.min(1, Math.max(0.15, (peakSpeed - 2) / 8)), peakSpeed, delta,
  };
}
