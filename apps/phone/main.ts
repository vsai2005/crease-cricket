/**
 * Free-Style phase 1 (docs/FREESTYLE_PLAN.md): the phone page. Streams orientation (quaternion) and gyro rate to the
 * game through the LAN relay; answers clock pings; Calibrate tells the game "the bat points at the screen now".
 * Sensor data leaves the phone only to the game on the same network, through the local preview server.
 */
import { eulerToQuat, ROOM_RE, type GameMsg, type Quat } from '../../packages/phone-link/protocol.ts';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const roomEl = $<HTMLInputElement>('room'), startEl = $<HTMLButtonElement>('start'), calEl = $<HTMLButtonElement>('cal');
const statusEl = $<HTMLParagraphElement>('status'), statsEl = $<HTMLParagraphElement>('stats');
roomEl.value = (new URLSearchParams(location.search).get('room') ?? '').replace(/\D/g, '').slice(0, 4);

let ws: WebSocket | null = null, q: Quat | null = null, seq = 0, sent = 0, lastSend = 0, lastStats = performance.now();
let rate: [number, number, number] = [0, 0, 0], listening = false;
const say = (text: string, cls = '') => { statusEl.textContent = text; statusEl.className = cls; };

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
  const now = performance.now();
  if (!ws || ws.readyState !== WebSocket.OPEN || !q || now - lastSend < 1000 / 120) return; // <= 120 messages/s
  lastSend = now;
  ws.send(JSON.stringify({ t: 's', seq: seq++, ts: +now.toFixed(2), q: q.map(v => +v.toFixed(5)), r: rate.map(v => +v.toFixed(1)) }));
  sent++;
  if (now - lastStats > 1000) { statsEl.textContent = `${Math.round(sent * 1000 / (now - lastStats))} samples/s · gyro ${Math.round(Math.hypot(...rate))} °/s`; sent = 0; lastStats = now; }
}

function connect(room: string) {
  ws?.close();
  const sock = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/phone-link?room=${room}&role=phone`);
  ws = sock;
  say('Connecting…');
  const slow = window.setTimeout(() => { if (sock.readyState !== WebSocket.OPEN) say('Still connecting… Check the same Wi-Fi and the room code. On iPhone, Safari may block this link (self-signed certificate): try Android Chrome.', 'bad'); }, 5000);
  sock.onopen = () => { window.clearTimeout(slow); say(`Connected to room ${room}. Hold it like a bat, point at the screen, tap Calibrate.`, 'ok'); calEl.disabled = false; };
  sock.onclose = () => { if (ws === sock) { say('Disconnected. Tap Start to reconnect.', 'bad'); calEl.disabled = true; } };
  sock.onmessage = e => {
    let m: GameMsg | null = null;
    try { m = JSON.parse(String(e.data)) as GameMsg; } catch { return; }
    if (m?.t === 'ping' && Number.isFinite(m.a)) sock.send(JSON.stringify({ t: 'pong', a: m.a, b: performance.now() }));
    else if (m?.t === 'calibrated') { say(m.ok ? 'Calibrated. Play!' : 'Hold the phone level, pointing at the screen, and tap again.', m.ok ? 'ok' : 'bad'); navigator.vibrate?.(m.ok ? 40 : [30, 60, 30]); }
  };
}

startEl.onclick = async () => {
  const room = roomEl.value.trim();
  const granted = await permissions();
  if (!ROOM_RE.test(room)) { say('Enter the 4-digit room code from the game screen.', 'bad'); return; }
  if (!granted) { say('Motion access was denied. Allow motion & orientation access for this site and try again.', 'bad'); return; }
  if (!listening) { listening = true;
  window.addEventListener('deviceorientation', e => { if (e.alpha !== null && e.beta !== null && e.gamma !== null) q = eulerToQuat(e.alpha, e.beta, e.gamma); });
  window.addEventListener('devicemotion', e => { const r = e.rotationRate; if (r) rate = [r.alpha ?? 0, r.beta ?? 0, r.gamma ?? 0]; send(); }); }
  try { await (navigator as Navigator & { wakeLock?: { request(t: 'screen'): Promise<unknown> } }).wakeLock?.request('screen'); } catch { /* optional */ }
  startEl.textContent = 'Reconnect';
  connect(room);
};
calEl.onclick = () => { if (ws?.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ t: 'cal' })); };
