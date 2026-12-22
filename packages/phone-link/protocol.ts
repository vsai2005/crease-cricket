/**
 * Free-Style phase 1-2 (docs/FREESTYLE_PLAN.md): the phone-as-bat link, shared by the phone page, the relay and the
 * game. No DOM or Node APIs here, so every part is unit-testable.
 *
 * Frames: phone -> Earth (east, north, up) from deviceorientation; game: x right, y up, z toward the camera (the
 * camera sits behind the batter looking down the pitch, so "toward the screen" = toward the bowler = -z).
 */
export type Quat = readonly [number, number, number, number]; // x, y, z, w
export type Vec3 = { x: number; y: number; z: number };

/** Phone -> game messages. `ts` is the phone's performance.now() (ms) when the sample was taken. */
export type PhoneMsg =
  | { t: 's'; session?: string; seq: number; ts: number; q: Quat; r: readonly [number, number, number]; /** The thumb is held on the pad: play it in the air. */ hold?: boolean }
  | { t: 'pong'; session?: string; a: number; b: number }
  | { t: 'cal'; session?: string }
  /** A tap on the pad: the next ball, please. */
  | { t: 'go'; session?: string };
/** Game -> phone messages. */
export type GameMsg = { t:'received'; session:string; ts:number; calibrated:boolean; /** The phone alone is the bat: no camera takes part. */ solo?:boolean } | { t: 'ping'; a: number } | { t: 'calibrated'; session?: string; ok: boolean } | { t: 'buzz'; session?: string; ms: number; at:number; edge:boolean };

export const MAX_MESSAGE_BYTES = 512;
export const ROOM_RE = /^\d{4}$/;

const fin = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const finArr = (v: unknown, n: number): v is number[] => Array.isArray(v) && v.length === n && v.every(fin);

/** Parse and validate a phone message (untrusted network input). Null for anything malformed or out of range. */
export function parsePhoneMsg(raw: string): PhoneMsg | null {
  if (typeof raw !== 'string' || raw.length > MAX_MESSAGE_BYTES) return null;
  let m: unknown;
  try { m = JSON.parse(raw); } catch { return null; }
  if (!m || typeof m !== 'object') return null;
  const o = m as Record<string, unknown>;
  if (o.session !== undefined && (typeof o.session !== 'string' || !/^[a-f0-9]{16}$/.test(o.session))) return null;
  const session = o.session as string | undefined;
  if (o.t === 's') {
    if (!fin(o.seq) || !Number.isSafeInteger(o.seq) || o.seq < 0 || !fin(o.ts) || !finArr(o.q, 4) || !finArr(o.r, 3)) return null;
    const q = o.q as number[], n = Math.hypot(q[0], q[1], q[2], q[3]);
    if (n < 0.5 || n > 1.5) return null;
    const r = o.r as number[];
    if (r.some(v => Math.abs(v) > 20000)) return null; // deg/s: beyond any phone gyro range
    return { t: 's', session, seq: o.seq, ts: o.ts, q: [q[0] / n, q[1] / n, q[2] / n, q[3] / n], r: [r[0], r[1], r[2]], ...(o.h === 1 && { hold: true }) };
  }
  if (o.t === 'pong') return fin(o.a) && fin(o.b) ? { t: 'pong', session, a: o.a, b: o.b } : null;
  if (o.t === 'cal' || o.t === 'go') return { t: o.t, session };
  return null;
}

/** W3C deviceorientation (degrees) to a quaternion: R = Rz(alpha) * Rx(beta) * Ry(gamma), device -> Earth. */
export function eulerToQuat(alphaDeg: number, betaDeg: number, gammaDeg: number): Quat {
  const d = Math.PI / 360; // half-angle in radians per degree
  const cz = Math.cos(alphaDeg * d), sz = Math.sin(alphaDeg * d);
  const cx = Math.cos(betaDeg * d), sx = Math.sin(betaDeg * d);
  const cy = Math.cos(gammaDeg * d), sy = Math.sin(gammaDeg * d);
  // qz * qx * qy
  const w = cz * cx * cy - sz * sx * sy;
  const x = cz * sx * cy - sz * cx * sy;
  const y = cz * cx * sy + sz * sx * cy;
  const z = sz * cx * cy + cz * sx * sy;
  return [x, y, z, w];
}

/** Rotate v by unit quaternion q. */
export function rotate(q: Quat, v: readonly [number, number, number]): [number, number, number] {
  const [x, y, z, w] = q, [vx, vy, vz] = v;
  const tx = 2 * (y * vz - z * vy), ty = 2 * (z * vx - x * vz), tz = 2 * (x * vy - y * vx);
  return [vx + w * tx + (y * tz - z * ty), vy + w * ty + (z * tx - x * tz), vz + w * tz + (x * ty - y * tx)];
}

/** The bat's axis in the phone's frame: the top of the phone points toward the blade when gripped like a handle. */
export const BAT_AXIS: readonly [number, number, number] = [0, 1, 0];

