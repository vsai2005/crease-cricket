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
  /** Depth-led blocks are useful for feedback but require physical bat contact. */
  physicalOnly?: boolean;
  /** 0..1 from peak hand speed. */
  power: number;
  peakSpeed: number;
  /** Net hand displacement over the swing (body coordinates). */
  delta: Vec3;
  /** Furthest distance the hands travelled from the swing's start (torso lengths). */
  excursion?: number;
}

/**
 * Per-mode thresholds in torso lengths. Tuned against REAL camera jitter (MediaPipe wrists on a still person move
 * ~0.02-0.06 of the image per frame): start speed is on a smoothed grip, and a swing must reach a minimum EXCURSION
 * (furthest distance from where it began). Jitter builds path length but no excursion; swings do the opposite.
 */
const THRESHOLDS: Record<MovementMode, { start: number; minExcursion: number }> = {
  compact: { start: 1.3, minExcursion: 0.6 },
  full: { start: 1.5, minExcursion: 0.8 },
};

type S = { t: number; g: Vec3; speed: number; single: boolean };

export class SwingIntent {
  private ring: S[] = [];
  private active: S[] | null = null;
  private lowSince = -Infinity;
  private refractoryUntil = -Infinity;
  private lastT = -Infinity;
  private smooth: Vec3 | null = null;
  private prevSmooth: Vec3 | null = null;
  private speed = 0;
  private above = 0;
  private lastHands = 2;
  private recovering = false;
  private calmSince = -Infinity;
  /** Learned noise floor: typical smoothed hand speed while NOT swinging (torso lengths/s). */
  private idleSpeed = 0.5; // cautious prior until learned
  sensitivity = 1;
  constructor(private movement: MovementMode = 'compact', private control: ControlMode = 'easy') {}
  get swinging() { return this.active !== null; }
  reset() { this.recovering = false; this.calmSince = -Infinity; this.ring = []; this.active = null; this.smooth = this.prevSmooth = null; this.speed = 0; this.above = 0; this.lowSince = -Infinity; }
  /** New player / new session: forget the learned noise floor too. */
  forget() { this.reset(); this.lastT = this.refractoryUntil = -Infinity; this.lastHands = 2; this.idleSpeed = 0.5; }

