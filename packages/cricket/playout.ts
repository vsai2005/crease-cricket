/**
 * Motion SDK V4: one authoritative, time-consistent bat transform for rendering and collision.
 *
 * The physics receives every camera bat sample (world grip and tip, at its capture time) and sweeps the bat between
 * consecutive samples: grip linear, blade direction slerped (livebat.ts `batAt`). The drawn bat is the SAME function of
 * time, evaluated at a playout time a little behind the newest sample: always interpolated between two real samples,
 * never predicted, so the visible bat is exactly where the collider is at that instant and no predicted pose can ever
 * touch the ball (no phantom hits).
 *
 * Why a playout delay: drawing only the newest sample made the bat step at the pose rate (10-15 Hz): on real-inference
 * swing recordings 66-73 % of 30 Hz render frames did not move the bat at all. Interpolating one pose interval behind
 * the newest sample removed most of that (4-15 % still frames, p95 per-frame jump 58-68 -> 34-38 cm) while the drawn
 * bat's error against where the bat really was at render time stayed within 0-3 cm of the newest-sample display.
 * Linear extrapolation (prediction) was measured worse (Stage 6/7). The cost: the drawn bat is one pose interval
 * (~90-100 ms at 10-14 poses/s) further behind the player.
 */
import { batAt, type BatSample } from './livebat';
import type { Point } from './physics';

export interface PlayoutSample { t: number; grip: Point; tip: Point }

export class BatPlayout {
  private hist: BatSample[] = [];
  private intervals: number[] = [];
  private clock: number | null = null;
  private lastRender = -Infinity;
  private lastArrival = -Infinity;
  /** Playout delay behind the newest sample (ms): the median recent pose interval, bounded. */
  delayMs = 90;
  static readonly MIN_DELAY = 40;
  static readonly MAX_DELAY = 160;
  /** A pause in samples longer than this restarts the playout at the newest sample (no slow-motion catch-up). */
  static readonly GAP_MS = 350;

  reset(): void { this.hist = []; this.intervals = []; this.clock = null; this.lastRender = this.lastArrival = -Infinity; }

  /** A trusted camera bat sample (wall-clock capture time, ms) as sent to the physics. Untrusted samples are not drawn
   * from either: the playout holds the last trusted pose. */
  push(tMs: number, grip: Point, tip: Point, arrivalMs: number): void {
    const last = this.hist.at(-1);
    if (last && tMs <= last.t) return;
    if (last) {
      const dt = tMs - last.t;
      if (dt > BatPlayout.GAP_MS) { this.hist = []; this.clock = null; }
      else { this.intervals.push(dt); if (this.intervals.length > 15) this.intervals.shift(); }
      const s = [...this.intervals].sort((a, b) => a - b);
      if (s.length >= 3) this.delayMs = Math.min(BatPlayout.MAX_DELAY, Math.max(BatPlayout.MIN_DELAY, s[s.length >> 1]));
    }
    this.hist.push({ t: tMs, grip: { ...grip }, tip: { ...tip }, trusted: true });
    if (this.hist.length > 16) this.hist.shift();
    this.lastArrival = arrivalMs;
  }

  /** Playout time (wall clock of capture, ms) for render time `nowMs`, or null without samples. */
  timeAt(nowMs: number): number | null {
    const newest = this.hist.at(-1);
    if (!newest) return null;
    // Target: the newest capture time advanced in real time since it arrived, minus the playout delay.
    const target = newest.t + (nowMs - this.lastArrival) - this.delayMs;
    if (this.clock === null || nowMs - this.lastRender > BatPlayout.GAP_MS) this.clock = target;
    else {
      // Run in real time, slewing gently (<= 15 % of elapsed time) toward the target so arrivals never make it jump.
      const dt = Math.max(0, nowMs - this.lastRender);
      this.clock += dt;
      const err = target - this.clock, slew = 0.15 * dt;
      this.clock += Math.max(-slew, Math.min(slew, err));
      if (Math.abs(err) > 2 * this.delayMs) this.clock = target;
    }
    this.lastRender = nowMs;
    // Never ahead of the newest real sample (no prediction), never before the oldest kept one.
    this.clock = Math.min(newest.t, Math.max(this.hist[0].t, this.clock));
    return this.clock;
  }

  /** The bat at playout time: the same interpolation the collision sweep uses between the two bracketing samples. */
  sample(nowMs: number): PlayoutSample | null {
    const t = this.timeAt(nowMs);
    if (t === null) return null;
    return this.at(t);
  }

  /** Interpolated bat at a capture time inside the kept history (grip linear, blade slerped, bat length kept). */
  at(t: number): PlayoutSample | null {
    const h = this.hist;
    if (!h.length) return null;
    if (t <= h[0].t) return { t: h[0].t, grip: { ...h[0].grip }, tip: { ...h[0].tip } };
    for (let i = 1; i < h.length; i++) {
      if (h[i].t >= t) { const b = batAt(h[i - 1], h[i], t); return { t, grip: b.grip, tip: b.tip }; }
    }
    const n = h[h.length - 1];
    return { t: n.t, grip: { ...n.grip }, tip: { ...n.tip } };
  }
}
