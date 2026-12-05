import { describe, expect, it } from 'vitest';
import { timingBar } from '../apps/web/src/timingBar';
import { classifyTiming } from '../packages/cricket/shots';
import { RULES } from '../packages/cricket/config';

// Playability V4 regression: the bar spanned the run-up too, and its fixed gold zone began ~280 ms before contact,
// beyond the 150 ms early window, so swinging as the marker entered gold always missed.
describe('timing bar', () => {
  const cases = [
    { release: 3.62, contact: 4.22, early: RULES.club.early, late: 0.055 },
    { release: 3.65, contact: 4.07, early: RULES.club.early, late: 0.042 },
    { release: 3.6, contact: 4.4, early: RULES.pro.early, late: 0.07 },
    { release: 2.5, contact: 3.4, early: RULES.practice.early, late: 0.12 },
  ];
  it('gold contains exactly the swing times the engine scores perfect, light gold exactly the good ones', () => {
    for (const c of cases) {
      const base = { phase: 'bowling', releaseTime: c.release, contactTime: c.contact, timingWindow: c.early, lateTimingWindow: c.late };
      const v = timingBar({ ...base, time: c.release })!;
      for (let t = c.release; t <= c.contact + 0.2; t += 0.001) {
        const m = timingBar({ ...base, time: t })!.marker!;
        const q = classifyTiming(t - c.contact, c.early, c.late);
        const inGold = m >= v.perfect[0] - 1e-9 && m <= v.perfect[1] + 1e-9;
        const inGood = m >= v.good[0] - 1e-9 && m <= v.good[1] + 1e-9;
        // Ignore the 1 ms sampling step at the boundaries.
        if (Math.abs(Math.abs(t - c.contact) - c.early * 0.24) < 0.0011 || Math.abs(t - c.contact - c.late * 0.24) < 0.0011) continue;
        if (Math.abs(Math.abs(t - c.contact) - c.early * 0.64) < 0.0011 || Math.abs(t - c.contact - c.late * 0.64) < 0.0011) continue;
        expect(inGold).toBe(q === 'perfect');
        expect(inGood).toBe(q === 'perfect' || q === 'good');
      }
    }
  });
  it('the marker is hidden during the run-up and moves from the release; zones sit inside the bar', () => {
    const s = { phase: 'bowling', releaseTime: 3.6, contactTime: 4.2, timingWindow: 0.15, lateTimingWindow: 0.05 };
    expect(timingBar({ ...s, time: 1.0 })!.marker).toBeNull();
    expect(timingBar({ ...s, time: 3.6 })!.marker).toBe(0);
    const v = timingBar({ ...s, time: 4.2 })!;
    expect(v.marker).toBeCloseTo(v.contact, 9);
    for (const x of [...v.perfect, ...v.good]) { expect(x).toBeGreaterThan(0); expect(x).toBeLessThan(1); }
    // The gold zone is a visible fraction of the bar (the whole flight, not the run-up as well).
    expect(v.perfect[1] - v.perfect[0]).toBeGreaterThan(0.05);
  });
  it('no bar before a delivery is planned', () => {
    expect(timingBar({ phase: 'ready', time: 0, contactTime: 0 })).toBeNull();
  });
});
