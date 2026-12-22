/**
 * How the game and a phone find each other over the internet: each leaves its connection details here for the other, once.
 * After that they talk directly (packages/phone-link/rtc.ts), and nothing of the match or the motion passes through.
 *
 * Kept in memory only, for at most TTL_MS. A second copy of this program would not know a room, so both sides repeat
 * themselves until they are connected (rtc.ts). Untrusted input: the code, the size and the form are checked, the number of
 * rooms is bounded, and a room takes one answer.
 */
export const TTL_MS = 3 * 60_000;
export const MAX_ROOMS = 400;
export const MAX_BODY = 6000;
/** Letters and digits that cannot be mistaken for each other. */
export const CODE_RE = /^[2-9A-HJ-NP-Z]{8}$/;

/** @typedef {{ offer: string; answer?: string; at: number }} Room */

/** @param {string} body @param {'offer' | 'answer'} type */
function description(body, type) {
  if (typeof body !== 'string' || body.length > MAX_BODY) return null;
  try {
    const d = JSON.parse(body);
    // A description for a data channel and nothing else: no sound, no picture.
    if (d?.type !== type || typeof d.sdp !== 'string' || !d.sdp.startsWith('v=0') || !/^m=application /m.test(d.sdp) || /^m=(audio|video)/m.test(d.sdp)) return null;
    return JSON.stringify({ type, sdp: d.sdp });
  } catch { return null; }
}

export class Rendezvous {
  /** @type {Map<string, Room>} */
  rooms = new Map();

  /**
   * @param {{ method: string; room: string | null; side: string | null; body?: string }} request side: 'game' or 'phone', who is asking
   * @param {number} now ms
   * @returns {{ status: number; body?: string }}
   */
  handle({ method, room, side, body = '' }, now = Date.now()) {
    if (!room || !CODE_RE.test(room) || (side !== 'game' && side !== 'phone')) return { status: 400 };
    for (const [code, r] of this.rooms) if (now - r.at > TTL_MS) this.rooms.delete(code);
    const known = this.rooms.get(room);
    if (method === 'GET') {
      // An offer that already has its answer is spoken for: the next phone waits for a new one.
      const waiting = side === 'phone' ? (known?.answer ? undefined : known?.offer) : known?.answer;
      return waiting ? { status: 200, body: waiting } : { status: known ? 204 : 404 };
    }
    if (method === 'DELETE') { this.rooms.delete(room); return { status: 204 }; }
    if (method !== 'POST') return { status: 405 };
    const text = description(body, side === 'game' ? 'offer' : 'answer');
    if (!text) return { status: 400 };
    if (side === 'game') {
      if (known?.offer === text) { known.at = now; return { status: 204 }; }
      if (!known && this.rooms.size >= MAX_ROOMS) return { status: 503 };
      this.rooms.set(room, { offer: text, at: now }); // the game starts again after a lost link: the old answer is void
      return { status: 204 };
    }
    if (!known) return { status: 404 };
    if (known.answer && known.answer !== text) return { status: 409 };
    known.answer = text;
    return { status: 204 };
  }
}
