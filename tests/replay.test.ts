import { describe, expect, it } from 'vitest';
import { CricketGame } from '../packages/cricket';
import { ReplayPlayer, ReplayRecorder, between, type ReplayFrame } from '../apps/web/src/replay';

/** One ball, hit through the covers and recorded as the live game does (60 pictures a second, 30 samples a second). */
function record(seed = 11) {
  const g = new CricketGame({ seed, difficulty: 'practice', overs: 5 }), rec = new ReplayRecorder();
  g.start(); let hit = false, t = 100, contact = 0;
  for (let i = 0; i < 60 * 20 && g.getSnapshot().phase !== 'result'; i++) {
    g.update(1 / 60); t += 1 / 60; const s = g.getSnapshot();
    if (!hit && s.stage === 'delivery' && s.time >= s.contactTime - .03) { g.swing('cover', .8); hit = true; }
    const bat = s.events?.find(e => e.type === 'bat'); if (bat && !contact) contact = t - (s.time - bat.t);
    rec.push(t, s, null);
  }
  return { clip: rec.clip(12), contact };
}

describe('replay', () => {
  const { clip, contact } = record();
  it('moves in every drawn picture, in slow motion too', () => {
    const p = new ReplayPlayer(); p.start(clip, contact);
    let last: ReplayFrame | null = null, held = 0, frames = 0, slowest = 1, step = 0;
    for (let f = p.step(1 / 60); f; f = p.step(1 / 60)) {
      if (last) {
        frames++; const dt = f.snap.time - last.snap.time; if (dt <= 0) held++; slowest = Math.min(slowest, dt * 60);
        for (const [i, a] of (f.snap.fielders ?? []).entries()) { const b = last.snap.fielders![i]; if (b.state !== 'bowl') step = Math.max(step, Math.hypot(a.x - b.x, a.z - b.z)); }
      }
      last = f;
    }
    expect(frames).toBeGreaterThan(300);
    expect(held).toBe(0);
    expect(slowest).toBeGreaterThan(.2); expect(slowest).toBeLessThan(.4);
    expect(step).toBeLessThan(.2); // nobody runs faster than 12 m/s
  });
  it('says how long it is until the live picture comes back, for the sweep that covers the cut', () => {
    const p = new ReplayPlayer(); expect(p.left).toBe(0); p.start(clip, null); const all = p.left; expect(all).toBeGreaterThan(5);
    p.step(1); expect(p.left).toBeCloseTo(all - 1, 5); while (p.step(1 / 60)) expect(p.left).toBeGreaterThan(0); expect(p.left).toBe(0);
  });
  it('takes the ball to the bat, not past the corner', () => {
    const i = clip.findIndex(f => f.snap.events?.some(e => e.type === 'bat')), a = clip[i - 1], b = clip[i], e = b.snap.events!.find(v => v.type === 'bat')!;
    let near = Infinity;
    for (let k = 0; k <= 1; k += .01) { const p = between(a, b, k).snap.ball; near = Math.min(near, Math.hypot(p.x - e.x!, p.y - e.y!, p.z - e.z!)); }
    expect(near).toBeLessThan(.03);
  });
  it('keeps the recorded samples as they were and never mixes two balls', () => {
    const a = clip[20], b = clip[21], copy = JSON.stringify([a, b]);
    expect(between(a, b, 0)).toBe(a);
    expect(between(a, b, .5).snap.time).toBeCloseTo((a.snap.time + b.snap.time) / 2);
    expect(JSON.stringify([a, b])).toBe(copy);
    const next: ReplayFrame = { ...a, t: b.t + .1, snap: { ...a.snap, time: .02, stage: 'runup', phase: 'bowling' } };
    expect(between(clip.at(-1)!, next, .5)).toBe(clip.at(-1)!);
  });
});
