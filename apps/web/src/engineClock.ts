/**
 * Maps wall-clock times (performance.now, ms) to the game engine's timeline (s). Camera samples carry a capture time on
 * the wall clock; the engine places each sample at "engine now - lag". The engine clock does not run in lockstep with
 * the wall: the app caps one frame's step at 50 ms (long frames lose time), the engine stops while paused and restarts
 * at 0 for each delivery. Using the wall-clock age as the lag then misplaced samples on the engine timeline (too early
 * after long frames, out of order between them). This keeps recent (wall, engine) pairs and converts exactly.
 */
export class EngineClock {
  private pts: { w: number; e: number }[] = [];
  /** Record the engine time `engineS` reached at wall time `wallMs` (call after each engine update). */
  record(wallMs: number, engineS: number): void {
    const last = this.pts.at(-1);
    if (last && engineS < last.e - 1e-9) this.pts = []; // new delivery / reset: a new timeline
    if (last && wallMs <= last.w) return;
    this.pts.push({ w: wallMs, e: engineS });
    if (this.pts.length > 120) this.pts.shift();
  }
  reset(): void { this.pts = []; }
  /** Manual play runs in real time between rendered frames, up to the frame cap. */
  pressAt(captureMs: number, maxFrameSeconds: number): number | null {
    const last = this.pts.at(-1);
    if (!last) return null;
    if (captureMs > last.w) return last.e + Math.min(maxFrameSeconds, (captureMs - last.w) / 1000);
    return last.e - (this.lagOf(captureMs) ?? 0);
  }
  /**
   * Lag (s, on the engine timeline) of an event captured at wall time `captureMs`, relative to the engine's present time.
   * Null without history (callers fall back to the wall-clock age).
   */
  lagOf(captureMs: number): number | null {
    const p = this.pts, n = p.length;
    if (!n) return null;
    const now = p[n - 1];
    if (captureMs >= now.w) return 0;
    let e: number;
    if (captureMs <= p[0].w) e = p[0].e - (p[0].w - captureMs) / 1000; // before the history: assume real time
    else {
      let i = n - 1; while (i > 0 && p[i - 1].w > captureMs) i--;
      const a = p[i - 1], b = p[i], k = (captureMs - a.w) / (b.w - a.w);
      e = a.e + (b.e - a.e) * k;
    }
    return Math.max(0, now.e - e);
  }
}
