import React, { useEffect, useRef, useState } from 'react';
import type { MovementMode, PoseFrame } from '../../../packages/motion-sdk/index';
import { guideFor, type Guide } from './guideRules';

const ARROWS = { up: '▲', down: '▼', left: '◀', right: '▶' } as const;

/** Large, readable-from-2-3-metres banner telling the player where to stand; optionally speaks changes. */
export function PositionGuide({ frameRef, video, mode, state, calibration, voice, free = false }: {
  frameRef: React.MutableRefObject<PoseFrame | null>; video: React.RefObject<HTMLVideoElement | null>;
  mode: MovementMode; state: string; calibration: number; voice: boolean; free?: boolean;
}) {
  const [guide, setGuide] = useState<Guide>({ code: 'no-person', ok: false, message: 'Step into the camera view.', arrow: null });
  const luma = useRef<number | null>(null), canvas = useRef<HTMLCanvasElement | null>(null);
  const spoken = useRef({ code: '', at: 0 }), pending = useRef({ code: '', since: 0 });
  const live = useRef({ mode, state, calibration, voice, free }); live.current = { mode, state, calibration, voice, free };

  useEffect(() => {
    let n = 0;
    const id = setInterval(() => {
      const v = video.current, now = performance.now();
      if (++n % 3 === 0 && v && v.readyState >= 2) { // brightness sample ~ every 1 s on a 24x18 thumbnail
        const c = (canvas.current ??= document.createElement('canvas')); c.width = 24; c.height = 18;
        const g = c.getContext('2d', { willReadFrequently: true });
        if (g) { g.drawImage(v, 0, 0, 24, 18); const d = g.getImageData(0, 0, 24, 18).data; let s = 0; for (let i = 0; i < d.length; i += 4) s += 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]; luma.current = s / (d.length / 4); }
      }
      const { mode, state, calibration, voice, free } = live.current;
      const frame = frameRef.current && now - frameRef.current.timestamp < 1500 ? frameRef.current : null;
      const next = guideFor(frame, mode, luma.current, state === 'calibrating' && calibration > 0.02, !free);
      setGuide(prev => (prev.code === next.code && prev.message === next.message ? prev : next));
      // Speak only after a message has been stable for 0.8 s, and not repeat the same one within 6 s.
      if (pending.current.code !== next.code) pending.current = { code: next.code, since: now };
      else if (voice && next.code !== 'hold' && now - pending.current.since > 800 && (spoken.current.code !== next.code || now - spoken.current.at > 6000) && 'speechSynthesis' in window) {
        spoken.current = { code: next.code, at: now };
        try { speechSynthesis.cancel(); speechSynthesis.speak(new SpeechSynthesisUtterance(next.message.replace('…', ''))); } catch { /* speech is optional */ }
      }
    }, 300);
    return () => { clearInterval(id); try { speechSynthesis.cancel(); } catch { /* ignore */ } };
  }, [frameRef, video]);

  if (state === 'ready' || state === 'error' || state === 'stopped') return null;
  if (state === 'requesting' || state === 'loading') {
    // The model is not running yet, so we cannot judge position: do not tell the player to step into view.
    return <div className="position-guide wait" role="status" aria-live="polite"><span className="pg-text">{state === 'requesting' ? 'Allow the camera to begin.' : 'Getting ready… stand comfortably with your hands visible.'}</span></div>;
  }
  return <div className={`position-guide ${guide.ok ? 'ok' : 'adjust'}`} role="status" aria-live="polite">
    {guide.arrow && <span className="pg-arrow" aria-hidden="true">{ARROWS[guide.arrow]}</span>}
    <span className="pg-text">{guide.message}</span>
  </div>;
}
