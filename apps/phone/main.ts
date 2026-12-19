/**
 * Free-Style (docs/FREESTYLE_PLAN.md): the phone page. Streams orientation (quaternion) and gyro rate to the game
 * through the LAN relay; answers clock pings; Calibrate tells the game "the bat points at the screen now".
 * Transport: WebSocket first; iPhone Safari refuses a WebSocket to the preview's self-signed certificate, so after
 * 2.5 s without a connection (or straight away on iOS) it switches to plain HTTPS requests: POSTed batches out,
 * long-polling in. Sensor data only goes to the game on the same network, through the local preview server.
 */
import { eulerToQuat, ROOM_RE, type GameMsg, type Quat } from '../../packages/phone-link/protocol.ts';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const roomEl = $<HTMLInputElement>('room'), startEl = $<HTMLButtonElement>('start'), calEl = $<HTMLButtonElement>('cal');
const statusEl = $<HTMLParagraphElement>('status'), statsEl = $<HTMLParagraphElement>('stats');
roomEl.value = (new URLSearchParams(location.search).get('room') ?? '').replace(/\D/g, '').slice(0, 4);
const NL = String.fromCharCode(10);
const IOS = /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

// Distinguish a new page clock and sequence from a transient socket reconnect.
const session = Array.from(crypto.getRandomValues(new Uint8Array(8)), b => b.toString(16).padStart(2,'0')).join('');
let q: Quat | null = null, seq = 0, sent = 0, lastSend = 0, lastStats = performance.now(), listening = false;
let orientationAt = -Infinity;
let rate: [number, number, number] = [0, 0, 0];
const say = (text: string, cls = '') => { statusEl.textContent = text; statusEl.className = cls; };

/** One transport to the game: WebSocket or HTTP. */
interface Link { send(msg: string): void; close(): void; readonly open: boolean; readonly kind: string }
let link: Link | null = null, generation = 0;

function onGameMessage(raw: string) {
  let m: GameMsg | null = null;
  try { m = JSON.parse(raw) as GameMsg; } catch { return; }
  if (m?.t === 'ping' && Number.isFinite(m.a)) link?.send(JSON.stringify({ t: 'pong', session, a: m.a, b: performance.now() }));
  else if (m?.t === 'calibrated' && m.session === session) { say(m.ok ? 'Calibrated. Play!' : 'Hold the phone level, pointing at the screen, and tap again.', m.ok ? 'ok' : 'bad'); navigator.vibrate?.(m.ok ? 40 : [30, 60, 30]); }
  else if (m?.t === 'buzz' && m.session === session) navigator.vibrate?.(Math.max(5, Math.min(80, Number(m.ms) || 25))); // Android; iPhone has no web vibration
}
function connected(kind: string, room: string) { say(`Connected to room ${room} (${kind}). Hold it like a bat, point at the screen, tap Calibrate.`, 'ok'); calEl.disabled = false; }

