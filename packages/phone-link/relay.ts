/**
 * Free-Style phase 1: a minimal WebSocket relay (RFC 6455, text frames only) attached to the Vite dev / LAN preview
 * server at /phone-link?room=1234&role=phone|game. It forwards each text message from a phone to the games in the same
 * room and back. No dependency; LAN only (the static deployment has no relay).
 *
 * Untrusted input: rooms are 4 digits, at most 4 sockets a room and 64 rooms, messages <= MAX_MESSAGE_BYTES, client
 * frames must be masked and unfragmented, and each socket is rate limited. Anything else closes the socket. The relay
 * never parses or executes message content; receivers validate it (protocol.ts parsePhoneMsg).
 */
import { createHash } from 'node:crypto';
import type { IncomingMessage, Server, ServerResponse } from 'node:http';
import type { Duplex } from 'node:stream';
import { MAX_MESSAGE_BYTES, ROOM_RE } from './protocol.ts';

const GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11'; // RFC 6455
export const RELAY_PATH = '/phone-link';
const MAX_PEERS_PER_ROOM = 4, MAX_ROOMS = 64, RATE_PER_SEC = 240, MAX_BUFFER = 8192;

type Role = 'phone' | 'game';
interface Peer { socket: Duplex; role: Role; room: string; buf: Buffer; tokens: number; refill: number }

/** Encode a server -> client frame (never masked). */
export function encodeFrame(payload: Buffer, opcode = 0x1): Buffer {
  const n = payload.length;
  const head = n < 126 ? Buffer.from([0x80 | opcode, n]) : n < 65536 ? Buffer.from([0x80 | opcode, 126, n >> 8, n & 255])
    : (() => { const h = Buffer.alloc(10); h[0] = 0x80 | opcode; h[1] = 127; h.writeBigUInt64BE(BigInt(n), 2); return h; })();
  return Buffer.concat([head, payload]);
}

/** Decode one client frame from `buf`: the frame and the bytes it used, 'more' when incomplete, or an error code. */
export function decodeFrame(buf: Buffer): { fin: boolean; opcode: number; payload: Buffer; used: number } | 'more' | 'error' {
  if (buf.length < 2) return 'more';
  const fin = (buf[0] & 0x80) !== 0, opcode = buf[0] & 0x0f, masked = (buf[1] & 0x80) !== 0;
  let len = buf[1] & 0x7f, off = 2;
  if (!masked || (buf[0] & 0x70) !== 0) return 'error'; // clients must mask; no extensions negotiated
  if (len === 126) { if (buf.length < 4) return 'more'; len = buf.readUInt16BE(2); off = 4; }
  else if (len === 127) return 'error'; // never needed for our messages
  if (len > MAX_MESSAGE_BYTES) return 'error';
  if (buf.length < off + 4 + len) return 'more';
  const mask = buf.subarray(off, off + 4), payload = Buffer.alloc(len);
  for (let i = 0; i < len; i++) payload[i] = buf[off + 4 + i] ^ mask[i & 3];
  return { fin, opcode, payload, used: off + 4 + len };
}

/** Connect-style middleware (Vite `server.middlewares.use`). */
export type RelayHttp = (req: IncomingMessage, res: ServerResponse, next: () => void) => void;
export interface PhoneRelay { rooms: Map<string, Set<Peer>>; http: RelayHttp; close(): void }

/** iPhone fallback limits: one POST carries at most this many messages / bytes; a poll waits at most this long. */
const HTTP_MAX_LINES = 24, HTTP_MAX_BODY = 8192, POLL_WAIT_MS = 1500, MAILBOX = 32;

