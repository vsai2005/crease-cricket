import type { GraphicsQuality } from '../../../../packages/ui';

export function pixelRatio(dpr: number, scale: number) {
  return Math.min(dpr, 2) * scale;
}

type AutoTier = 'balanced' | 'low' | 'high';
// demoted: Balanced was once measured too slow here, so Auto never promotes again (no Low/Balanced cycling).
type History = { matches: number; tier?: AutoTier; demoted?: true; failedHigh?: true; trial?: true };
// v4 records a pending next-load upgrade and permanently remembers an unsuccessful High trial.
const key = 'cricket.graphics.auto.v4';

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

/** Balanced stays while draw p95 is at most 40 ms. Low moves up only when callback p95 is at most
 *  20 ms: then even drawn frames fit one 60 Hz refresh, which the 30 fps phone cap would hide. */
export function measuredTier(tier: AutoTier, callbacks: readonly number[], draws: readonly number[], phone = false): AutoTier {
  if (tier === 'high') return draws.length && p95(draws) > 40 ? 'balanced' : 'high';
  // A full two seconds of fast callbacks and stable paced draws on Balanced
  // are required before spending more pixels on a touch device.
  if (phone && tier === 'balanced' && callbacks.length >= 90 && draws.length >= 50 &&
      p95(callbacks) <= 18 && p95(draws) <= 36) return 'high';
  if (tier === 'balanced') return draws.length && p95(draws) > 40 ? 'low' : 'balanced';
  return callbacks.length && p95(callbacks) <= 20 ? 'balanced' : 'low';
}

/** The full-detail batter and its maps. The file is optional: see tools/build_pwa.mjs for how it is kept offline. */
export const FULL_BATTER = '/assets/batter_premium.glb';

/** Decided once, at page load. Phones on Balanced draw players without textures, so they would only pay for the download. */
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
  private elapsed = 0;
  private sampling = false;
  readonly fallback: AutoTier;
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
    this.elapsed = 0;
    // Never sample an upgrade using the old renderer in the same page.
    this.sampling = plan.measure && plan.start === this.tier;
    return this.tier;
  }

  /** One animation callback during play: its interval, and the draw interval when it drew. */
  sample(callbackMs: number, drawMs?: number) {
    if (!this.sampling || callbackMs <= 0) return;
    if (this.elapsed >= 1000) {
      this.callbacks.push(callbackMs);
      if (drawMs && drawMs > 0) this.draws.push(drawMs);
    }
    this.elapsed += callbackMs;
    if (this.elapsed < 3000 || !this.callbacks.length) return;
    this.sampling = false;
    const current = this.tier;
    let measured = measuredTier(current, this.callbacks, this.draws, this.fallback === 'low');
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