  push(pose: BatPose): NaturalSwingEvent | null {
    const t = pose.timestamp;
    if (!(t > this.lastT)) return null;
    const dt = t - this.lastT;
    if (!pose.trusted) { this.reset(); this.lastT = t; return null; }
    if (dt > 600) this.reset();
    // A change in how many hands are seen can shift the estimate; never read that as hand speed.
    if (pose.handsSeen !== this.lastHands) { this.lastHands = pose.handsSeen; this.smooth = this.prevSmooth = null; this.speed = 0; }
    this.lastT = t;
    // Extra smoothing for intent only (the displayed bat keeps its own low-lag filter). Time-constant ~60 ms.
    const a = this.smooth ? 1 - Math.exp(-dt / 60) : 1;
    const g = this.smooth ? { x: this.smooth.x + (pose.grip.x - this.smooth.x) * a, y: this.smooth.y + (pose.grip.y - this.smooth.y) * a, z: this.smooth.z + (pose.grip.z - this.smooth.z) * a } : { ...pose.grip };
    this.prevSmooth = this.smooth; this.smooth = g;
    this.speed = this.prevSmooth ? Math.hypot(g.x - this.prevSmooth.x, g.y - this.prevSmooth.y, g.z - this.prevSmooth.z) / (dt / 1000) : 0;
    // When a shot finishes above the shoulders, lowering the bat is recovery.
    // Re-arm after a short quiet hold, or on timeout for a changed stance.
    if (this.recovering) {
      if (this.speed > .9 || g.y > -.25) this.calmSince=-Infinity;
      else if (!Number.isFinite(this.calmSince)) this.calmSince=t;
      if ((!Number.isFinite(this.calmSince) || t-this.calmSince<120) && t<this.refractoryUntil+1400) return null;
      this.recovering=false; this.ring=[];
    }
    const s: S = { t, g, speed: this.speed, single:pose.handsSeen===1 };
    this.ring.push(s); while (this.ring.length && t - this.ring[0].t > 1200) this.ring.shift();
    // A controlled press can be too slow to arm the speed detector. Confirm
    // sustained forward travel without converting depth-only motion into a hit.
    if (this.control !== 'natural' && t >= this.refractoryUntil && pose.dir.y < -.75 &&
        !s.single && this.speed < 1.2 && this.ring.length >= 5 && t-this.ring[0].t >= 350) {
      const block = forwardPress(this.ring);
      if (block) {
        this.active = null;
        this.above = 0;
        this.ring = [];
        this.refractoryUntil = t + 300;
        return block;
      }
    }
    const th = THRESHOLDS[this.movement], sens = Math.min(1.8, Math.max(0.6, this.sensitivity)) * (this.control === 'beginner' ? 1.45 : this.control === 'easy' ? 1.25 : 1); // assisted levels: smaller swings count
    // Never trigger on what this player's camera produces when they stand still.
    const start = Math.max(th.start / sens, this.idleSpeed * 2.4);
    if (!this.active) {
      // Never teach the noise floor the opening frames of a deliberate swing.
      if (this.prevSmooth && this.speed < start) {
        const weight = 1 - Math.exp(-dt / 650);
        this.idleSpeed += (Math.min(this.speed, 3) - this.idleSpeed) * weight;
      }
      this.above = this.speed >= start ? this.above + 1 : 0;
      // Sustained: two poses above threshold, or one at slow pose rates (>= 110 ms apart).
      if (t < this.refractoryUntil || !(this.above >= 2 || (this.above >= 1 && dt >= 110))) return null;
      // At 12 Hz one frame can span most of the backlift. Include the
      // stance before the reversal, but never reach into an earlier stroke.
      const preRoll = Math.min(380, Math.max(200 + dt, 4 * dt + 1));
      this.active = this.ring.filter(x => t - x.t <= preRoll && x.t >= this.refractoryUntil - 300);
      this.lowSince = -Infinity;
      return null;
    }
    this.active.push(s);
    const peak = Math.max(...this.active.map(x => x.speed));
    const duration = t - this.active[0].t;
    if (this.speed < Math.max(0.45, peak * 0.3)) { if (this.lowSince === -Infinity) this.lowSince = t; }
    else this.lowSince = -Infinity;
    const timedOut = duration > 1300;
    // A brief pause on the backlift is common. Only shorten the settling
    // window once the stroke has developed and speed has fallen decisively.
    const settle = duration < 450 ? 110 : this.speed < peak*.18 ? 30 : 60;
    const ended = (this.lowSince !== -Infinity && t - this.lowSince >= settle) || timedOut;
    if (!ended) return null;
    const samples = this.active;
    const history = this.ring;
    this.ring = [];
    this.active = null; this.above = 0;
    this.refractoryUntil = t + 300;
    // Real swings finish well inside a second; a "swing" that never settles is drift + jitter.
    if (timedOut) return null;
    const g0 = samples[0].g;
    let path = 0, excursion = 0, planar = 0;
    for (let i = 1; i < samples.length; i++) {
      path += Math.hypot(samples[i].g.x - samples[i - 1].g.x, samples[i].g.y - samples[i - 1].g.y, samples[i].g.z - samples[i - 1].g.z);
      planar=Math.max(planar,Math.hypot(samples[i].g.x-g0.x,samples[i].g.y-g0.y));
      // Depth (z) is MediaPipe's least reliable axis: half weight, so depth jitter alone cannot make a swing.
      excursion = Math.max(excursion, Math.hypot(samples[i].g.x - g0.x, samples[i].g.y - g0.y, (samples[i].g.z - g0.z) * 0.5));
    }
    // In assisted modes a controlled forward press with a downward blade can be labelled without
    // granting an assisted hit from uncertain monocular depth.
    const dz=g.z-g0.z;
    if (this.control !== 'natural' && pose.handsSeen===2 && pose.dir.y<-.75 && peak<3 && dz>.39 && dz/path>.78
        && Math.hypot(g.x-g0.x,g.y-g0.y)<.2 && duration>=220 && duration<=900) {
      return {...classify(samples,path),shot:'defend',confidence:.65,physicalOnly:true,excursion};
    }
    // A noisy speed spike can end the active window early. Recheck the
    // continuous two-hand path, including the stance before the trigger.
    if (this.control !== 'natural' && pose.handsSeen===2 && pose.dir.y<-.75 && planar<.28) {
      const press=forwardPress(history);
      if (press) return press;
    }
    // Otherwise: clearly faster than the trigger AND far enough from where it started (jitter / fidgets fail both).
    const shortFlick = this.control!=='natural' && g.x-g0.x<=-.55 && Math.abs(dz)<.3 &&
      duration>=300 && duration<=950 && samples.every(p=>!p.single && p.g.y<-.7 && p.g.y> -1.4);
    if (peak < start * 1.3 || (excursion < th.minExcursion / sens && !shortFlick)) return null;
    // One hidden wrist makes depth and hand swaps unreliable. Require a
    // visible sweep in the image plane before awarding timing assistance.
    if (samples.some(x=>x.single) && planar < th.minExcursion / sens * 1.15) {
      this.ring=[]; this.refractoryUntil=t;
      return null;
    }
    this.recovering = g.y>0 && g.y-g0.y>.4;
    this.calmSince=-Infinity;
    return { ...classify(samples, path), excursion };
  }
}

