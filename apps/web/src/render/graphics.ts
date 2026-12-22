import type { GraphicsQuality } from '../../../../packages/ui';

export function pixelRatio(dpr: number, scale: number) {
  return Math.min(dpr, 2) * scale;
}

type AutoTier = 'balanced' | 'low' | 'high';
// demoted: Balanced was once measured too slow here, so Auto never promotes again (no Low/Balanced cycling).
type History = { matches: number; tier?: AutoTier; demoted?: true; failedHigh?: true; trial?: true };
// v4 records a pending next-load upgrade and permanently remembers an unsuccessful High trial.
// v5: same fields; v4 had put desktops on Performance for good because of a few long frames at the start of play.
const key = 'cricket.graphics.auto.v5';

export function readHistory(): History {
  try {
    const h = JSON.parse(localStorage.getItem(key) ?? 'null');
    if (Number.isSafeInteger(h?.matches) && h.matches >= 0 &&
        (h.tier === 'low' || h.tier === 'balanced' || h.tier === 'high' || h.tier === undefined) &&
        (h.demoted === undefined || h.demoted === true) &&
        (h.failedHigh === undefined || h.failedHigh === true) &&
        (h.trial === undefined || h.trial === true)) return h;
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
  const measure = history.trial === true || !history.tier || matches % 5 === 0;
  return { matches, measure, start: history.tier ?? fallback };
}

const p95 = (values: readonly number[]) => [...values].sort((a,b) => a-b)[Math.floor(values.length * .95)];

/** Graphics V2 high-end step 1: on a phone, Balanced and High draw the full scene, so the decision uses the time each draw
 *  takes (`works`, ms of CPU in the frame's draw), not just the gap between frames: on Low the refresh gap read ~17 ms
 *  on fast and mid phones alike, while the draw work read 9 ms on a fast one, 17 on a 2x slower one, 39 at 4x.
 *  Low moves up when callback p95 <= 20 ms and draw work p95 <= LOW_WORK_UP. Balanced and High stay while their draw work
 *  p95 is at most BALANCED_WORK_DOWN (full scene: 17-19 ms fast, 42 at 2x) and frames are not stalling (gap p95 <= 50 ms).
 *  Without work samples (older callers) the previous rules apply: gap p95 > 40 ms demotes.
 *  A touch device moves from Balanced to High only after two full seconds of fast callbacks and stable, cheap draws. */
export const LOW_WORK_UP = 11;
export const HIGH_WORK_UP = 20;
export const BALANCED_WORK_DOWN = 30;
export function measuredTier(tier: AutoTier, callbacks: readonly number[], draws: readonly number[], works: readonly number[] = [], phone = false): AutoTier {
  if (tier === 'low') return callbacks.length && p95(callbacks) <= 20 && (!works.length || p95(works) <= LOW_WORK_UP) ? 'balanced' : 'low';
  const slow = works.length ? p95(works) > BALANCED_WORK_DOWN || (draws.length > 0 && p95(draws) > 50) : draws.length > 0 && p95(draws) > 40;
  if (slow) return tier === 'high' ? 'balanced' : 'low';
  if (phone && tier === 'balanced' && callbacks.length >= 90 && draws.length >= 50 &&
      p95(callbacks) <= 18 && p95(draws) <= 36 && (!works.length || p95(works) <= HIGH_WORK_UP)) return 'high';
  return tier;
}

/** A desktop drops to Performance only when the typical frame is slow (under 25 a second). The p95 above is for phones: on
 *  a laptop the first seconds always hold a few long frames, and a steady 42 fps was judged too slow. */
export function desktopTier(draws: readonly number[]): AutoTier {
  return draws.length > 0 && [...draws].sort((a,b) => a-b)[draws.length >> 1] > 40 ? 'low' : 'balanced';
}

/** The full-detail batter and its maps. The file is optional: see tools/build_pwa.mjs for how it is kept offline. */
export const FULL_BATTER = '/assets/batter_premium.glb';
export const TURF_SCAN = '/assets/textures/turf_scan.ktx2'; // real grass detail, loaded by the same tiers as the full batter

/** Decided once, at page load. Phones on Balanced draw the full scene with the standard, smaller player files. */
export function usesFullBatter(tier: string, touch: boolean) {
  return tier === 'ultra' || tier === 'high' || (tier === 'balanced' && !touch);
}

export function graphicsChoice(gfx: string | null, preference: GraphicsQuality | 'auto') {
  if (gfx === 'performance' || gfx === 'low') return 'low';
  if (gfx === 'high' || gfx === 'balanced') return 'balanced';
  if (gfx === 'phone-high') return 'high';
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
  get touch() { return this.fallback === 'low'; }
  tier: AutoTier;

  constructor(touch = false) {
    this.fallback = touch ? 'low' : 'balanced';
    this.tier = this.history.tier ?? this.fallback;
    if (!touch && this.tier === 'high') this.tier = 'balanced';
  }

  begin() {
    const plan = matchPlan(this.history, this.fallback);
    this.history = { ...this.history, matches: plan.matches };
    save(this.history);
    this.callbacks = [];
    this.draws = [];
    this.works = [];
    this.elapsed = 0;
    // Never sample an upgrade using the old renderer in the same page.
    this.sampling = plan.measure && plan.start === this.tier;
    return this.tier;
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
    const current = this.tier;
    let measured = !this.touch && current === 'balanced' ? desktopTier(this.draws)
      : measuredTier(current, this.callbacks, this.draws, this.works, this.touch);
    if (current === 'low' && this.history.demoted) measured = 'low';
    if (measured === 'high' && this.history.failedHigh) measured = 'balanced';
    if (measured === 'low' && current === 'balanced') this.history.demoted = true;
    if (measured === 'balanced' && current === 'high') this.history.failedHigh = true;
    delete this.history.trial;
    const upgrade = current !== measured && (current === 'low' || measured === 'high');
    if (upgrade) this.history.trial = true;
    this.history.tier = measured;
    save(this.history);
    if (measured === current || upgrade) return;
    return this.tier = measured;
  }
}

const REFRESH_RATES = [30, 50, 60, 75, 90, 100, 120, 144, 165, 180, 240];
// Calibrate from the fast end of startup rAF intervals so asset loading stalls
// don't look like a slow display. Count missed refreshes without catch-up bursts.
export class RefreshPacer {
  private samples: number[] = [];
  private hz = 60;
  private ticks = 0;
  private remaining = 0;

  private candidate = 0;
  private changes = 0;
  observe(ms: number, followDisplay = false) {
    if (this.samples.length < 30 && ms >= 4 && ms <= 36) {
      this.samples.push(ms);
      if (this.samples.length === 30) {
        const measured = 1000 / this.samples.sort((a,b) => a-b)[3];
        this.hz = REFRESH_RATES.reduce((a,b) =>
          Math.abs(a-measured) < Math.abs(b-measured) ? a : b);
      }
    }
    // Startup may run at 30 Hz while a mobile browser is loading assets,
    // or a window can move from a laptop panel to an external monitor.
    // Require repeated fast callbacks before changing cadence. A single
    // short frame after a stall must not double the draw rate.
    if (followDisplay && this.samples.length === 30 && ms >= 4 && ms <= 36) {
      const measured = 1000/ms;
      const next = REFRESH_RATES.reduce((a,b) => Math.abs(a-measured)<Math.abs(b-measured)?a:b);
      if (next === this.hz || Math.abs(measured-next) > .06*next) this.changes=0;
      else {
        this.changes = next === this.candidate ? this.changes+1 : 1;
        this.candidate = next;
        if (this.changes >= 18) {
          this.hz = next;
          this.changes = 0;
          this.remaining = 0;
        }
      }
    } else this.changes=0;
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
