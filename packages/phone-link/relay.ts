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
import type { IncomingMessage, Server } from 'node:http';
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

export interface PhoneRelay { rooms: Map<string, Set<Peer>>; close(): void }

/** Attach the relay to an HTTP(S) server. Other upgrade requests (Vite HMR) are left alone. */
export function attachPhoneRelay(server: Server): PhoneRelay {
  const rooms = new Map<string, Set<Peer>>();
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
      }
    });
    socket.on('error', () => drop(peer));
    socket.on('close', () => drop(peer));
  };
  server.on('upgrade', onUpgrade);
  return { rooms, close() { server.off('upgrade', onUpgrade); for (const set of rooms.values()) for (const p of [...set]) drop(p); } };
}