function forwardPress(history:S[]): NaturalSwingEvent | null {
  const end=history[history.length-1], t=end.t;
  let i=0;
  while (t-history[i].t>900) i++;
  if (end.g.y>-.55) return null;
  // Ignore stillness and unrelated motion before the press. A low-rate
  // camera can have a rejected observation before the relevant movement.
  for (let j=history.length-1;j>=i;j--) {
    if (history[j].single || history[j].speed>3.5) { i=j+1; break; }
    if (j>i && history[j].t-history[j-1].t>170) { i=j; break; }
  }
  if(history.length-i<5)return null;
  const first=history[i];
  if (t-first.t<350 || end.g.z-first.g.z<.4) return null;
  // Use progress across the window rather than total path length. Small
  // depth jitter accumulates into a long path on high-rate cameras.
  let middle=false, settled=false;
  const dz=end.g.z-first.g.z;
  for (let j=i;j<history.length;j++) {
    const p=history[j], progress=(p.g.z-first.g.z)/dz;
    if (Math.hypot(p.g.x-first.g.x,p.g.y-first.g.y)>.24 ||
        progress<-.2 || progress>1.2) return null;
    if (progress>.2 && progress<.8) middle=true;
    if (t-p.t>=55 && t-p.t<=180 && progress>.82) settled=true;
  }
  if (!middle || !settled) return null;
  const samples=history.slice(i);
  return {...classify(samples,dz),shot:'defend',confidence:.6,physicalOnly:true,excursion:dz*.5};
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
  // For a low, level stroke, noise can put the apparent backlift at the
  // very end. Use total travel across the body before calling it a block.
  const lowFlick = delta.x <= -.55 && delta.x > -1.3 && Math.abs(delta.z)<.4 &&
    samples.every(s=>s.g.y < -.7 && s.g.y > -1.4);
  if (lowFlick) { shot='flick'; margin=Math.min(m(delta.x,-.55),m(delta.x,-1.3)); }
  else if (peakSpeed < 2.6 && path < 1.1) { shot = 'defend'; margin = m(peakSpeed, 2.6, 1.2); }
  // Depth alone cannot distinguish a cut from a late cut. A late cut
  // finishes low, while a normal cut can also move away from the camera.
  else if (du >= 0.45 && dd < -0.45 && last.g.y < -.85) { shot = 'late-cut'; margin = Math.min(m(du, 0.45), m(dd, -0.45, 0.3)); }
  // Sparse samples can miss the bottom of a scoop. Allow a shallower
  // minimum only with a clear rise and a finish back toward the keeper.
  else if ((minV < -1.4 || (minV < -1.15 && dd < -.45)) && rise > 1.2 && Math.abs(du) < 0.6) { shot = 'scoop'; margin = Math.min(m(rise, 1.2), m(Math.abs(du), 0.6, 0.3)); }
  else if (minV < -1.4 && Math.abs(du) >= 0.5) { shot = du < 0 ? 'sweep' : 'reverse-sweep'; margin = Math.min(m(Math.abs(du), 0.5), m(minV, -1.4, 0.3)); }
  else if (du <= -0.55) {
    if (sideHeight > -0.3 || (last.g.y > -.1 && samples.some(s=>s.g.y>0))) { shot = 'hook'; margin = Math.min(m(du, -0.55), m(sideHeight, -0.3, 0.25)); }
    else if ((path < 1.5 || (sideHeight < -.75 && last.g.y < -.7)) && Math.abs(du) < 1.1) { shot = 'flick'; margin = Math.min(m(path, 1.5), m(du, -1.1, .4)); }
    else { shot = 'pull'; margin = Math.min(m(du, -0.55), m(sideHeight, -0.3, 0.25)); }
  } else if (du >= 0.55) {
    // A cover drive dips below the waist after backlift and rises into
    // the finish. Faster lateral travel can bias mean height toward a cut.
    // The initial stance can be lower than the strike, especially when
    // the camera misses contact. Find the dip after the lift separately.
    const lift=samples.reduce((best,s,i)=>s.g.y>samples[best].g.y?i:best,0);
    const high=samples[lift].g;
    const dip=samples.slice(lift).reduce((low,s)=>Math.min(low,s.g.y),high.y);
    const drive = high.y-dip > .25 && last.g.y-dip > .08 && last.g.z-high.z > .3;
    if (sideHeight > -0.62 && !drive) { shot = 'cut'; margin = Math.min(m(sideHeight, -0.62, 0.2), m(du, 0.55)); }
    else { shot = 'cover'; margin = Math.min(m(du, 0.55), m(sideHeight, -0.62, 0.2)); }
  // A marginal high finish needs a second observation before adding loft.
  } else if (last.g.y > 0.3 && minV < -0.7 && (last.g.y > .5 || samples[samples.length-2]?.g.y > .3)) { shot = 'loft'; margin = Math.min(m(last.g.y, 0.3), m(Math.abs(du), 0.55, 0.3)); }
  else if (Math.abs(du) < 0.55) { shot = 'straight'; margin = m(Math.abs(du), 0.55, 0.3); }
  else { shot = 'unclassified'; margin = 0; }
  const confidence = Math.round((0.45 + 0.55 * margin) * 100) / 100;
  return {
    startTime: first.t, peakTime: peakS.t, endTime: last.t, shot, confidence,
    power: Math.min(1, Math.max(0.15, (peakSpeed - 2) / 8)), peakSpeed, delta,
  };
}
