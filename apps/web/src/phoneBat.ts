/**
 * Free-Style phase 2 (docs/FREESTYLE_PLAN.md): the game's end of the phone link. Receives the phone's orientation and
 * gyro through the LAN relay, aligns clocks, maps orientation to the bat direction and detects swings from the gyro.
 * Times handed to callbacks are on this page's performance.now() clock (ms), i.e. when the phone sampled them.
 */
import { SampleTiming } from '../../../packages/motion/quality';
import { ClockSync, gyroMagnitude, parsePhoneMsg, PhoneBatModel, PhoneSwingDetector, type PhoneSwing, type Vec3 } from '../../../packages/phone-link/protocol';

export type PhoneLinkState = 'connecting' | 'waiting-phone' | 'linked' | 'calibrated' | 'closed';
export interface PhoneLinkCallbacks {
  onState?(s: PhoneLinkState): void;
  /** Bat direction (unit, grip -> toe, game frame) sampled at `atMs`. Only after calibration. */
  onDir?(dir: Vec3, atMs: number): void;
  /** A gyro swing, times converted to this page's clock. Only after calibration. */
  /** `tipVel`: the bat's sweet-spot velocity (game frame, m/s) around the gyro peak, when it could be measured. */
  onSwing?(s: PhoneSwing & { tipVel: Vec3 | null }): void;
  /** A swing just started (gyro over its start threshold): its start, the predicted peak (game clock) and the
   * sweet-spot velocity so far. Lets the game commit the hit early so the drawn bat can meet the ball. */
  onSwingStart?(s: { startTime: number; predictedPeak: number; tipVel: Vec3 | null }): void;
}

/** Random 4-digit room code. */
export const newRoom = () => String(1000 + Math.floor(Math.random() * 9000));

/** How long without a phone sample before the phone counts as gone (the camera bat takes over again). */
export const PHONE_STALE_MS = 300;
/** Distance from the swing's axis to the sweet spot (m): bat + forearms turning with the body. */
export const SWEET_LEVER_M = 1.1;
/** Typical time from a swing crossing the start threshold to its peak (ms, phone gyro). */
export const START_TO_PEAK_MS = 70;

/** Sweet-spot velocity from bat directions around `t` (phone ms): direction change per second x lever. */
export function tipVelocity(recent: readonly { ts: number; dir: Vec3 }[], t: number, half = 25): Vec3 | null {
  let a: { ts: number; dir: Vec3 } | null = null, b: { ts: number; dir: Vec3 } | null = null;
  for (const r of recent) { if (r.ts <= t - half && (!a || r.ts > a.ts)) a = r; if (r.ts >= t + half && (!b || r.ts < b.ts)) b = r; }
  if (!a || !b || b.ts - a.ts > 200) return null;
  const dt = (b.ts - a.ts) / 1000;
  return { x: (b.dir.x - a.dir.x) / dt * SWEET_LEVER_M, y: (b.dir.y - a.dir.y) / dt * SWEET_LEVER_M, z: (b.dir.z - a.dir.z) / dt * SWEET_LEVER_M };
}

export class PhoneBatLink {
  readonly timing = new SampleTiming();
  readonly model = new PhoneBatModel();
  readonly clock = new ClockSync();
  private swings = new PhoneSwingDetector();
  private ws: WebSocket | null = null;
  private pinger = 0;
  private lastQ: [number, number, number, number] | null = null;
  private lastSeq = -1;
  private stopped = false;
  private retry = 0;
  private recent: { ts: number; dir: Vec3 }[] = [];
  state: PhoneLinkState = 'connecting';
  lastSampleAt = -Infinity;
  hz = 0;
  private count = 0; private countFrom = performance.now();
  constructor(readonly room: string, private cb: PhoneLinkCallbacks = {}) {}

  get active(): boolean { return this.state === 'calibrated' && performance.now() - this.lastSampleAt < PHONE_STALE_MS; }