/** Attach the relay to an HTTP(S) server. Other upgrade requests (Vite HMR) are left alone. */
export function attachPhoneRelay(server: Server): PhoneRelay {
  const rooms = new Map<string, Set<Peer>>();
  // iPhone fallback (Safari refuses a WebSocket to a self-signed certificate even after the page was accepted, but
  // ordinary requests work): game -> phone messages wait in a small per-room mailbox the phone long-polls; phone ->
  // game messages arrive as POSTed batches and are forwarded to the game sockets like WebSocket messages.
  const mail = new Map<string, { seq: number; queue: { seq: number; msg: string }[]; waiters: Set<() => void>; tokens: number; refill: number }>();
  const mailbox = (room: string) => {
    let m = mail.get(room);
    if (!m) {
      if (mail.size >= MAX_ROOMS) { const oldest = mail.keys().next().value; if (oldest !== undefined) mail.delete(oldest); }
      m = { seq: 0, queue: [], waiters: new Set(), tokens: RATE_PER_SEC, refill: Date.now() }; mail.set(room, m);
    }
    return m;
  };
  const post = (room: string, msg: string) => {
    const m = mailbox(room); m.queue.push({ seq: ++m.seq, msg }); if (m.queue.length > MAILBOX) m.queue.shift();
    for (const w of [...m.waiters]) w();
  };
  const drop = (p: Peer, code?: number) => {
    const set = rooms.get(p.room);
    if (set) { set.delete(p); if (!set.size) rooms.delete(p.room); }
    try { if (code) p.socket.end(encodeFrame(Buffer.from([code >> 8, code & 255]), 0x8)); else p.socket.destroy(); } catch { /* gone */ }
  };
  const onUpgrade = (req: IncomingMessage, socket: Duplex) => {
    let url: URL;
    try { url = new URL(req.url ?? '', 'http://relay'); } catch { return; }
    if (url.pathname !== RELAY_PATH) return; // not ours (e.g. Vite HMR)
    const room = url.searchParams.get('room') ?? '', role = url.searchParams.get('role') as Role;
    const key = req.headers['sec-websocket-key'];
    const reject = (status: string) => { socket.end(`HTTP/1.1 ${status}\r\nConnection: close\r\n\r\n`); };
    if (!ROOM_RE.test(room) || (role !== 'phone' && role !== 'game') || typeof key !== 'string' || !/^[A-Za-z0-9+/]{22}==$/.test(key)
      || req.headers['sec-websocket-version'] !== '13') return reject('400 Bad Request');
    const set = rooms.get(room) ?? new Set<Peer>();
    if (set.size >= MAX_PEERS_PER_ROOM || (!rooms.has(room) && rooms.size >= MAX_ROOMS)) return reject('503 Service Unavailable');
    rooms.set(room, set);
    const accept = createHash('sha1').update(key + GUID).digest('base64');
    socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`);
    const peer: Peer = { socket, role, room, buf: Buffer.alloc(0), tokens: RATE_PER_SEC, refill: Date.now() };
    set.add(peer);
    socket.on('data', (chunk: Buffer) => {
      peer.buf = Buffer.concat([peer.buf, chunk]);
      if (peer.buf.length > MAX_BUFFER) return drop(peer, 1009);
      for (;;) {
        const f = decodeFrame(peer.buf);
        if (f === 'more') return;
        if (f === 'error') return drop(peer, 1002);
        peer.buf = peer.buf.subarray(f.used);
        if (!f.fin) return drop(peer, 1003); // no fragmentation
        if (f.opcode === 0x8) return drop(peer, 1000);
        if (f.opcode === 0x9) { socket.write(encodeFrame(f.payload, 0xA)); continue; }
        if (f.opcode === 0xA) continue;
        if (f.opcode !== 0x1) return drop(peer, 1003);
        const now = Date.now();
        peer.tokens = Math.min(RATE_PER_SEC, peer.tokens + (now - peer.refill) * RATE_PER_SEC / 1000); peer.refill = now;
        if (peer.tokens < 1) continue; // over the rate: drop the message, keep the link
        peer.tokens -= 1;
        const out = encodeFrame(f.payload);
        for (const other of rooms.get(room) ?? []) if (other !== peer && other.role !== peer.role) other.socket.write(out);
        if (peer.role === 'game') post(room, f.payload.toString('utf8'));
      }
    });
    socket.on('error', () => drop(peer));
    socket.on('close', () => drop(peer));
  };
  server.on('upgrade', onUpgrade);
  const reply = (res: ServerResponse, status: number, body = '') => {
    res.statusCode = status; res.setHeader('Content-Type', 'application/json'); res.setHeader('Cache-Control', 'no-store'); res.end(body);
  };
  const http: RelayHttp = (req, res, next) => {
    let url: URL;
    try { url = new URL(req.url ?? '', 'http://relay'); } catch { next(); return; }
    const kind = url.pathname === `${RELAY_PATH}/send` ? 'send' : url.pathname === `${RELAY_PATH}/poll` ? 'poll' : null;
    if (!kind) { next(); return; }
    const room = url.searchParams.get('room') ?? '';
    if (!ROOM_RE.test(room)) return reply(res, 400, '{"error":"bad room"}');
    const games = [...(rooms.get(room) ?? [])].filter(p => p.role === 'game');
    if (!games.length) return reply(res, 404, '{"error":"no game in this room"}');
    if (kind === 'send') {
      if (req.method !== 'POST') return reply(res, 405);
      let size = 0; const chunks: Buffer[] = []; let aborted = false;
      req.on('data', (c: Buffer) => { size += c.length; if (size > HTTP_MAX_BODY) { aborted = true; reply(res, 413); req.destroy(); } else chunks.push(c); });
      req.on('end', () => {
        if (aborted) return;
        const lines = Buffer.concat(chunks).toString('utf8').split(/\r?\n/).filter(Boolean);
        if (lines.length > HTTP_MAX_LINES || lines.some(l => Buffer.byteLength(l) > MAX_MESSAGE_BYTES)) return reply(res, 413);
        const m = mailbox(room), now = Date.now();
        m.tokens = Math.min(RATE_PER_SEC, m.tokens + (now - m.refill) * RATE_PER_SEC / 1000); m.refill = now;
        for (const line of lines) {
          if (m.tokens < 1) break; m.tokens -= 1;
          const out = encodeFrame(Buffer.from(line, 'utf8'));
          for (const g of rooms.get(room) ?? []) if (g.role === 'game') g.socket.write(out);
        }
        reply(res, 204);
      });
      return;
    }
    if (req.method !== 'GET') return reply(res, 405);
    const since = Number(url.searchParams.get('since') ?? 0), m = mailbox(room);
    const answer = () => { const msgs = m.queue.filter(q => q.seq > since).map(q => q.msg); reply(res, 200, JSON.stringify({ seq: m.seq, msgs })); };
    if (m.queue.some(q => q.seq > since) || !Number.isFinite(since)) return answer();
    let done = false;
    const finish = () => { if (done) return; done = true; m.waiters.delete(finish); clearTimeout(timer); answer(); };
    const timer = setTimeout(finish, POLL_WAIT_MS);
    m.waiters.add(finish);
    req.on('close', () => { if (!done) { done = true; m.waiters.delete(finish); clearTimeout(timer); } });
  };
  return { rooms, http, close() { server.off('upgrade', onUpgrade); for (const set of rooms.values()) for (const p of [...set]) drop(p); } };
}
