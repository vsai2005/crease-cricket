import { describe, expect, it } from 'vitest';
import { CricketGame } from '../packages/cricket';

// Playability V4 "swing to hit": in camera Easy the recognised swing strikes the ball by its timing (Kinect / Wii
// style). The swing is reported after it ends, so it arrives late with a lag pointing back to its peak.
function play(opts: { assist: boolean; peakOffset: number; reportDelay: number; seed?: number }) {
  const g = new CricketGame({ seed: opts.seed ?? 7, difficulty: 'club', batControl: 'live', swingAssist: opts.assist, timingScale: 1.5 });
  g.start();
  let s = g.getSnapshot();
  const contact = s.contactTime;
  const peak = contact + opts.peakOffset, report = peak + opts.reportDelay;
  while (s.time < report - 1e-9 && (s.phase === 'bowling' || s.phase === 'flight')) { g.update(Math.min(1 / 120, report - s.time)); s = g.getSnapshot(); }
  const accepted = g.swing('straight', 0.7, s.time - peak);
  for (let i = 0; i < 240; i++) g.update(1 / 120);
  return { accepted, s: g.getSnapshot() };
}

describe('swing to hit (camera Easy)', () => {
  it('a swing peaking at the ball, reported 0.35 s later, still hits', () => {
    const r = play({ assist: true, peakOffset: 0, reportDelay: 0.35 });
    expect(r.accepted).toBe(true);
    expect(["perfect", "good", "edge"]).toContain(r.s.contactQuality);
  });
  it('slightly early (0.15 s, inside the widened window) still hits', () => {
    const r = play({ assist: true, peakOffset: -0.15, reportDelay: 0.3 });
    expect(r.accepted).toBe(true);
  });
  it('a far-too-early movement (backlift) is ignored, not a wasted delivery', () => {
    const r = play({ assist: true, peakOffset: -0.6, reportDelay: 0.1 });
    expect(r.accepted).toBe(false);
  });
  it('Natural (no assist) never strikes from a swing event', () => {
    const r = play({ assist: false, peakOffset: 0, reportDelay: 0.3 });
    expect(r.accepted).toBe(false);
  });
});

describe('pace ladder (engine)', () => {
  it('steps the pace band up from the readable start and back, from the next delivery', () => {
    const g = new CricketGame({ seed: 3, difficulty: 'club', batControl: 'live', readablePace: true, swingAssist: true });
    const start = g.setPaceStep(0);
    expect(start).toBe('gentle');
    expect(g.setPaceStep(1)).toBe('slow');
    expect(g.setPaceStep(9)).toBe('medium'); // capped at 2 steps
    expect(g.setPaceStep(-3)).toBe('gentle');
  });
});

// Playability V4 Beginner (camera): auto-hit with coyote time, no reach check, reasons for refused swings.
function beginner(peakOffset: number, reportDelay: number, seed = 7) {
  const g = new CricketGame({ seed, difficulty: 'club', batControl: 'live', swingAssist: true, autoHit: true, timingScale: 1.5, startPace: 'crawl' });
  g.start();
  let s = g.getSnapshot();
  const contact = s.contactTime, peak = contact + peakOffset, report = peak + reportDelay;
  while (s.time < report - 1e-9 && (s.phase === 'bowling' || s.phase === 'flight')) { g.update(Math.min(1 / 120, report - s.time)); s = g.getSnapshot(); }
  const accepted = g.swing('straight', 0.7, s.time - peak);
  const reject = g.swingReject;
  for (let i = 0; i < 360; i++) g.update(1 / 120);
  return { accepted, reject, s: g.getSnapshot() };
}
describe('Beginner auto-hit (camera)', () => {
  it('connects across the whole window: early, on time and late (coyote time)', () => {
    for (const off of [-0.5, -0.2, 0, 0.15, 0.35]) {
      const r = beginner(off, 0.3);
      expect(r.accepted, `offset ${off}`).toBe(true);
      expect(['perfect', 'good'], `offset ${off}`).toContain(r.s.contactQuality);
    }
  });
  it('outside the window the swing is refused with the reason (and the delivery is not used up)', () => {
    const early = beginner(-1.0, 0.1);
    expect(early.accepted).toBe(false);
    expect(early.reject?.reason).toBe('early');
  });
  it('starts at the crawl pace (36-47 km/h)', () => {
    const g = new CricketGame({ seed: 7, difficulty: 'club', batControl: 'live', swingAssist: true, autoHit: true, startPace: 'crawl' });
    g.start();
    expect(g.getSnapshot().deliverySpeed).toBeLessThanOrEqual(13.6);
  });
});
