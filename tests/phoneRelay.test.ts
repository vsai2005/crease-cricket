import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createServer, request, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { attachPhoneRelay, decodeFrame, encodeFrame, type PhoneRelay } from '../packages/phone-link/relay';

let server: Server, relay: PhoneRelay, port = 0;
beforeAll(async () => {
  server = createServer((q, s) => relay.http(q, s, () => { s.statusCode = 404; s.end(); }));
  relay = attachPhoneRelay(server);
  await new Promise<void>(r => server.listen(0, '127.0.0.1', () => r()));
  port = (server.address() as AddressInfo).port;
});
afterAll(async () => { relay.close(); await new Promise(r => server.close(r)); });

const open = (room: string, role: string) => new Promise<WebSocket>((res, rej) => {
  const ws = new WebSocket(`ws://127.0.0.1:${port}/phone-link?room=${room}&role=${role}`);
  ws.onopen = () => res(ws); ws.onerror = () => rej(new Error('ws error'));
});
const next = (ws: WebSocket, ms = 1000) => new Promise<string | null>(res => {
  const t = setTimeout(() => res(null), ms); ws.onmessage = e => { clearTimeout(t); res(String(e.data)); };
});

describe('phone link relay', () => {
  it('forwards phone -> game and game -> phone, only inside the same room', async () => {
    const game = await open('1234', 'game'), phone = await open('1234', 'phone'), other = await open('9999', 'game');
    const got = next(game), notOther = next(other, 300);
    phone.send('{"t":"cal"}');
    expect(await got).toBe('{"t":"cal"}');
    expect(await notOther).toBeNull();
    const back = next(phone);
    game.send('{"t":"ping","a":1}');
    expect(await back).toBe('{"t":"ping","a":1}');
    for (const w of [game, phone, other]) w.close();
  });
  it('does not echo to the same role', async () => {
    const p1 = await open('2222', 'phone'), p2 = await open('2222', 'phone');
    const got = next(p2, 300); p1.send('hi');
    expect(await got).toBeNull();
    p1.close(); p2.close();
  });
  it('refuses bad rooms and roles before upgrading', async () => {
    const status = (path: string) => new Promise<number | undefined>(res => {
      const r = request({ host: '127.0.0.1', port, path, headers: { Connection: 'Upgrade', Upgrade: 'websocket', 'Sec-WebSocket-Version': '13', 'Sec-WebSocket-Key': 'dGhlIHNhbXBsZSBub25jZQ==' } });
      r.on('upgrade', () => res(101)); r.on('response', m => res(m.statusCode)); r.on('error', () => res(undefined)); r.end();
    });
    expect(await status('/phone-link?room=12&role=game')).toBe(400);
    expect(await status('/phone-link?room=1234&role=admin')).toBe(400);
    expect(await status('/phone-link?room=1234&role=game')).toBe(101);
  });
});

describe('frames', () => {
  const clientFrame = (text: string) => {
    const p = Buffer.from(text), mask = Buffer.from([1, 2, 3, 4]);
    const head = p.length < 126 ? Buffer.from([0x81, 0x80 | p.length]) : Buffer.from([0x81, 0x80 | 126, p.length >> 8, p.length & 255]);
    return Buffer.concat([head, mask, Buffer.from(p.map((b, i) => b ^ mask[i & 3]))]);
  };
  it('decodes masked client frames, waits for partial ones, rejects unmasked or oversized', () => {
    const f = decodeFrame(clientFrame('hello'));
    expect(f !== 'more' && f !== 'error' && f.payload.toString()).toBe('hello');
    expect(decodeFrame(clientFrame('hello').subarray(0, 4))).toBe('more');
    expect(decodeFrame(encodeFrame(Buffer.from('x')))).toBe('error'); // server-style (unmasked)
    expect(decodeFrame(clientFrame('x'.repeat(600)))).toBe('error');
  });
});

describe('handshake', () => {
  it('uses the RFC 6455 accept value (the RFC\'s own example key)', async () => {
    const { createHash } = await import('node:crypto');
    const src = (await import('node:fs')).readFileSync('packages/phone-link/relay.ts', 'utf8');
    const guid = /const GUID = '([^']+)'/.exec(src)![1];
    expect(createHash('sha1').update('dGhlIHNhbXBsZSBub25jZQ==' + guid).digest('base64')).toBe('s3pPLMBiTxaQ9kYGzzhZRbK+xOo=');
  });
});

describe('iPhone fallback (HTTP: POST batches in, long-poll out)', () => {
  const url = (path: string) => `http://127.0.0.1:${port}${path}`;
  it('POSTed phone messages reach the game socket; game messages reach the phone by polling', async () => {
    const game = await open('5555', 'game');
    const got: string[] = []; game.onmessage = e => got.push(String(e.data));
    const r = await fetch(url('/phone-link/send?room=5555&role=phone'), { method: 'POST', body: ['{"t":"cal"}', '{"t":"pong","a":1,"b":2}'].join(String.fromCharCode(10)) });
    expect(r.status).toBe(204);
    await new Promise(res => setTimeout(res, 100));
    expect(got).toEqual(['{"t":"cal"}', '{"t":"pong","a":1,"b":2}']);
    const poll = fetch(url('/phone-link/poll?room=5555&since=0')).then(x => x.json());
    await new Promise(res => setTimeout(res, 50));
    game.send('{"t":"ping","a":7}');
    expect(await poll).toEqual({ seq: 1, msgs: ['{"t":"ping","a":7}'] });
    const empty = await fetch(url('/phone-link/poll?room=5555&since=1')).then(x => x.json()); // waits, then nothing new
    expect(empty.msgs).toEqual([]);
    game.close();
  });
  it('refuses rooms without a game, bad rooms and oversized batches', async () => {
    expect((await fetch(url('/phone-link/send?room=7777'), { method: 'POST', body: 'x' })).status).toBe(404);
    expect((await fetch(url('/phone-link/send?room=77'), { method: 'POST', body: 'x' })).status).toBe(400);
    const game = await open('6666', 'game');
    const big = Array.from({ length: 30 }, () => '{"t":"cal"}').join(String.fromCharCode(10));
    expect((await fetch(url('/phone-link/send?room=6666'), { method: 'POST', body: big })).status).toBe(413);
    expect((await fetch(url('/phone-link/send?room=6666'), { method: 'POST', body: 'y'.repeat(9000) })).status).toBe(413);
    game.close();
  });
  it('leaves other paths to the next handler', async () => {
    expect((await fetch(url('/something-else'))).status).toBe(404);
  });
});
