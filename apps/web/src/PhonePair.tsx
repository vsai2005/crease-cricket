import React from 'react';
import { encodeQr, qrSvg } from '../../../packages/phone-link/qr';
import { ROOM_RE } from '../../../packages/phone-link/protocol';
import type { PhoneLinkState } from './phoneBat';

const qr = (url: string) => { try { return qrSvg(encodeQr(url), 4); } catch { return ''; } };

/** How to connect the phone, and how far it is. */
export function PhonePair({ room, state, fresh, hz, problem, children }: { room: string; state: PhoneLinkState | 'off'; fresh: boolean; hz: number; problem?: string; children?: React.ReactNode }) {
  const url = `${location.protocol}//${location.host}/phone.html?room=${room}`, online = !ROOM_RE.test(room);
  const joined = state === 'linked' || state === 'calibrated', ready = state === 'calibrated';
  const step = (n: number, done: boolean, now: boolean, text: string) => <li className={done ? 'done' : now ? 'now' : ''}><b>{done ? '✓' : n}</b>{text}</li>;
  return <div className="phone-pair">
    <div className="phone-qr" aria-label="QR code with the phone link" dangerouslySetInnerHTML={{ __html: qr(url) }}/>
    <div className="phone-steps">
      <ol>
        {step(1, joined, !joined, 'Scan with the phone camera and tap Start.')}
        {step(2, ready, joined && !ready, 'Hold the phone like a bat, its top edge pointing at this screen. Tap Calibrate.')}
        {step(3, false, ready, 'Swing when the ball arrives.')}
      </ol>
      <p role="status">{problem ? problem : ready ? fresh ? `Ready · ${hz} readings a second` : 'Waiting for the phone to move…' : joined ? 'Phone connected.' : state === 'closed' ? 'Connecting again…' : 'Waiting for the phone…'}</p>
      <p className="tiny">Both on the same Wi-Fi. No camera? Open <code>{url.replace(/^https?:\/\//, '')}</code></p>
      {!online && /^(localhost|127\.)/.test(location.hostname) && <p className="warn">Open the game from its Wi-Fi address (shown when the preview starts), not localhost, so the phone can reach it.</p>}
      {children && <div className="phone-actions">{children}</div>}
    </div>
  </div>;
}