  connect(): void {
    const ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/phone-link?room=${this.room}&role=game`);
    this.ws = ws; this.set('connecting');
    ws.onopen = () => { this.set('waiting-phone'); this.ping(); this.pinger = window.setInterval(() => this.ping(), 1000); };
    // Realism loop 4: reconnect by itself (Wi-Fi blip, preview restart); the calibration is kept.
    ws.onclose = () => { window.clearInterval(this.pinger); if (this.ws === ws) { this.set('closed'); if (!this.stopped) this.retry = window.setTimeout(() => { if (!this.stopped) this.connect(); }, 1500); } };
    ws.onmessage = e => this.receive(String(e.data));
  }
  close(): void { this.stopped = true; window.clearTimeout(this.retry); window.clearInterval(this.pinger); const ws = this.ws; this.ws = null; ws?.close(); this.set('closed'); }
  /** Recalibrate from the phone's current orientation (same as the phone's Calibrate button). */
  calibrate(): boolean {
    const ok = !!this.lastQ && this.model.calibrate(this.lastQ);
    if (ok) { this.swings.reset(); this.set('calibrated'); }
    this.send({ t: 'calibrated', ok });
    return ok;
  }

  private set(s: PhoneLinkState) { if (this.state !== s) { this.state = s; this.cb.onState?.(s); } }
  /** Vibrate the phone briefly (contact feel; Android only, iPhone has no web vibration). */
  buzz(ms: number): void { this.send({ t: 'buzz', ms: Math.max(5, Math.min(80, Math.round(ms))) }); }
  private send(m: unknown) { if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(m)); }
  private ping() { this.send({ t: 'ping', a: performance.now() }); }

  /** Handle one message (public for tests). */
  receive(raw: string, now = performance.now()): void {
    const m = parsePhoneMsg(raw);
    if (!m) return;
    if (m.t === 'pong') { this.clock.add(m.a, m.b, now); return; }
    if (m.t === 'cal') { this.calibrate(); return; }
    if (m.seq <= this.lastSeq && this.lastSeq - m.seq < 1000) return; // duplicate / out of order (a phone restart resets seq)
    this.lastSeq = m.seq;
    this.lastQ = [m.q[0], m.q[1], m.q[2], m.q[3]];
    if (this.state === 'waiting-phone' || this.state === 'connecting' || this.state === 'closed') this.set(this.model.calibrated ? 'calibrated' : 'linked');
    this.timing.add(now, this.clock.ready ? now - this.clock.toGame(m.ts) : null);
    this.lastSampleAt = now;
    this.count++; if (now - this.countFrom >= 1000) { this.hz = Math.round(this.count * 1000 / (now - this.countFrom)); this.count = 0; this.countFrom = now; }
    if (!this.model.calibrated) return;
    // On the game clock when sampled; never in the future, never older than 0.5 s (a bad clock estimate).
    const at = this.clock.ready ? Math.min(now, Math.max(now - 500, this.clock.toGame(m.ts))) : now;
    const dir = this.model.batDir(m.q);
    if (dir) { this.cb.onDir?.(dir, at); this.recent.push({ ts: m.ts, dir }); if (this.recent.length > 40) this.recent.shift(); }
    const wasActive = this.swings.startedAt !== null;
    const sw = this.swings.push(m.ts, gyroMagnitude(m.r));
    const shift = (t: number) => (this.clock.ready ? Math.min(now, this.clock.toGame(t)) : now - (m.ts - t));
    const started = this.swings.startedAt;
    if (!wasActive && started !== null) {
      // The peak is still ahead: not clamped to now.
      const toGame = (t: number) => (this.clock.ready ? this.clock.toGame(t) : now + (t - m.ts));
      this.cb.onSwingStart?.({ startTime: shift(started), predictedPeak: toGame(started + START_TO_PEAK_MS), tipVel: tipVelocity(this.recent, m.ts - 16, 16) });
    }
    if (sw) {
      this.cb.onSwing?.({ ...sw, startTime: shift(sw.startTime), peakTime: shift(sw.peakTime), endTime: shift(sw.endTime), tipVel: tipVelocity(this.recent, sw.peakTime) });
    }
  }
}

/**
 * The camera grip for 60 Hz phone samples. The camera updates the grip ~10 times a second; using the latest value
 * makes the grip jump at every camera frame, which the engine rightly rejects as an impossible acceleration (and the
 * drawn bat stutters). The follower glides from where it is now to each new camera grip over one camera interval, so
 * the grip is continuous (about one camera interval behind; the phone gives the fast part, the bat's direction).
 */
export class GripFollower {
  private from: Vec3 | null = null; private to: Vec3 | null = null; private start = 0; private span = 100; private lastPush = -Infinity;
  /** A new camera grip, at wall time `t` (ms, when it arrived). */
  push(p: Vec3, t: number): void {
    if (!Number.isFinite(t) || ![p.x, p.y, p.z].every(Number.isFinite)) return;
    const cur = this.at(t) ?? p;
    if (Number.isFinite(this.lastPush) && t > this.lastPush) this.span = Math.max(40, Math.min(250, t - this.lastPush));
    this.lastPush = t; this.from = { ...cur }; this.to = { ...p }; this.start = t;
  }
  /** The grip for a phone sample at wall time `t` (ms), or null before any camera grip. */
  at(t: number): Vec3 | null {
    if (!this.from || !this.to) return null;
    const k = Math.max(0, Math.min(1, (t - this.start) / this.span)), f = this.from, g = this.to;
    return { x: f.x + (g.x - f.x) * k, y: f.y + (g.y - f.y) * k, z: f.z + (g.z - f.z) * k };
  }
  reset(): void { this.from = this.to = null; this.lastPush = -Infinity; }
}
