import type { GraphicsQuality } from '../../../../packages/ui';

export function pixelRatio(dpr: number, scale: number) {
  return Math.min(dpr, 2) * scale;
}

type AutoTier = 'balanced' | 'low';
// demoted: Balanced was once measured too slow here, so Auto never promotes again (no Low/Balanced cycling).
type History = { matches: number; tier?: AutoTier; demoted?: true };
// v3: v2 histories could hold a false demotion measured during webcam play (pose inference loading the GPU); re-measure.
const key = 'cricket.graphics.auto.v3';

export function readHistory(): History {
  try {
    const h = JSON.parse(localStorage.getItem(key) ?? 'null');
    if (Number.isSafeInteger(h?.matches) && h.matches >= 0 &&
        (h.tier === 'low' || h.tier === 'balanced' || h.tier === undefined) &&
        (h.demoted === undefined || h.demoted === true)) return h;
  } catch { /* Storage can be blocked. */ }
  return { matches: 0 };
}

function save(history: History) {
  try { localStorage.setItem(key, JSON.stringify(history)); } catch { /* Session only. */ }
}

// Measure on the first Auto match and every fifth one after, starting from the remembered tier.
// A device with no history starts on its default (Low on touch screens), so slow phones never
// pay for a Balanced trial; Low is promoted only when it shows clear headroom.
export function matchPlan(history: History, fallback: AutoTier = 'balanced') {
  const matches = history.matches + 1;
  const measure = !history.tier || matches % 5 === 0;
  return { matches, measure, start: history.tier ?? fallback };
}

const p95 = (values: readonly number[]) => [...values].sort((a,b) => a-b)[Math.floor(values.length * .95)];

/** Graphics V2 high-end step 1: on a phone, Balanced now draws the full scene, so the decision uses the time each draw
 *  takes (`works`, ms of CPU in the frame's draw), not just the gap between frames: on Low the refresh gap read ~17 ms
 *  on fast and mid phones alike, while the draw work read 9 ms on a fast one, 17 on a 2x slower one, 39 at 4x.
 *  Low moves up when callback p95 <= 20 ms and draw work p95 <= LOW_WORK_UP. Balanced stays while its draw work p95 is
 *  at most BALANCED_WORK_DOWN (full scene: 17-19 ms fast, 42 at 2x) and frames are not stalling (gap p95 <= 50 ms).
 *  Without work samples (older callers) the previous rules apply: gap p95 > 40 ms demotes. */
export const LOW_WORK_UP = 11;
export const BALANCED_WORK_DOWN = 30;
export function measuredTier(tier: AutoTier, callbacks: readonly number[], draws: readonly number[], works: readonly number[] = []): AutoTier {
  if (tier === 'balanced') {
    if (!works.length) return draws.length && p95(draws) > 40 ? 'low' : 'balanced';
    return p95(works) > BALANCED_WORK_DOWN || (draws.length && p95(draws) > 50) ? 'low' : 'balanced';
  }
  return callbacks.length && p95(callbacks) <= 20 && (!works.length || p95(works) <= LOW_WORK_UP) ? 'balanced' : 'low';
}

export function graphicsChoice(gfx: string | null, preference: GraphicsQuality | 'auto') {
  if (gfx === 'performance' || gfx === 'low') return 'low';
  if (gfx === 'high' || gfx === 'balanced') return 'balanced';
  return gfx === 'ultra' ? gfx : preference;
}

export class AutoGraphics {
  private history = readHistory();
  private callbacks: number[] = [];
  private draws: number[] = [];
  private works: number[] = [];
  private elapsed = 0;
  private sampling = false;
  readonly fallback: AutoTier;
  tier: AutoTier;

  constructor(touch = false) {
    this.fallback = touch ? 'low' : 'balanced';
    this.tier = this.history.tier ?? this.fallback;
  }

  begin() {
    const plan = matchPlan(this.history, this.fallback);
    this.history = { ...this.history, matches: plan.matches };
    save(this.history);
    this.callbacks = [];
    this.draws = [];
    this.works = [];
    this.elapsed = 0;
    this.sampling = plan.measure;
    // A remembered upgrade waits for the next page load (see sample).
    return this.tier = plan.start === 'balanced' && this.tier === 'low' ? 'low' : plan.start;
  }

  /** One animation callback during play: its interval, and the draw interval and draw work (ms) when it drew. */
  sample(callbackMs: number, drawMs?: number, workMs?: number) {
    if (!this.sampling || callbackMs <= 0) return;
    if (this.elapsed >= 1000) {
      this.callbacks.push(callbackMs);
      if (drawMs && drawMs > 0) this.draws.push(drawMs);
      if (workMs !== undefined && workMs >= 0) this.works.push(workMs);
    }
    this.elapsed += callbackMs;
    if (this.elapsed < 3000 || !this.callbacks.length) return;
    this.sampling = false;
    let measured = measuredTier(this.tier, this.callbacks, this.draws, this.works);
    if (measured === 'balanced' && this.tier === 'low' && this.history.demoted) measured = 'low';
    if (measured === 'low' && this.tier === 'balanced') this.history.demoted = true;
    this.history.tier = measured;
    save(this.history);
    // Switching up compiles the Balanced shaders, which froze play for 4-7 s on D3D. Apply an upgrade
    // at the next page load, inside the loading screen; apply a downgrade now, at the next ball.
    if (measured === this.tier || measured === 'balanced') return;
    return this.tier = measured;
  }
}

// Calibrate from the fast end of startup rAF intervals so asset loading stalls
// don't look like a slow display. Count missed refreshes without catch-up bursts.
export class RefreshPacer {
  private samples: number[] = [];
  private hz = 60;
  private ticks = 0;
  private remaining = 0;

  observe(ms: number) {
    if (this.samples.length < 30 && ms >= 4 && ms <= 36) {
      this.samples.push(ms);
      if (this.samples.length === 30) {
        const measured = 1000 / this.samples.sort((a,b) => a-b)[3];
        this.hz = [30, 50, 60, 75, 90, 100, 120, 144, 165, 180, 240].reduce((a,b) =>
          Math.abs(a-measured) < Math.abs(b-measured) ? a : b);
      }
    }
    this.ticks = Math.max(1, Math.round(ms * this.hz / 1000));
  }

  reset() { this.remaining = 0; }

  due(cap: number) {
    if (!cap) return true;
    const stride = Math.max(1, this.hz / cap);
    if (this.remaining > 0) {
      this.remaining -= this.ticks;
      if (this.remaining > 1e-6) return false;
      // Keep the refresh phase across a missed callback, discard entire lost frames.
      this.remaining %= stride;
    }
    this.remaining += stride;
    return true;
  }
}
