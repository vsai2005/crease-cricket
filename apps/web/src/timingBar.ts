/**
 * Timing bar (Playability V4). The bar spans the ball's flight, from the bowler's release to just past the contact
 * time, so its zones are the real timing windows: gold = the swing times that score 'perfect', the light band = 'good'.
 * It used to span the whole delivery including the ~3.6 s run-up, with a fixed gold zone that began ~280 ms before
 * contact (beyond the 150 ms early window: a guaranteed miss) and moved only every 80 ms.
 * Pure: the caller draws it (the marker every frame, the zones per delivery).
 */
import { GOOD_TIMING_FRACTION, PERFECT_TIMING_FRACTION } from '../../../packages/cricket/shots';

export interface TimingInput { phase: string; time: number; releaseTime?: number; contactTime: number; timingWindow?: number; lateTimingWindow?: number }
export interface TimingBarView {
  /** Marker position 0..1 along the bar, or null before the release (the bowler is still running in). */
  marker: number | null;
  /** Bar fractions of the 'perfect' and 'good' windows and of the contact time. */
  perfect: [number, number]; good: [number, number]; contact: number;
}

/** Seconds of bar after the contact time (the late side of the window, plus room to see a late swing). */
const AFTER_CONTACT = 0.18;

export function timingBar(s: TimingInput): TimingBarView | null {
  if (s.releaseTime === undefined || !(s.contactTime > s.releaseTime)) return null;
  const early = s.timingWindow ?? 0.15, late = s.lateTimingWindow ?? 0.09;
  const t0 = s.releaseTime, span = s.contactTime - t0 + Math.max(AFTER_CONTACT, late * 1.5);
  const f = (t: number) => Math.min(1, Math.max(0, (t - t0) / span));
  const c = s.contactTime;
  return {
    marker: s.phase === 'bowling' && s.time >= t0 ? f(s.time) : null,
    perfect: [f(c - early * PERFECT_TIMING_FRACTION), f(c + late * PERFECT_TIMING_FRACTION)],
    good: [f(c - early * GOOD_TIMING_FRACTION), f(c + late * GOOD_TIMING_FRACTION)],
    contact: f(c),
  };
}
