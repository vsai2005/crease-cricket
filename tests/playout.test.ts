import { describe, expect, it } from 'vitest';
import { BatPlayout } from '../packages/cricket/playout';
import { batAt } from '../packages/cricket/livebat';

/** One authoritative bat transform: the drawn bat is the collider's own interpolation of the physics samples. */
const swing = (t: number) => { const a = t / 300; return { grip: { x: Math.sin(a) * 0.4, y: 1.1, z: 9 - Math.cos(a) * 0.2 }, tip: { x: Math.sin(a) * 0.4 + Math.sin(a + 1) * 0.8, y: 0.4, z: 9 - Math.cos(a + 1) * 0.6 } }; };

describe('bat playout', () => {
  it('draws exactly the collision sweep interpolation, never ahead of the newest sample, and moves every frame', () => {
    const p = new BatPlayout(); const samples: { t: number; grip: { x: number; y: number; z: number }; tip: { x: number; y: number; z: number }; trusted: boolean }[] = [];
    const AGE = 120, IV = 80;
    let lastDrawn: { x: number; y: number; z: number } | null = null, still = 0, frames = 0, maxJump = 0;
    let nextT = 0;
    for (let now = AGE; now < 3000; now += 1000 / 30) {
      while (nextT + AGE <= now) { const s = swing(nextT); p.push(nextT, s.grip, s.tip, nextT + AGE); samples.push({ t: nextT, ...s, trusted: true }); nextT += IV; }
      const d = p.sample(now); if (!d || now < 600) continue;
      // Exactly the collider's interpolation between the bracketing physics samples.
      const i = samples.findIndex(s => s.t >= d.t);
      if (i > 0 && samples[i].t > d.t) { const ref = batAt(samples[i - 1], samples[i], d.t); expect(Math.hypot(ref.grip.x - d.grip.x, ref.grip.y - d.grip.y, ref.grip.z - d.grip.z)).toBeLessThan(1e-9); expect(Math.hypot(ref.tip.x - d.tip.x, ref.tip.y - d.tip.y, ref.tip.z - d.tip.z)).toBeLessThan(1e-9); }
      expect(d.t).toBeLessThanOrEqual(samples.at(-1)!.t); // no prediction
      if (lastDrawn) { const j = Math.hypot(d.tip.x - lastDrawn.x, d.tip.y - lastDrawn.y, d.tip.z - lastDrawn.z); if (j < 1e-6) still++; maxJump = Math.max(maxJump, j); frames++; }
      lastDrawn = d.tip;
    }
    expect(still / frames).toBeLessThan(0.05); // continuous: the bat moves on (almost) every render frame
    expect(maxJump).toBeLessThan(0.12); // no jumps when samples arrive (true motion here is up to ~0.07 m per frame)
  });
  it('holds the newest real pose when samples stop (no extrapolation), and restarts cleanly after a long gap', () => {
    const p = new BatPlayout();
    for (let t = 0; t <= 400; t += 80) { const s = swing(t); p.push(t, s.grip, s.tip, t + 100); }
    const held = p.sample(2000)!; expect(held.t).toBe(400);
    const s = swing(3000); p.push(3000, s.grip, s.tip, 3100);
    expect(p.sample(3100)!.t).toBe(3000);
  });
});
