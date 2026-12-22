import { describe, expect, it } from 'vitest';
import { MAX_BODY, MAX_ROOMS, Rendezvous, TTL_MS } from '../api/src/rendezvous.js';
import { hasRelay, newOnlineRoom, ONLINE_ROOM_RE } from '../packages/phone-link/rtc';

const sdp = (n = 1) => `v=0\r\no=- ${n} 2 IN IP4 127.0.0.1\r\nm=application 9 UDP/DTLS/SCTP webrtc-datachannel\r\n`;
const offer = (n = 1) => JSON.stringify({ type: 'offer', sdp: sdp(n) }), answer = (n = 1) => JSON.stringify({ type: 'answer', sdp: sdp(n) });
const room = 'ABCD2345';
const game = (r: Rendezvous, body?: string, now = 0) => r.handle({ method: body === undefined ? 'GET' : 'POST', room, side: 'game', body }, now);
const phone = (r: Rendezvous, body?: string, now = 0) => r.handle({ method: body === undefined ? 'GET' : 'POST', room, side: 'phone', body }, now);

describe('how the game and a phone find each other on the website', () => {
  it('hands the offer to the phone and the answer to the game', () => {
    const r = new Rendezvous();
    expect(phone(r).status).toBe(404);
    expect(game(r, offer()).status).toBe(204);
    expect(game(r).status).toBe(204); // no phone yet
    expect(phone(r)).toEqual({ status: 200, body: offer() });
    expect(phone(r, answer()).status).toBe(204);
    expect(game(r)).toEqual({ status: 200, body: answer() });
  });

  it('gives a room to one phone only, until the game opens it again', () => {
    const r = new Rendezvous();
    game(r, offer()); phone(r, answer(1));
    expect(phone(r).status).toBe(204); // spoken for
    expect(phone(r, answer(2)).status).toBe(409);
    expect(phone(r, answer(1)).status).toBe(204); // the same phone repeating itself
    expect(game(r, offer(2)).status).toBe(204); // the link was lost: a new offer
    expect(game(r).status).toBe(204);
    expect(phone(r)).toEqual({ status: 200, body: offer(2) });
  });

  it('forgets a room after a few minutes, or at once when the game says so', () => {
    const r = new Rendezvous();
    game(r, offer(), 0); game(r, offer(), TTL_MS - 1);
    expect(phone(r, undefined, TTL_MS + 5).status).toBe(200); // the game was still there
    expect(phone(r, undefined, TTL_MS * 2 + 5).status).toBe(404);
    game(r, offer());
    expect(r.handle({ method: 'DELETE', room, side: 'game' }, 0).status).toBe(204);
    expect(phone(r).status).toBe(404);
  });

  it('refuses anything that is not a short description of a data connection', () => {
    const r = new Rendezvous();
    for (const bad of ['', 'x', '{}', 'null', answer(), JSON.stringify({ type: 'offer', sdp: 'hello' }), JSON.stringify({ type: 'offer', sdp: `${sdp()}m=video 9 UDP 96\r\n` }), JSON.stringify({ type: 'offer', sdp: sdp() + 'a'.repeat(MAX_BODY) })])
      expect(game(r, bad).status).toBe(400);
    for (const code of [null, '', '1234', 'abcd2345', 'ABCD234O', 'ABCD23456', '../../../']) expect(r.handle({ method: 'GET', room: code, side: 'phone' }).status).toBe(400);
    expect(r.handle({ method: 'GET', room, side: 'other' }).status).toBe(400);
    expect(r.handle({ method: 'PUT', room, side: 'game' }).status).toBe(405);
    expect(r.rooms.size).toBe(0);
    // Nothing but the two known fields is passed on.
    game(r, JSON.stringify({ type: 'offer', sdp: sdp(), extra: '<script>' }));
    expect(phone(r).body).toBe(offer());
  });

  it('keeps a bounded number of rooms', () => {
    const r = new Rendezvous();
    for (let i = 0; i < MAX_ROOMS; i++) expect(r.handle({ method: 'POST', room: newOnlineRoom(), side: 'game', body: offer(i) }, 0).status).toBe(204);
    expect(game(r, offer()).status).toBe(503);
    expect(game(r, offer(), TTL_MS + 1).status).toBe(204);
  });

  it('makes room codes that are easy to read, and knows where the local relay is', () => {
    for (let i = 0; i < 200; i++) expect(newOnlineRoom()).toMatch(ONLINE_ROOM_RE);
    expect(['localhost', '127.0.0.1', '192.168.1.20', '10.0.0.4', '172.20.1.1', 'mac.local'].every(hasRelay)).toBe(true);
    expect(['jolly-pond.azurestaticapps.net', '172.40.1.1', '192.169.1.1', 'localhost.example.com'].some(hasRelay)).toBe(false);
  });
});
