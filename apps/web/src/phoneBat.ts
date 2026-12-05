/**
 * Free-Style phase 2 (docs/FREESTYLE_PLAN.md): the game's end of the phone link. Receives the phone's orientation and
 * gyro through the LAN relay, aligns clocks, maps orientation to the bat direction and detects swings from the gyro.
 * Times handed to callbacks are on this page's performance.now() clock (ms), i.e. when the phone sampled them.
 */
import { ClockSync, gyroMagnitude, parsePhoneMsg, PhoneBatModel, PhoneSwingDetector, type PhoneSwing, type Vec3 } from '../../../packages/phone-link/protocol';

export type PhoneLinkState = 'connecting' | 'waiting-phone' | 'linked' | 'calibrated' | 'closed';
export interface PhoneLinkCallbacks {
  onState?(s: PhoneLinkState): void;
  /** Bat direction (unit, grip -> toe, game frame) sampled at `atMs`. Only after calibration. */
  onDir?(dir: Vec3, atMs: number): void;
  /** A gyro swing, times converted to this page's clock. Only after calibration. */
  onSwing?(s: PhoneSwing): void;
}

/** Random 4-digit room code. */
export const newRoom = () => String(1000 + Math.floor(Math.random() * 9000));

/** How long without a phone sample before the phone counts as gone (the camera bat takes over again). */
export const PHONE_STALE_MS = 300;

export class PhoneBatLink {
  readonly model = new PhoneBatModel();
  readonly clock = new ClockSync();
  private swings = new PhoneSwingDetector();
  private ws: WebSocket | null = null;
  private pinger = 0;
  private lastQ: [number, number, number, number] | null = null;
  private lastSeq = -1;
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
    ws.onclose = () => { window.clearInterval(this.pinger); if (this.ws === ws) this.set('closed'); };
    ws.onmessage = e => this.receive(String(e.data));
  }
  close(): void { window.clearInterval(this.pinger); const ws = this.ws; this.ws = null; ws?.close(); this.set('closed'); }
  /** Recalibrate from the phone's current orientation (same as the phone's Calibrate button). */
  calibrate(): boolean {
    const ok = !!this.lastQ && this.model.calibrate(this.lastQ);
    if (ok) { this.swings.reset(); this.set('calibrated'); }
    this.send({ t: 'calibrated', ok });
    return ok;
  }

  private set(s: PhoneLinkState) { if (this.state !== s) { this.state = s; this.cb.onState?.(s); } }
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
    if (this.state === 'waiting-phone' || this.state === 'connecting') this.set('linked');
    this.lastSampleAt = now;
    this.count++; if (now - this.countFrom >= 1000) { this.hz = Math.round(this.count * 1000 / (now - this.countFrom)); this.count = 0; this.countFrom = now; }
    if (!this.model.calibrated) return;
    // On the game clock when sampled; never in the future, never older than 0.5 s (a bad clock estimate).
    const at = this.clock.ready ? Math.min(now, Math.max(now - 500, this.clock.toGame(m.ts))) : now;
    const dir = this.model.batDir(m.q);
    if (dir) this.cb.onDir?.(dir, at);
    const sw = this.swings.push(m.ts, gyroMagnitude(m.r));
    if (sw) {
      const shift = (t: number) => (this.clock.ready ? Math.min(now, this.clock.toGame(t)) : now - (m.ts - t));
      this.cb.onSwing?.({ ...sw, startTime: shift(sw.startTime), peakTime: shift(sw.peakTime), endTime: shift(sw.endTime) });
    }
  }
}
