/**
 * The phone link on the website: a direct WebRTC connection between the game and the phone. The two find each other once
 * through the site's own small service (api/src/rendezvous.js). No other server takes part, so they must be able to reach
 * each other, which in practice means the same Wi-Fi. The local preview keeps its own relay (relay.ts).
 */
export const LINK_PATH = '/api/link';
const LETTERS = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
/** A room on the website: capitals and digits that cannot be mistaken for each other. */
export const ONLINE_ROOM_RE = /^[2-9A-HJ-NP-Z]{8}$/;
export const newOnlineRoom = () => Array.from(crypto.getRandomValues(new Uint8Array(8)), v => LETTERS[v % LETTERS.length]).join('');
/** The dev server and the local Wi-Fi preview have the relay; the website has the service. */
export const hasRelay = (hostname: string) => /^(localhost$|\[?::1|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(hostname) || hostname.endsWith('.local');

export type CloseReason = 'lost' | 'no-room' | 'unreachable' | 'no-service';
/** `sure`: must arrive (a tap). The rest is motion, where a late packet is worth nothing. */
export interface Channel { send(message: string, sure?: boolean): void; close(): void; readonly open: boolean }
export interface ChannelEvents { onOpen(): void; onMessage(message: string): void; onClose(why: CloseReason): void }

const GATHER_MS = 1500, ASK_MS = 1000, KEEP_MS = 20_000, WAIT_MS = 20_000;
const wait = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms));

/** Our side's details, once the addresses are in (they arrive within a moment; late ones are not worth waiting for). */
async function described(pc: RTCPeerConnection): Promise<string> {
  if (pc.iceGatheringState !== 'complete') await Promise.race([wait(GATHER_MS), new Promise<void>(resolve => {
    pc.addEventListener('icegatheringstatechange', () => { if (pc.iceGatheringState === 'complete') resolve(); });
  })]);
  const { type, sdp } = pc.localDescription!;
  return JSON.stringify({ type, sdp });
}

const url = (room: string, side: 'game' | 'phone') => `${LINK_PATH}?room=${room}&side=${side}`;
const ask = (room: string, side: 'game' | 'phone', body?: string) =>
  fetch(url(room, side), { method: body === undefined ? 'GET' : 'POST', body, cache: 'no-store' });

/** Both ends hold the same two streams, agreed in advance: motion (never waits for a lost packet) and taps. */
function open(events: ChannelEvents) {
  const pc = new RTCPeerConnection();
  const motion = pc.createDataChannel('motion', { negotiated: true, id: 0, ordered: false, maxPacketLifeTime: 120 });
  const taps = pc.createDataChannel('taps', { negotiated: true, id: 1 });
  let opened = false, over = false;
  const ready = () => motion.readyState === 'open' && taps.readyState === 'open';
  const end = (why: CloseReason) => { if (over) return; over = true; pc.close(); events.onClose(why); };
  for (const dc of [motion, taps]) {
    dc.onopen = () => { if (!over && !opened && ready()) { opened = true; events.onOpen(); } };
    dc.onmessage = e => { if (!over && typeof e.data === 'string') events.onMessage(e.data); };
    dc.onclose = () => end(opened ? 'lost' : 'unreachable');
  }
  pc.addEventListener('connectionstatechange', () => { if (pc.connectionState === 'failed') end(opened ? 'lost' : 'unreachable'); });
  return {
    pc, end, get over() { return over; }, get open() { return !over && ready(); },
    send: (message: string, sure = false) => { const dc = sure ? taps : motion; if (!over && dc.readyState === 'open' && dc.bufferedAmount < 16_384) dc.send(message); },
    close: () => { over = true; pc.close(); },
  };
}

/** The game's end: opens the room and waits, as long as it takes, for a phone. */
export function hostChannel(room: string, events: ChannelEvents): Channel {
  const line = open({ ...events, onOpen: () => { leave(); events.onOpen(); } }), { pc } = line;
  // The room has done its work (or is given up): nobody else needs to see it.
  const leave = () => { void fetch(url(room, 'game'), { method: 'DELETE', keepalive: true }).catch(() => {}); };
  void (async () => {
    try {
      await pc.setLocalDescription(await pc.createOffer());
      const offer = await described(pc);
      let told = -Infinity, failures = 0;
      while (!line.over && !pc.remoteDescription) {
        try {
          if (Date.now() - told > KEEP_MS) {
            const r = await ask(room, 'game', offer);
            if (!r.ok) throw new Error(`link service: ${r.status}`); // a site without the service answers 404 or 405
            told = Date.now();
          }
          const r = await ask(room, 'game');
          if (r.status === 200 && !line.over) await pc.setRemoteDescription(JSON.parse(await r.text()) as RTCSessionDescriptionInit);
          else if (r.status === 404) told = -Infinity; // the service was restarted: tell it again
          failures = 0;
        } catch { if (++failures > 4) { line.end('no-service'); return; } }
        await wait(ASK_MS);
      }
      await wait(WAIT_MS);
      if (!line.open) line.end('unreachable');
    } catch { line.end('no-service'); }
  })();
  return { get open() { return line.open; }, send: line.send, close: () => { if (!line.over) { line.close(); leave(); } } };
}

/** The phone's end: reads the room and answers it. */
export function joinChannel(room: string, events: ChannelEvents): Channel {
  const line = open(events), { pc } = line;
  void (async () => {
    try {
      const end = Date.now() + WAIT_MS;
      let offer: RTCSessionDescriptionInit | null = null, reached = false;
      while (!line.over && !offer && Date.now() < end) {
        const r = await ask(room, 'phone').catch(() => null);
        reached ||= !!r;
        if (r?.status === 200) offer = JSON.parse(await r.text()) as RTCSessionDescriptionInit;
        else await wait(ASK_MS);
      }
      if (line.over) return;
      if (!offer) { line.end(reached ? 'no-room' : 'no-service'); return; }
      await pc.setRemoteDescription(offer);
      await pc.setLocalDescription(await pc.createAnswer());
      const answer = await described(pc), until = Date.now() + WAIT_MS;
      let given = false;
      while (!line.over && !line.open && Date.now() < until) {
        if (!given) {
          const r = await ask(room, 'phone', answer).catch(() => null);
          if (r?.status === 409) break; // another phone was quicker
          given = r?.status === 204;
        }
        await wait(given ? 100 : ASK_MS);
      }
      if (!line.open) line.end('unreachable');
    } catch { line.end('unreachable'); }
  })();
  return line;
}
