import { describe, expect, it } from 'vitest';
import { EngineClock } from '../apps/web/src/engineClock';

describe('wall clock -> engine timeline', () => {
  it('converts a capture time exactly when the engine lost time on long frames', () => {
    const c = new EngineClock();
    // 40 ms frames, but every third frame takes 90 ms and the engine only advances 50 ms (the app's step cap).
    let w = 0, e = 0;
    for (let i = 0; i < 30; i++) { const dw = i % 3 === 2 ? 90 : 40; w += dw; e += Math.min(dw, 50) / 1000; c.record(w, e); }
    const capture = w - 200; // a pose captured 200 ms of wall time ago
    const lag = c.lagOf(capture)!;
    expect(lag).toBeLessThan(0.2); // fewer engine seconds passed than wall seconds
    // Exact: engine time at the capture moment, from the recorded pairs.
    let ew = 0, ee = 0, at = 0; for (let i = 0; i < 30; i++) { const dw = i % 3 === 2 ? 90 : 40; const nw = ew + dw, ne = ee + Math.min(dw, 50) / 1000; if (ew <= capture && capture <= nw) at = ee + (ne - ee) * (capture - ew) / dw; ew = nw; ee = ne; }
    expect(lag).toBeCloseTo(e - at, 9);
  });
  it('starts a new timeline when the engine clock restarts (new delivery), and falls back to real time before history', () => {
    const c = new EngineClock();
    c.record(1000, 7.5); c.record(1040, 7.54);
    c.record(1080, 0.02); // start(): engine time restarts
    expect(c.lagOf(1080)).toBe(0);
    expect(c.lagOf(1000)).toBeCloseTo(0.08, 9); // 80 ms before the new timeline's history: real time assumed
    expect(new EngineClock().lagOf(5)).toBeNull();
  });
});