/**
 * Orientation model: calibrate once with the phone held like a bat pointing at the screen; afterwards batDir() gives
 * the bat's direction in game coordinates.
 */
export class PhoneBatModel {
  /** Unit horizontal heading (east, north) of "toward the screen", or null before calibration. */
  private fwd: { e: number; n: number } | null = null;
  get calibrated() { return this.fwd !== null; }
  /** Calibrate from the current orientation. Fails (false) when the phone is not roughly level (within ~50 deg). */
  calibrate(q: Quat): boolean {
    const [e, n, u] = rotate(q, BAT_AXIS), h = Math.hypot(e, n);
    if (h < 0.64 || Math.abs(u) > 0.77) return false;
    this.fwd = { e: e / h, n: n / h };
    return true;
  }
  reset() { this.fwd = null; }
  /** Earth (east, north, up) vector -> game frame. */
  toGame(v: readonly [number, number, number]): Vec3 {
    const f = this.fwd ?? { e: 0, n: 1 }, r = { e: f.n, n: -f.e }; // room-right is forward turned clockwise
    return { x: v[0] * r.e + v[1] * r.n, y: v[2], z: -(v[0] * f.e + v[1] * f.n) };
  }
  /** Unit bat direction (grip -> toe) in game coordinates, or null before calibration. */
  batDir(q: Quat): Vec3 | null {
    if (!this.fwd) return null;
    const g = this.toGame(rotate(q, BAT_AXIS)), n = Math.hypot(g.x, g.y, g.z) || 1;
    return { x: g.x / n, y: g.y / n, z: g.z / n };
  }
}

/**
 * NTP-style clock alignment over the link: the game sends ping(a = game ms), the phone answers pong(a, b = phone ms),
 * received at game ms c. offset = b - (a + c) / 2, taken from the lowest round trip of the recent exchanges.
 */
export class ClockSync {
  private samples: { rtt: number; offset: number }[] = [];
  reset() { this.samples = []; }
  add(a: number, b: number, c: number): void {
    const rtt = c - a;
    if (!(rtt >= 0) || rtt > 2000) return;
    this.samples.push({ rtt, offset: b - (a + c) / 2 });
    if (this.samples.length > 20) this.samples.shift();
  }
  get ready() { return this.samples.length > 0; }
  /** Phone clock minus game clock (ms), from the lowest-RTT exchange. */
  get offset(): number { let best = this.samples[0]; for (const s of this.samples) if (s.rtt < best.rtt) best = s; return best?.offset ?? 0; }
  get rtt(): number { return this.samples.length ? Math.min(...this.samples.map(s => s.rtt)) : NaN; }
  /** A phone timestamp on the game's clock. */
  toGame(phoneMs: number): number { return phoneMs - this.offset; }
}

/** A swing from the phone's gyroscope (times on the phone clock, ms). */
export interface PhoneSwing { startTime: number; peakTime: number; endTime: number; peakDps: number; power: number }

/**
 * Gyro swing detector: a swing starts when the rotation rate passes `start` deg/s, peaks, and ends when it drops
 * below 35% of the peak (or after maxMs). Only peaks above `minPeak` count; a cooldown stops one swing counting twice.
 */
export class PhoneSwingDetector {
  private cur: { start: number; peak: number; peakT: number } | null = null;
  private lastEnd = -Infinity;
  private readonly start: number; private readonly minPeak: number; private readonly maxMs: number; private readonly cooldownMs: number;
  constructor(start = 220, minPeak = 380, maxMs = 650, cooldownMs = 450) { this.start = start; this.minPeak = minPeak; this.maxMs = maxMs; this.cooldownMs = cooldownMs; }
  /** Start time (phone ms) of a swing in progress, or null. */
  get confirmedStart() { return this.cur && this.cur.peak >= this.minPeak ? this.cur.start : null; }
  get startedAt(): number | null { return this.cur ? this.cur.start : null; }
  push(ts: number, dps: number): PhoneSwing | null {
    if (!Number.isFinite(ts) || !Number.isFinite(dps)) return null;
    if (!this.cur) {
      if (dps >= this.start && ts - this.lastEnd >= this.cooldownMs) this.cur = { start: ts, peak: dps, peakT: ts };
      return null;
    }
    const c = this.cur;
    if (dps > c.peak) { c.peak = dps; c.peakT = ts; }
    if (dps < c.peak * 0.35 || ts - c.start > this.maxMs) {
      this.cur = null; this.lastEnd = ts;
      if (c.peak < this.minPeak) return null;
      return { startTime: c.start, peakTime: c.peakT, endTime: ts, peakDps: c.peak, power: Math.max(0.35, Math.min(1, (c.peak - 300) / 1200)) };
    }
    return null;
  }
  reset() { this.cur = null; this.lastEnd = -Infinity; }
}

/** Gyro magnitude (deg/s) from devicemotion rotationRate (alpha, beta, gamma). */
export const gyroMagnitude = (r: readonly [number, number, number]) => Math.hypot(r[0], r[1], r[2]);