function wsLink(room: string, gen: number, onFail: () => void): Link {
  const sock = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/phone-link?room=${room}&role=phone`);
  let failed = false;
  const fail = () => { if (!failed && gen === generation) { failed = true; onFail(); } };
  const timer = window.setTimeout(() => { if (sock.readyState !== WebSocket.OPEN) { sock.close(); fail(); } }, 2500);
  sock.onopen = () => { window.clearTimeout(timer); if (gen === generation) connected('WebSocket', room); };
  sock.onerror = () => { window.clearTimeout(timer); fail(); };
  // Realism loop 4: a dropped link reconnects by itself (same room); the game keeps the calibration.
  sock.onclose = () => { if (gen === generation && !failed && link?.kind === 'WebSocket') { say('Connection lost. Reconnecting…', 'bad'); window.setTimeout(() => { if (gen === generation) connect(room); }, 1500); } };
  sock.onmessage = e => onGameMessage(String(e.data));
  return { kind: 'WebSocket', get open() { return sock.readyState === WebSocket.OPEN; }, send: m => { if (sock.readyState === WebSocket.OPEN) sock.send(m); }, close: () => sock.close() };
}

function httpLink(room: string, gen: number): Link {
  const base = `/phone-link`, out: string[] = [];
  let open = false, closed = false, inFlight = false, since = 0;
  const alive = () => !closed && gen === generation;
  const flush = async () => {
    if (!alive()) return;
    if (!inFlight && out.length) {
      inFlight = true;
      const batch = out.splice(0, 24).join(NL);
      try {
        const r = await fetch(`${base}/send?room=${room}&role=phone`, { method: 'POST', body: batch, cache: 'no-store' });
        if (r.status === 404) say('No game in this room. Check the room code on the game screen.', 'bad');
        else if (r.ok && !open) { open = true; connected('HTTPS', room); }
      } catch { say('Connection problem. Check the same Wi-Fi.', 'bad'); }
      inFlight = false;
    }
    window.setTimeout(flush, 33);
  };
  const poll = async () => {
    while (alive()) {
      try {
        const r = await fetch(`${base}/poll?room=${room}&since=${since}`, { cache: 'no-store' });
        if (r.ok) { const j = await r.json() as { seq: number; msgs: string[] }; since = j.seq; for (const m of j.msgs) onGameMessage(m); }
        else await new Promise(res => setTimeout(res, 800));
      } catch { await new Promise(res => setTimeout(res, 800)); }
    }
  };
  out.push(JSON.stringify({ t: 'hello' })); // first request proves the room; the game ignores unknown messages
  void flush(); void poll();
  return { kind: 'HTTPS', get open() { return open; }, send: m => { out.push(m); if (out.length > 48) out.splice(0, out.length - 48); }, close: () => { closed = true; } };
}

function connect(room: string) {
  link?.close();
  const gen = ++generation;
  say('Connecting…');
  link = IOS ? httpLink(room, gen) : wsLink(room, gen, () => { say('Switching to the iPhone-friendly connection…'); link = httpLink(room, gen); });
}

type PermissionApi = { requestPermission?: () => Promise<'granted' | 'denied'> };
async function permissions(): Promise<boolean> {
  // iOS 13+: must be called straight from the tap (no awaits before it, no worker round-trip).
  const o = (globalThis.DeviceOrientationEvent as unknown as PermissionApi | undefined)?.requestPermission;
  const m = (globalThis.DeviceMotionEvent as unknown as PermissionApi | undefined)?.requestPermission;
  const asks = [o ? o.call(DeviceOrientationEvent) : Promise.resolve('granted'), m ? m.call(DeviceMotionEvent) : Promise.resolve('granted')];
  const res = await Promise.all(asks.map(p => p.catch(() => 'denied' as const)));
  return res.every(r => r === 'granted');
}

function send() {
  const now = performance.now(), maxHz = link?.kind === 'HTTPS' ? 60 : 120;
  if (!link?.open || !q || now - orientationAt > 250 || now - lastSend < 1000 / maxHz) return;
  lastSend = now;
  link.send(JSON.stringify({ t: 's', session, seq: seq++, ts: +now.toFixed(2), q: q.map(v => +v.toFixed(5)), r: rate.map(v => +v.toFixed(1)) }));
  sent++;
  if (now - lastStats > 1000) { statsEl.textContent = `${Math.round(sent * 1000 / (now - lastStats))} samples/s · ${link.kind} · gyro ${Math.round(Math.hypot(...rate))} °/s`; sent = 0; lastStats = now; }
}

startEl.onclick = async () => {
  const room = roomEl.value.trim();
  const granted = await permissions();
  if (!ROOM_RE.test(room)) { say('Enter the 4-digit room code from the game screen.', 'bad'); return; }
  if (!granted) { say('Motion access was denied. iPhone: Settings > Safari > Motion & Orientation Access, then reload and tap Start.', 'bad'); return; }
  if (!listening) {
    listening = true;
    window.addEventListener('deviceorientation', e => { if (e.alpha !== null && e.beta !== null && e.gamma !== null) { q = eulerToQuat(e.alpha, e.beta, e.gamma); orientationAt = performance.now(); } });
    window.addEventListener('devicemotion', e => { const r = e.rotationRate; rate = [r?.alpha ?? 0, r?.beta ?? 0, r?.gamma ?? 0]; send(); });
  }
  try { await (navigator as Navigator & { wakeLock?: { request(t: 'screen'): Promise<unknown> } }).wakeLock?.request('screen'); } catch { /* optional */ }
  startEl.textContent = 'Reconnect';
  connect(room);
};
calEl.onclick = () => { link?.send(JSON.stringify({ t: 'cal', session })); };
