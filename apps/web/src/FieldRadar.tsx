import { useEffect, useRef, type RefObject } from 'react';
import type { GameSnapshot } from '../../../packages/cricket';
import { BOUNDARY } from '../../../packages/cricket/config';
import { aimCovered, fieldMap, type MapDot } from './input/fieldMap';

/** `aim`: the batting stick, x to the right and y towards the bowler; null when there is none. */
export interface Radar { draw(s: GameSnapshot, now: number, aim: MapDot | null): void }

/** Below 1, distances near the middle are drawn a little larger, so close fielders do not cover each other. */
const SPREAD = 0.78;
/** Metres to map units: 1 at the rope on every side. The bowler's end is up, as in the batting camera. */
export function toRadar(x: number, z: number) {
  const u = x / BOUNDARY.rx, v = z / BOUNDARY.rz, r = Math.hypot(u, v), k = r > 0 ? r ** (SPREAD - 1) : 0;
  return { x: u * k, y: v * k };
}

const INTERVAL_MS = 60, TAU = Math.PI * 2;
const STRIKER = { x: 0, z: 9.5 };
/** Law-like inner ring: two half circles of 27.4 m round the stumps, joined by straight lines. */
const RING_R = 27.43, STUMPS_Z = 10.06;

function background(size: number): HTMLCanvasElement {
  const c = document.createElement('canvas'); c.width = c.height = size;
  const g = c.getContext('2d')!, r = size / 2, k = r * 0.94;
  g.translate(r, r);
  g.save();
  g.beginPath(); g.arc(0, 0, k, 0, TAU); g.clip();
  g.fillStyle = '#1f6b33'; g.fillRect(-r, -r, size, size);
  g.fillStyle = '#277a3c';
  const band = k / 5;
  for (let i = -5; i < 5; i += 2) g.fillRect(-r, i * band, size, band);
  const shade = g.createRadialGradient(0, -k * 0.3, k * 0.2, 0, 0, k);
  shade.addColorStop(0, '#ffffff14'); shade.addColorStop(1, '#00140a66');
  g.fillStyle = shade; g.fillRect(-r, -r, size, size);
  g.restore();
  g.strokeStyle = '#ffffff73'; g.lineWidth = Math.max(1, size / 130); g.setLineDash([size / 45, size / 60]);
  g.beginPath();
  for (let i = 0; i < 72; i++) {
    const a = i / 72 * TAU, p = toRadar(Math.cos(a) * RING_R, Math.sin(a) * RING_R + Math.sign(Math.sin(a)) * STUMPS_Z);
    if (i) g.lineTo(p.x * k, p.y * k); else g.moveTo(p.x * k, p.y * k);
  }
  g.closePath(); g.stroke();
  const off = toRadar(0, STUMPS_Z).y * k;
  g.setLineDash([]);
  g.fillStyle = '#d8bd85'; g.beginPath(); g.roundRect(-size * 0.017, -off * 1.12, size * 0.034, off * 2.24, size * 0.008); g.fill();
  g.strokeStyle = '#f4f8ffd9'; g.lineWidth = Math.max(1.5, size / 70); g.beginPath(); g.arc(0, 0, k, 0, TAU); g.stroke();
  return c;
}

/** The whole field from above, like the map in a television broadcast: everyone's place, and the ball while it is live. */
export function FieldRadar({ radar }: { radar: RefObject<Radar | null> }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = canvas.current!, g = c.getContext('2d')!;
    let ground: HTMLCanvasElement | null = null, last = -Infinity;
    const trail: { x: number; y: number }[] = [];
    let ballId = -1;
    const dot = (p: { x: number; y: number }, r: number, fill: string, k: number, rim = '#06122a') => {
      g.beginPath(); g.arc(p.x * k, p.y * k, r, 0, TAU); g.fillStyle = rim; g.fill();
      g.beginPath(); g.arc(p.x * k, p.y * k, r * 0.72, 0, TAU); g.fillStyle = fill; g.fill();
    };
    radar.current = {
      draw(s, now, aim) {
        if (now - last < INTERVAL_MS) return;
        last = now;
        const size = Math.round(c.clientWidth * Math.min(2, devicePixelRatio || 1));
        if (!size) return;
        if (!ground || c.width !== size) { c.width = c.height = size; ground = background(size); }
        const r = size / 2, k = r * 0.94, unit = size / 100;
        g.setTransform(1, 0, 0, 1, 0, 0);
        g.clearRect(0, 0, size, size); g.drawImage(ground, 0, 0);
        g.translate(r, r);
        const from = toRadar(STRIKER.x, STRIKER.z), live = s.stage === 'in-play';
        if (aim && !live && Math.hypot(aim.x, aim.y) > 0) {
          const angle = Math.atan2(-aim.y / BOUNDARY.rz, aim.x / BOUNDARY.rx), half = 0.16, covered = aimCovered(fieldMap(s.fielders ?? []), aim);
          g.save(); g.beginPath(); g.arc(0, 0, k, 0, TAU); g.clip();
          g.beginPath(); g.moveTo(from.x * k, from.y * k); g.arc(from.x * k, from.y * k, size, angle - half, angle + half); g.closePath();
          g.fillStyle = covered ? '#ffb53c80' : '#8dffb88c'; g.fill(); g.restore();
        }
        for (const f of s.fielders ?? []) dot(toRadar(f.x, f.z), (f.role === 'fielder' ? 3.9 : 3.4) * unit, f.hasBall ? '#ffffff' : f.role === 'fielder' ? '#ff9a3c' : '#ffc890', k);
        for (const b of s.runners ?? []) dot(toRadar(b.x, b.z), 3.2 * unit, '#6cc7ff', k);
        if (ballId !== s.history.length) { ballId = s.history.length; trail.length = 0; }
        if (live || s.stage === 'delivery') {
          const p = toRadar(s.ball.x, s.ball.z), d = Math.hypot(p.x, p.y), b = d > 1.04 ? { x: p.x / d * 1.04, y: p.y / d * 1.04 } : p;
          if (live) { trail.push(b); if (trail.length > 90) trail.shift(); }
          if (trail.length > 1) {
            g.beginPath(); trail.forEach((t, i) => i ? g.lineTo(t.x * k, t.y * k) : g.moveTo(t.x * k, t.y * k));
            g.strokeStyle = '#ffffffb3'; g.lineWidth = 1.5 * unit; g.stroke();
          }
          dot(b, 3.6 * unit, '#ff3b30', k, '#ffffff');
        }
      },
    };
    return () => { radar.current = null; };
  }, [radar]);
  return <canvas ref={canvas} className="field-radar" role="img" aria-label="Field map: orange fielders, blue batters, red ball" />;
}
