/**
 * Free-Style phase 2 (docs/FREESTYLE_PLAN.md): the game's end of the phone link. Receives the phone's orientation and
 * gyro (straight from the phone on the website, through the relay on the local preview), aligns clocks, maps orientation to the bat direction and detects swings from the gyro.
 * Times handed to callbacks are on this page's performance.now() clock (ms), i.e. when the phone sampled them.
 */
import { SampleTiming } from '../../../packages/motion/quality';
import { hasRelay, hostChannel, newOnlineRoom, ONLINE_ROOM_RE, type Channel, type CloseReason } from '../../../packages/phone-link/rtc';
import { StrokeReader, type PhoneStroke } from '../../../packages/phone-link/stroke';
import { ClockSync, gyroMagnitude, parsePhoneMsg, PhoneBatModel, PhoneSwingDetector, type PhoneSwing, type Vec3 } from '../../../packages/phone-link/protocol';

export type PhoneLinkState = 'connecting' | 'waiting-phone' | 'linked' | 'calibrated' | 'closed';
export interface PhoneLinkCallbacks {
  onState?(s: PhoneLinkState): void;
  onCalibrated?(): void;
  /** Bat direction (unit, grip -> toe, game frame) sampled at `atMs`. Only after calibration. */
  onDir?(dir: Vec3, atMs: number): void;
  /** A gyro swing, times converted to this page's clock. Only after calibration. */
  /** `tipVel`: the bat's sweet-spot velocity (game frame, m/s) around the gyro peak, when it could be measured. */
  onSwing?(s: PhoneSwing & { tipVel: Vec3 | null }): void;
  /** A swing crossed the minimum peak speed: its start, the predicted peak (game clock) and the
   * sweet-spot velocity so far. Lets the game commit the hit early so the drawn bat can meet the ball. */
  onSwingStart?(s: { startTime: number; predictedPeak: number; tipVel: Vec3 | null }): void;
  /** The phone alone is the bat: a stroke decided part-way into the swing (game clock), and whether the thumb was held. */
  onStroke?(s: PhoneStroke, hold: boolean): void;
  /** A tap on the phone: go on. */
  onGo?(): void;
  /** Why there is no link, in the player's words; empty once there is hope again. */
  onProblem?(text: string): void;
}

/** A code for the local relay (4 digits), or for the website (rtc.ts). */
export const newRoom = (hostname = location.hostname, online = !hasRelay(hostname)) => online ? newOnlineRoom() : String(1000 + Math.floor(Math.random() * 9000));

