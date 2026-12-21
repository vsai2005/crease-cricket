import React, { useEffect, useRef } from 'react';
import type { BatPose } from '../../../packages/bat-tracking';
import type { PoseFrame } from '../../../packages/motion-sdk/index';
import type { BodyState } from '../../../packages/body-tracking';

/** Motion Lab overlay options (free-bat practice only; off in ordinary play). */
export type LabView = { skeleton: boolean; confidence: boolean; root: boolean; collider: boolean };

const BONES: [number, number][] = [[11, 12], [11, 13], [13, 15], [12, 14], [14, 16], [11, 23], [12, 24], [23, 24], [23, 25], [25, 27], [24, 26], [26, 28], [15, 19], [16, 20]];

/**
 * Draws the tracked skeleton and the ESTIMATED virtual bat over the (mirrored, object-fit: cover) camera preview,
 * so players can see exactly what the game sees. Local only; ~15 fps.
 */
export function CameraOverlay({ frameRef, batRef, video, lab, body }: { frameRef: React.MutableRefObject<PoseFrame | null>; batRef: React.MutableRefObject<BatPose | null>; video: React.RefObject<HTMLVideoElement | null>; lab?: LabView | null; body?: () => BodyState | null }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const labRef = useRef(lab); labRef.current = lab;
  const bodyRef = useRef(body); bodyRef.current = body;
  useEffect(() => {
    let lastFrame: PoseFrame | null | undefined, lastBat: BatPose | null = null;
    let videoWidth = 0, videoHeight = 0;
    const id = setInterval(() => {
      const c = canvas.current, v = video.current;
      if (!c || !v || !v.videoWidth) return;
      const W = c.clientWidth, H = c.clientHeight;
      const now = performance.now(), frame = frameRef.current, bat = batRef.current, L = labRef.current;
      const f = frame && frame.landmarks.length >= 33 * 4 && now - frame.timestamp <= 1000 ? frame : null;
      const b = f && bat && now - bat.timestamp < 1000 ? bat : null;
      const resized = c.width !== W || c.height !== H;
      // Let the lab repaint live diagnostics. In play redraw on new input,
      // expiry, resize or orientation changes even if the camera stalls.
      if (!L && !resized && videoWidth === v.videoWidth && videoHeight === v.videoHeight &&
          lastFrame === f && lastBat === b) return;
      if (resized) { c.width = W; c.height = H; }
      const g = c.getContext('2d'); if (!g) return;
      g.clearRect(0, 0, W, H);
      lastFrame = L ? undefined : f; lastBat = b;
      videoWidth = v.videoWidth; videoHeight = v.videoHeight;
      if (!f) return;
      const s = Math.max(W / v.videoWidth, H / v.videoHeight), ox = (W - v.videoWidth * s) / 2, oy = (H - v.videoHeight * s) / 2;
      const P = (x: number, y: number) => [ox + x * v.videoWidth * s, oy + y * v.videoHeight * s] as const;
      const l = f.landmarks, vis = (i: number) => l[i * 4 + 3] >= 0.5;
      if (!L || L.skeleton) {
        g.lineWidth = 3; g.strokeStyle = 'rgba(120,220,255,.85)';
        g.beginPath();
        for (const [a, b] of BONES) if (vis(a) && vis(b)) { g.moveTo(...P(l[a * 4], l[a * 4 + 1])); g.lineTo(...P(l[b * 4], l[b * 4 + 1])); }
        g.stroke();
      }
      // Joint confidence (Motion Lab): green >= 0.8, amber >= 0.5, red below (not used for play).
      if (!L?.confidence) { g.fillStyle = '#ffffff'; g.beginPath(); }
      for (let i = L?.confidence ? 0 : 11; i < 33; i++) {
        const c = l[i * 4 + 3];
        if (!L?.confidence && !vis(i)) continue;
        if (L?.confidence) {
          g.fillStyle = c >= 0.8 ? '#5dff8a' : c >= 0.5 ? '#ffc24a' : '#ff5a5a';
          g.beginPath();
        }
        const [x, y] = P(l[i * 4], l[i * 4 + 1]);
        if (!L?.confidence) g.moveTo(x + 3, y);
        g.arc(x, y, L?.confidence ? 4 : 3, 0, Math.PI * 2);
        if (L?.confidence) g.fill();
      }
      if (!L?.confidence) g.fill();
      const bs = L?.root ? bodyRef.current?.() : null;
      if (L?.root && bs?.root) {
        // Top-down play-space map: camera at the top, +/-1 m around the reference; feet filled when planted.
        const m = Math.min(W, H) * 0.28, x0 = W - m - 10, y0 = H - m - 10, k = m / 2.4;
        g.fillStyle = 'rgba(0,0,0,.55)'; g.fillRect(x0, y0, m, m);
        g.strokeStyle = 'rgba(255,255,255,.35)'; g.lineWidth = 1; g.strokeRect(x0 + m / 2 - k, y0 + m / 2 - k, 2 * k, 2 * k);
        const pt = (p: { x: number; z: number }) => [x0 + m / 2 + p.x * k, y0 + m / 2 + p.z * k] as const;
        const [rx, ry] = pt(bs.root.pelvis); g.fillStyle = '#7fd8ff'; g.beginPath(); g.arc(rx, ry, 6, 0, Math.PI * 2); g.fill();
        bs.feet.forEach((ft, i) => { if (!ft) return; const [fx, fy] = pt(ft.position); g.strokeStyle = i ? '#ff9f6b' : '#9bff6b'; g.fillStyle = g.strokeStyle; g.beginPath(); g.arc(fx, fy, 4, 0, Math.PI * 2); if (ft.planted) g.fill(); else g.stroke(); });
        g.fillStyle = '#fff'; g.font = '11px sans-serif'; g.fillText(`root ${bs.root.pelvis.x.toFixed(2)} / ${bs.root.pelvis.z.toFixed(2)} m (est.)`, x0 + 4, y0 + 12);
      }
      if (b) {
        const a = f.aspectRatio || 4 / 3;
        const [gx, gy] = P(b.imageGrip.x / a, b.imageGrip.y), [tx, ty] = P(b.imageTip.x / a, b.imageTip.y);
        g.lineWidth = 8; g.lineCap = 'round'; g.strokeStyle = b.trusted ? 'rgba(255,170,60,.95)' : 'rgba(255,90,90,.6)';
        g.beginPath(); g.moveTo(gx, gy); g.lineTo(tx, ty); g.stroke();
        g.fillStyle = '#ffd27a'; g.beginPath(); g.arc(gx, gy, 6, 0, Math.PI * 2); g.fill();
      }
    }, 66);
    return () => clearInterval(id);
  }, [frameRef, batRef, video]);
  return <canvas ref={canvas} className="camera-overlay" aria-hidden="true" />;
}
