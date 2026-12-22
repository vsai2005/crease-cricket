/**
 * Free-Style (docs/FREESTYLE_PLAN.md): the phone page. Streams orientation (quaternion) and gyro rate to the game;
 * answers clock pings; Calibrate tells the game "the bat points at the screen now".
 * On the website (an 8-character room) it talks straight to the game (packages/phone-link/rtc.ts). On the local preview
 * (a 4-digit room) it goes through the relay: WebSocket first; iPhone Safari refuses a WebSocket to the preview's
 * self-signed certificate, so after 2.5 s without a connection (or straight away on iOS) it switches to plain HTTPS
 * requests: POSTed batches out, long-polling in. Either way the motion goes only to the game.
 */
import { ImpactReceiver } from '../../packages/phone-link/impact.ts';
import { joinChannel, ONLINE_ROOM_RE, type CloseReason } from '../../packages/phone-link/rtc.ts';
import { BAT_AXIS, rotate, eulerToQuat, ROOM_RE, type GameMsg, type Quat } from '../../packages/phone-link/protocol.ts';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const roomEl = $<HTMLInputElement>('room'), startEl = $<HTMLButtonElement>('start'), calEl = $<HTMLButtonElement>('cal');
const statusEl = $<HTMLParagraphElement>('status'), statsEl = $<HTMLParagraphElement>('stats');
const cleanRoom = (typed: string) => typed.toUpperCase().replace(/[^0-9A-Z]/g, '').slice(0, 8);
roomEl.value = cleanRoom(new URLSearchParams(location.search).get('room') ?? '');
// Scanned: there is nothing to type.
document.body.classList.toggle('scanned', ROOM_RE.test(roomEl.value) || ONLINE_ROOM_RE.test(roomEl.value));
const NL = String.fromCharCode(10);
const IOS = /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

// Distinguish a new page clock and sequence from a transient socket reconnect.
const session = Array.from(crypto.getRandomValues(new Uint8Array(8)), b => b.toString(16).padStart(2,'0')).join('');
let q: Quat | null = null, seq = 0, sent = 0, lastSend = 0, lastStats = performance.now(), listening = false;
let orientationAt = -Infinity, holding = false;
let rate: [number, number, number] = [0, 0, 0];
const say = (text: string, cls = '') => { statusEl.textContent = text; statusEl.className = cls; };

/** One transport to the game: direct, WebSocket or HTTP. */
interface Link { send(msg: string, sure?: boolean): void; close(): void; readonly open: boolean; readonly kind: string }
let link: Link | null = null, generation = 0;

let lastAck=-Infinity, connectionStart=0, calibrated=false, solo=false;
let wake: WakeLockSentinel | undefined;
const impacts=new ImpactReceiver();
const haptics=$<HTMLInputElement>('haptics');
haptics.disabled=typeof navigator.vibrate!=='function';
haptics.checked=!haptics.disabled;
if(haptics.disabled) $('feel').textContent='Visual impact feedback only on this browser';
let flashTimer=0;
function vibrate(pattern:number|number[]){
  if(!haptics.checked || document.hidden) return;
  try { if(navigator.vibrate?.(pattern)) return; } catch { /* fall back to the contact label */ }
  $('feel').textContent='Vibration unavailable. Watch for the impact signal.';
}
const hint=$<HTMLElement>('level');
async function keepAwake(){
  if(document.hidden || !link || (wake && !wake.released)) return;
  try {
    const lock=await navigator.wakeLock?.request('screen');
    if(!link || document.hidden) await lock?.release(); else wake=lock;
  } catch { /* screen wake lock is optional */ }
}
function onGameMessage(raw: string) {
  let m: GameMsg | null = null;
  try { m = JSON.parse(raw) as GameMsg; } catch { return; }
  if (m?.t === 'ping' && Number.isFinite(m.a)) link?.send(JSON.stringify({ t: 'pong', session, a: m.a, b: performance.now() }));
  else if(m?.t==='received' && m.session===session && Number.isFinite(m.ts) && m.ts>=connectionStart && performance.now()-m.ts<1500){
    solo=!!m.solo;
    if(!Number.isFinite(lastAck) || calibrated!==m.calibrated){
      calibrated=m.calibrated;
      if(calibrated) say('Calibrated. Play!','ok');
      else say('Connected. Point the top edge at the game screen, then tap Calibrate.','ok');
    }
    lastAck=performance.now();
    refresh();
  }
  else if (m?.t === 'calibrated' && m.session === session) { if(m.ok) calibrated=true; say(m.ok ? 'Calibrated. Play!' : 'Hold the phone level, pointing at the screen, and tap again.', m.ok ? 'ok' : 'bad'); vibrate(m.ok ? 40 : [30, 60, 30]); }
  else if(m?.t==='buzz' && m.session===session && calibrated && !document.hidden && m.at>=connectionStart){
    const pattern=impacts.accept(m,performance.now());
    if(!pattern) return;
    vibrate(pattern);
    const hit=$('impact');
    hit.textContent=m.edge?'Edge':'Contact';
    window.clearTimeout(flashTimer);
    flashTimer=window.setTimeout(()=>{hit.textContent='';},450);
  }
}
function connected() { say('Checking that the game receives motion…'); }
function refresh(){
  if(!link) return;
  const now=performance.now();
  const fresh=link.open && !document.hidden && !!q && now-orientationAt<300 && now-lastSend<500;
  const acknowledged=now-lastAck<2500;
  const level=!!q && Math.abs(rotate(q,BAT_AXIS)[2])<.77;
  document.body.classList.toggle('playing',calibrated && acknowledged && solo);
  calEl.disabled=!(fresh && acknowledged && level);
  hint.textContent=!fresh?'Waiting for motion. Check sensor access.':!acknowledged?'Waiting for the game. Check the room code.':calibrated?'Bat active':level?'Ready to calibrate':'Lower the phone until it is level.';
  if(!acknowledged && Number.isFinite(lastAck)){
    lastAck=-Infinity;
    say('Game signal lost. Check Wi-Fi or reconnect.','bad');
  }
}
window.setInterval(refresh,200);

