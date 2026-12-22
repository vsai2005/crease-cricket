import { describe, expect, it } from 'vitest';
import { BatPlayout } from '../packages/cricket/playout';
import { batAt } from '../packages/cricket/livebat';

/** Drawn bat = the authoritative measured trajectory, extended (inferred, flagged, bounded) only for display. */
type P = { x: number; y: number; z: number };
const swing = (t: number) => { const a = t / 300; return { grip: { x: Math.sin(a) * 0.4, y: 1.1, z: 9 - Math.cos(a) * 0.2 }, tip: { x: Math.sin(a) * 0.4 + Math.sin(a + 1) * 0.8, y: 0.4, z: 9 - Math.cos(a + 1) * 0.6 } }; };

describe('bat playout', () => {
  it('the measured trajectory is exactly the collision sweep between physics samples', () => {
    const p = new BatPlayout(); const samples: { t: number; grip: P; tip: P; trusted: boolean }[] = [];
    for (let t = 0; t <= 800; t += 80) { const s = swing(t); p.push(t, s.grip, s.tip, t + 120); samples.push({ t, ...s, trusted: true }); }
    for (let t = 5; t < 800; t += 37) {
      const i = samples.findIndex(s => s.t >= t), ref = batAt(samples[i - 1], samples[i], t), m = p.at(t)!;
      expect(Math.hypot(ref.tip.x - m.tip.x, ref.tip.y - m.tip.y, ref.tip.z - m.tip.z)).toBeLessThan(1e-9);
      expect(m.inferredMs).toBe(0);
    }
  });
  it('no added delay: drawn at the newest capture time; inferred beyond it only up to one interval, flagged; smooth', () => {
    const p = new BatPlayout(); const AGE = 120, IV = 80;
    let nextT = 0, newest = -Infinity, prev: P | null = null, still = 0, frames = 0, maxJump = 0;
    for (let now = AGE; now < 3000; now += 1000 / 30) {
      while (nextT + AGE <= now) { const s = swing(nextT); p.push(nextT, s.grip, s.tip, nextT + AGE); newest = nextT; nextT += IV; }
      const d = p.sample(now)!; if (now < 600) { prev = d.tip; continue; }
      expect(d.t).toBeLessThanOrEqual(newest + p.predictMs + 1e-9);
      expect(d.t).toBeGreaterThanOrEqual(newest - 1e-9); // never behind the newest measurement: no playout delay
      if (d.t > newest) expect(d.inferredMs).toBeGreaterThan(0);
      const j = Math.hypot(d.tip.x - prev!.x, d.tip.y - prev!.y, d.tip.z - prev!.z); if (j < 1e-6) still++; maxJump = Math.max(maxJump, j); frames++; prev = d.tip;
    }
    expect(still / frames).toBeLessThan(0.05);
    expect(maxJump).toBeLessThan(0.2); // true motion here is up to ~0.1 m per frame; corrections are blended, never snapped
  });
  it('when measurements stop, the inferred extension stops within its damped bound and stays there', () => {
    const p = new BatPlayout();
    for (let t = 0; t <= 400; t += 80) { const s = swing(t); p.push(t, s.grip, s.tip, t + 100); }
    p.sample(500); const a = p.sample(1000)!, b = p.sample(1300)!;
    expect(a.t).toBeLessThanOrEqual(400 + p.predictMs);
    expect(Math.hypot(a.tip.x - b.tip.x, a.tip.y - b.tip.y, a.tip.z - b.tip.z)).toBeLessThan(1e-6);
  });
});

it('holds a brief lost pose without carrying velocity through a missing observation',()=>{
  const p=new BatPlayout();
  for(const t of [0,50])p.push(t,swing(t).grip,swing(t).tip,t+60);
  const last=p.sample(110)!;
  p.lost(125);
  expect(p.at(50)).toBeNull();
  expect(p.sample(180)?.grip).toEqual(last.grip);
  p.lost(230);
  expect(p.sample(280)).toBeNull();
  const next=swing(500);
  p.push(500,next.grip,next.tip,560);
  expect(p.sample(580)?.grip).toEqual(next.grip);
  expect(p.missing).toBe(false);
});