const PROBLEM: Partial<Record<CloseReason, string>> = {
  unreachable: 'A phone answered but could not be reached. Put both on the same Wi-Fi (no guest network, no VPN).',
  'no-service': 'The link service does not answer. Check the internet connection.',
};
/** The relay of the local preview, with the same face as the website's direct link. */
function relayChannel(room: string, events: { onOpen(): void; onMessage(m: string): void; onClose(why: CloseReason): void }): Channel {
  const ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/phone-link?room=${room}&role=game`);
  ws.onopen = events.onOpen;
  ws.onclose = () => events.onClose('lost');
  ws.onmessage = e => events.onMessage(String(e.data));
  return { get open() { return ws.readyState === WebSocket.OPEN; }, send: m => { if (ws.readyState === WebSocket.OPEN) ws.send(m); }, close: () => ws.close() };
}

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
  private strokes = new StrokeReader();
  private channel: Channel | null = null;
  private pinger = 0;
  private lastQ: [number, number, number, number] | null = null;
  private lastAck = -Infinity;
  private lastSeq = -1;
  private session?: string;
  private retired = new Set<string>();
  private lastTimestamp = -Infinity;
  private stopped = false;
  private retry = 0;
  private recent: { ts: number; dir: Vec3 }[] = [];
  state: PhoneLinkState = 'connecting';
  lastSampleAt = -Infinity;
  hz = 0;
  private count = 0; private countFrom = performance.now();
  constructor(readonly room: string, private cb: PhoneLinkCallbacks = {}) {}

  // The receive clock alone grants delayed packets a second full freshness window.
  private sampledAt = -Infinity;
  freshAt(now:number) { return now >= this.sampledAt && now - this.sampledAt < PHONE_STALE_MS; }
  get active(): boolean { return this.state === 'calibrated' && this.freshAt(performance.now()); }

  connect(): void {
    const online = ONLINE_ROOM_RE.test(this.room), from = this.state;
    const channel: Channel = (online ? hostChannel : relayChannel)(this.room, {
      onOpen: () => { if (this.channel !== channel) return; this.cb.onProblem?.(''); this.set('waiting-phone'); this.ping(); this.pinger = window.setInterval(() => this.ping(), 1000); },
      onMessage: m => { if (this.channel === channel) this.receive(m); },
      // Realism loop 4: reconnect by itself (Wi-Fi blip, preview restart, the phone's screen went off); the calibration is kept.
      onClose: why => {
        if (this.channel !== channel) return;
        window.clearInterval(this.pinger); this.set('closed'); this.cb.onProblem?.(PROBLEM[why] ?? '');
        if (!this.stopped) this.retry = window.setTimeout(() => { if (!this.stopped) this.connect(); }, why === 'no-service' ? 5000 : 1000);
      },
    });
    // On the website the room is open as soon as it is made: the phone comes first and the link after it.
    this.channel = channel; this.set(online ? from === 'closed' && this.session ? 'closed' : 'waiting-phone' : 'connecting');
  }
  close(): void { this.stopped = true; window.clearTimeout(this.retry); window.clearInterval(this.pinger); const channel = this.channel; this.channel = null; channel?.close(); this.set('closed'); }
  /** Recalibrate from the phone's current orientation (same as the phone's Calibrate button). */
  calibrate(now = performance.now()): boolean {
    const ok = this.freshAt(now) && !!this.lastQ && this.model.calibrate(this.lastQ);
    if (ok) { this.recent = []; this.swings.reset(); this.strokes.reset(); this.cb.onCalibrated?.(); this.set('calibrated'); }
    this.send({ t: 'calibrated', session:this.session, ok }, true);
    return ok;
  }

  private set(s: PhoneLinkState) { if (this.state !== s) { this.state = s; this.cb.onState?.(s); } }
  /** Vibrate the phone briefly (contact feel; Android only, iPhone has no web vibration). */
  buzz(ms: number,edge=false): void {
    if(!this.active || !this.session) return;
    const now=performance.now();
    const at=this.clock.ready ? now+this.clock.offset : this.lastTimestamp+now-this.lastSampleAt;
    this.send({t:'buzz',session:this.session,at,edge,ms:Math.max(5,Math.min(80,Math.round(ms)))});
  }
  private send(m: unknown, sure = false) { this.channel?.send(JSON.stringify(m), sure); }
  private ping() { this.send({ t: 'ping', a: performance.now() }); }

  /** Handle one message (public for tests). */
  receive(raw: string, now = performance.now()): void {
    const m = parsePhoneMsg(raw);
    if (!m || this.stopped) return;
    if (m.t !== 's' && this.session !== m.session) return;
    if (m.t === 'pong') { this.clock.add(m.a, m.b, now); return; }
    if (m.t === 'cal') { this.calibrate(now); return; }
    if (m.t === 'go') { this.cb.onGo?.(); return; }
    if (this.session && !m.session) return;
    if (m.session && m.session !== this.session) {
      if (this.retired.has(m.session)) return;
      if (this.session || this.lastSeq >= 0) {
        if (this.session) this.retired.add(this.session);
        this.lastSeq = -1;
        this.lastTimestamp = -Infinity;
        this.model.reset();
        this.clock.reset();
        this.swings.reset();
        this.recent = [];
        this.set('linked');
      }
      this.lastAck=-Infinity;
      this.session = m.session;
      this.ping();
    }
    if (m.seq <= this.lastSeq || m.ts <= this.lastTimestamp) return;
    // Count a delayed packet once without refreshing the last usable orientation.
    this.lastSeq = m.seq;
    const age = this.clock.ready ? now - this.clock.toGame(m.ts) : null;
    this.timing.add(now, age);
    if (age !== null && (age > PHONE_STALE_MS || age < -50)) return;
    if (now - this.lastSampleAt > PHONE_STALE_MS || m.ts - this.lastTimestamp > PHONE_STALE_MS) {
      this.swings.reset();
      this.recent = [];
    }
    this.lastTimestamp = m.ts;
    this.lastQ = [m.q[0], m.q[1], m.q[2], m.q[3]];
    if (this.state === 'waiting-phone' || this.state === 'connecting' || this.state === 'closed') this.set(this.model.calibrated ? 'calibrated' : 'linked');
    if(m.session && now-this.lastAck>=750){
      this.lastAck=now;
      this.send({t:'received',session:m.session,ts:m.ts,calibrated:this.model.calibrated,...(this.cb.onStroke && {solo:true})});
    }
    this.lastSampleAt = now;
    this.sampledAt = now - Math.max(0, age ?? 0);
    this.count++; if (now - this.countFrom >= 1000) { this.hz = Math.round(this.count * 1000 / (now - this.countFrom)); this.count = 0; this.countFrom = now; }
    if (!this.model.calibrated) return;
    const at = this.sampledAt;
    const dir = this.model.batDir(m.q);
    if (dir) { this.cb.onDir?.(dir, at); this.recent.push({ ts: m.ts, dir }); if (this.recent.length > 40) this.recent.shift(); }
    if (this.cb.onStroke) {
      const s = dir && this.strokes.push(m.ts, dir);
      if (s) { const by = at - m.ts; this.cb.onStroke({ ...s, startTime: s.startTime + by, contactTime: s.contactTime + by }, !!m.hold); }
      return;
    }
    // A tentative waggle may animate the blade but must never reserve a stroke.
    const wasActive = this.swings.confirmedStart !== null;
    const sw = this.swings.push(m.ts, gyroMagnitude(m.r));
    const shift = (t: number) => (this.clock.ready ? Math.min(now, this.clock.toGame(t)) : now - (m.ts - t));
    const started = this.swings.confirmedStart;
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

type Crease = {x:number;z:number;ground:number};
type GripPoint = {grip:Vec3;body?:Crease};
type GripFrame = GripPoint & {captured:number;from:GripPoint;span:number};
const mix=(a:number,b:number,t:number)=>a+(b-a)*t;

/** Align a rotation with a short, continuous history in the game's capture clock.
 * One camera interval of smoothing. Delayed phone packets never use a future hand position. */
export class CameraGrip {
  private history: GripFrame[]=[];
  update(grip: Vec3, captured: number, now: number, trusted: boolean, body?: Crease) {
    if(!trusted || ![captured,now,grip.x,grip.y,grip.z].every(Number.isFinite)
      || captured>now || now-captured>PHONE_STALE_MS){ this.reset(); return; }
    const last=this.history.at(-1);
    if(last && captured<=last.captured) return;
    if(last && captured-last.captured>PHONE_STALE_MS) this.reset();
    const point={grip:{...grip},body:body && {...body}};
    const from=this.sample(captured) ?? point;
    this.history.push({...point,captured,from,span:last?Math.max(1,captured-last.captured):1});
    while(this.history.length>64 || (this.history.length>2 && now-this.history[1].captured>PHONE_STALE_MS)) this.history.shift();
  }
  /** A small, bounded contribution from camera hand travel to the phone's
   * rotational velocity. Use only trusted frames at or before the gyro peak.
   * The phone lever already approximates forearm motion, so do not add the
   * full measured hand speed or use this to initiate a shot. */
  refineVelocity(velocity: Vec3, now:number, peak:number): Vec3 {
    if (!Number.isFinite(peak) || !Number.isFinite(now) || peak>now || now-peak>=PHONE_STALE_MS) return velocity;
    let i=this.history.length-1;
    while (i>=0 && this.history[i].captured>peak) i--;
    if (i<1) return velocity;
    const b=this.history[i], a=this.history[i-1], dt=b.captured-a.captured;
    if (dt<16 || dt>150 || now-a.captured>PHONE_STALE_MS || peak-b.captured>=120) return velocity;
    const x=b.grip.x-a.grip.x, y=b.grip.y-a.grip.y, z=b.grip.z-a.grip.z;
    const travel=Math.hypot(x,y,z), speed=Math.hypot(velocity.x,velocity.y,velocity.z);
    if (speed<2 || travel<.025 || travel*1000/dt>9) return velocity;
    const freshness=1-(peak-b.captured)/120;
    const k=freshness*Math.min(350/dt, speed*.15/travel, 2/travel);
    return {x:velocity.x+x*k,y:velocity.y+y*k,z:velocity.z+z*k};
  }
  paired(now:number,rotationAt:number): boolean {
    const hand=this.history.at(-1);
    return !!hand && now>=rotationAt && now-rotationAt<PHONE_STALE_MS &&
      now>=hand.captured && now-hand.captured<PHONE_STALE_MS;
  }
  sample(now:number,at=now): GripPoint|null {
    if(!Number.isFinite(now) || !Number.isFinite(at) || at>now || now-at>PHONE_STALE_MS) return null;
    let i=this.history.length-1;
    while(i>=0 && this.history[i].captured>at) i--;
    const b=this.history[i];
    if(!b || now-b.captured>PHONE_STALE_MS) return null;
    const a=b.from;
    const k=Math.min(1,(at-b.captured)/b.span);
    const grip={x:mix(a.grip.x,b.grip.x,k),y:mix(a.grip.y,b.grip.y,k),z:mix(a.grip.z,b.grip.z,k)};
    const body=a.body && b.body ? {x:mix(a.body.x,b.body.x,k),z:mix(a.body.z,b.body.z,k),
      ground:mix(a.body.ground,b.body.ground,k)} : b.body;
    return {grip,body};
  }
  reset(){this.history=[];}
}
