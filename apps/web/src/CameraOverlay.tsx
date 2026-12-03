import React, { useEffect, useRef } from 'react';
import type { BatPose } from '../../../packages/bat-tracking';
import type { PoseFrame } from '../../../packages/motion-sdk/index';

const BONES: [number, number][] = [[11, 12], [11, 13], [13, 15], [12, 14], [14, 16], [11, 23], [12, 24], [23, 24], [23, 25], [25, 27], [24, 26], [26, 28], [15, 19], [16, 20]];

/**
 * Draws the tracked skeleton and the ESTIMATED virtual bat over the (mirrored, object-fit: cover) camera preview,
 * so players can see exactly what the game sees. Local only; ~15 fps.
 */
export function CameraOverlay({ frameRef, batRef, video }: { frameRef: React.MutableRefObject<PoseFrame | null>; batRef: React.MutableRefObject<BatPose | null>; video: React.RefObject<HTMLVideoElement | null> }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const id = setInterval(() => {
      const c = canvas.current, v = video.current, f = frameRef.current;
      if (!c || !v || !v.videoWidth) return;
      const W = c.clientWidth, H = c.clientHeight;
      if (c.width !== W || c.height !== H) { c.width = W; c.height = H; }
      const g = c.getContext('2d'); if (!g) return;
      g.clearRect(0, 0, W, H);
      if (!f || f.landmarks.length < 33 * 4 || performance.now() - f.timestamp > 1000) return;
      const s = Math.max(W / v.videoWidth, H / v.videoHeight), ox = (W - v.videoWidth * s) / 2, oy = (H - v.videoHeight * s) / 2;
      const P = (x: number, y: number) => [ox + x * v.videoWidth * s, oy + y * v.videoHeight * s] as const;
      const l = f.landmarks, vis = (i: number) => l[i * 4 + 3] >= 0.5;
      g.lineWidth = 3; g.strokeStyle = 'rgba(120,220,255,.85)';
      for (const [a, b] of BONES) if (vis(a) && vis(b)) { g.beginPath(); g.moveTo(...P(l[a * 4], l[a * 4 + 1])); g.lineTo(...P(l[b * 4], l[b * 4 + 1])); g.stroke(); }
      g.fillStyle = '#ffffff';
      for (let i = 11; i < 33; i++) if (vis(i)) { const [x, y] = P(l[i * 4], l[i * 4 + 1]); g.beginPath(); g.arc(x, y, 3, 0, Math.PI * 2); g.fill(); }
      const b = batRef.current;
      if (b && performance.now() - b.timestamp < 1000) {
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