function wsLink(room: string, gen: number, onFail: () => void): Link {
  const sock = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/phone-link?room=${room}&role=phone`);
  let failed = false;
  const fail = () => { if (!failed && gen === generation) { failed = true; onFail(); } };
  const timer = window.setTimeout(() => { if (sock.readyState !== WebSocket.OPEN) { sock.close(); fail(); } }, 2500);
  sock.onopen = () => { window.clearTimeout(timer); if (gen === generation) connected(); };
  sock.onerror = () => { window.clearTimeout(timer); fail(); };
  // Realism loop 4: a dropped link reconnects by itself (same room); the game keeps the calibration.
  sock.onclose = () => { if (gen === generation && !failed && link?.kind === 'WebSocket') { say('Connection lost. Reconnecting…', 'bad'); window.setTimeout(() => { if (gen === generation) connect(room); }, 1500); } };
  sock.onmessage = e => { if(gen===generation && !failed) onGameMessage(String(e.data)); };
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
        if(!alive()) return;
        if (r.status === 404) say('No game in this room. Check the room code on the game screen.', 'bad');
        else if (r.ok && !open) { open = true; connected(); }
      } catch { if(alive()) say('Connection problem. Check the same Wi-Fi.', 'bad'); }
      inFlight = false;
    }
    window.setTimeout(flush, 33);
  };
  const poll = async () => {
    while (alive()) {
      try {
        const r = await fetch(`${base}/poll?room=${room}&since=${since}`, { cache: 'no-store' });
        if (r.ok) { const j = await r.json() as { seq: number; msgs: string[] }; if(!alive()) return; since = j.seq; for (const m of j.msgs) onGameMessage(m); }
        else await new Promise(res => setTimeout(res, 800));
      } catch { await new Promise(res => setTimeout(res, 800)); }
    }
  };
  out.push(JSON.stringify({ t: 'hello' })); // first request proves the room; the game ignores unknown messages
  void flush(); void poll();
  return { kind: 'HTTPS', get open() { return open; }, send: m => { out.push(m); if (out.length > 48) out.splice(0, out.length - 48); }, close: () => { closed = true; } };
}

const WHY: Record<CloseReason, string> = {
  'no-room': 'No game is waiting with this code. Check the code on the game screen.',
  'no-service': 'Cannot reach the game site. Check the internet connection and try again.',
  unreachable: 'Found the game but cannot reach it. Put both devices on the same Wi-Fi (no guest network, no VPN).',
  lost: 'Connection lost. Reconnecting…',
};
/** Straight to the game (the website). A lost link opens again by itself: the game opens the same room again. */
function directLink(room: string, gen: number): Link {
  const channel = joinChannel(room, {
    onOpen: () => { if (gen === generation) connected(); },
    onMessage: m => { if (gen === generation) onGameMessage(m); },
    onClose: why => {
      if (gen !== generation) return;
      say(WHY[why], 'bad');
      if (why === 'lost' || why === 'unreachable') window.setTimeout(() => { if (gen === generation) connect(room); }, why === 'lost' ? 1500 : 4000);
    },
  });
  return { kind: 'direct', get open() { return channel.open; }, send: (m, sure) => channel.send(m, sure), close: () => channel.close() };
}

function connect(room: string) {
  link?.close();
  lastAck=-Infinity; calibrated=false; connectionStart=performance.now(); calEl.disabled=true;
  const gen = ++generation;
  say('Connecting…');
  link = ONLINE_ROOM_RE.test(room) ? directLink(room, gen) : IOS ? httpLink(room, gen) : wsLink(room, gen, () => { say('Switching to the iPhone-friendly connection…'); link = httpLink(room, gen); });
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
  if (document.hidden || !link?.open || !q || now - orientationAt > 250 || now - lastSend < 1000 / maxHz) return;
  lastSend = now;
  link.send(JSON.stringify({ t: 's', session, seq: seq++, ts: +now.toFixed(2), q: q.map(v => +v.toFixed(5)), r: rate.map(v => +v.toFixed(1)), ...(holding && { h: 1 }) }));
  sent++;
  if (now - lastStats > 1000) { statsEl.textContent = `${Math.round(sent * 1000 / (now - lastStats))} samples/s · ${link.kind} · gyro ${Math.round(Math.hypot(...rate))} °/s`; sent = 0; lastStats = now; }
}

startEl.onclick = async () => {
  const room = roomEl.value = cleanRoom(roomEl.value);
  if (!ROOM_RE.test(room) && !ONLINE_ROOM_RE.test(room)) { say('Enter the room code from the game screen.', 'bad'); return; }
  if(!window.isSecureContext){say('Open the secure game link to enable motion.','bad');return;}
  const granted = await permissions().catch(()=>false);
  if (!granted) { say('Motion access was denied. iPhone: Settings > Safari > Motion & Orientation Access, then reload and tap Start.', 'bad'); return; }
  if (!listening) {
    listening = true;
    window.addEventListener('deviceorientation', e => { if (e.alpha !== null && e.beta !== null && e.gamma !== null) { q = eulerToQuat(e.alpha, e.beta, e.gamma); orientationAt = performance.now(); } });
    window.addEventListener('devicemotion', e => { const r = e.rotationRate; rate = [r?.alpha ?? 0, r?.beta ?? 0, r?.gamma ?? 0]; send(); });
  }
  roomEl.disabled=true; $('disconnect').hidden=false;
  startEl.textContent = 'Reconnect';
  connect(room); void keepAwake();
};
function disconnect(){
  generation++; link?.close(); link=null; calibrated=false; holding=false; document.body.classList.remove('playing');
  window.clearTimeout(flashTimer); $('impact').textContent='';
  void wake?.release(); wake=undefined;
  calEl.disabled=true; roomEl.disabled=false; $('disconnect').hidden=true;
  startEl.textContent='Start'; hint.textContent=''; statsEl.textContent='';
  say('Disconnected.');
}
$('disconnect').onclick=disconnect;
window.addEventListener('pagehide',disconnect);
document.addEventListener('visibilitychange',()=>{
  q=null; orientationAt=-Infinity;
  if(!document.hidden) void keepAwake();
  refresh();
});
const calibrate = () => { link?.send(JSON.stringify({ t: 'cal', session }), true); };
calEl.onclick = calibrate;
$('recal').onclick = calibrate;

// The pad under the thumb while playing: a tap asks for the next ball, a held thumb plays the stroke in the air.
const pad = $('pad');
let holdFrom = 0;
const lift = () => { holding = false; pad.classList.remove('held'); };
pad.addEventListener('pointerdown', e => { e.preventDefault(); holding = true; holdFrom = performance.now(); pad.classList.add('held'); });
pad.addEventListener('pointerup', () => { if (holding && performance.now() - holdFrom < 300) link?.send(JSON.stringify({ t: 'go', session }), true); lift(); });
pad.addEventListener('pointercancel', lift);
pad.addEventListener('contextmenu', e => e.preventDefault());
