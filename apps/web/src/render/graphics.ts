import type { GraphicsQuality } from '../../../../packages/ui';

export function pixelRatio(dpr: number, scale: number) {
  return Math.min(dpr, 2) * scale;
}

/** Phones on Performance: up to this many pixels per CSS pixel, starting at PHONE_START_SCALE of it (1.7; it was 1.5 until the pitch and
 * the crowd cost the graphics chip a fifth less, which now goes into sharpness). */
export const PHONE_DENSITY = 2;
export const PHONE_START_SCALE = .85;

type AutoTier = 'balanced' | 'low';
type History = { matches: number; tier?: AutoTier };
// v6: phones are no longer measured for a costlier picture (see AutoGraphics), so what v5 remembered for them is dropped.
const key = 'cricket.graphics.auto.v6';

export function readHistory(): History {
  try {
    const h = JSON.parse(localStorage.getItem(key) ?? 'null');
    if (Number.isSafeInteger(h?.matches) && h.matches >= 0 && (h.tier === 'low' || h.tier === 'balanced' || h.tier === undefined)) return h;
  } catch { /* Storage can be blocked. */ }
  return { matches: 0 };
}

function save(history: History) {
  try { localStorage.setItem(key, JSON.stringify(history)); } catch { /* Session only. */ }
}

/** Measure on the first Auto match and every fifth one after, starting from the remembered tier. */
export function matchPlan(history: History, fallback: AutoTier = 'balanced') {
  const matches = history.matches + 1;
  return { matches, measure: !history.tier || matches % 5 === 0, start: history.tier ?? fallback };
}

/** A desktop drops to Performance only when the typical frame is slow (under 25 a second): on a laptop the first seconds
 *  always hold a few long frames, and a steady 42 fps was once judged too slow by its 95th percentile. */
export function desktopTier(draws: readonly number[]): AutoTier {
  return draws.length > 0 && [...draws].sort((a,b) => a-b)[draws.length >> 1] > 40 ? 'low' : 'balanced';
}

/** The full-detail batter and its maps, on every setting. The file is optional: see tools/build_pwa.mjs for how it is kept offline. */
export const FULL_BATTER = '/assets/batter_premium.glb';
/** The stadium for the Performance setting, 5 MB instead of 15, and the single seats left out of it (tools/slim_stadium.mjs). */
export const PHONE_STADIUM = '/assets/stadium_phone.glb', PHONE_SEATS = '/assets/stadium_seats.glb';
export const TURF_SCAN = '/assets/textures/turf_scan.ktx2'; // real grass detail

export function graphicsChoice(gfx: string | null, preference: GraphicsQuality | 'auto') {
  if (gfx === 'performance' || gfx === 'low') return 'low';
  if (gfx === 'high' || gfx === 'balanced') return 'balanced';
  if (gfx === 'phone-high') return 'high';
  return gfx === 'ultra' ? gfx : preference;
}

/**
 * The Auto setting. A phone always gets Performance: it now has the same players, crowd, turf and shadows as the other
 * settings, each in one draw, so spare power goes into a higher frame rate (PhoneRate) and a sharper picture (the dynamic
 * scale) and not into costlier shading. A computer starts on Balanced and drops, for good, only if it is slow.
 */
export class AutoGraphics {
  private history = readHistory();
  private draws: number[] = [];
  private elapsed = 0;
  private sampling = false;
  tier: AutoTier;

  constructor(readonly touch = false) { this.tier = touch ? 'low' : this.history.tier ?? 'balanced'; }

  begin() {
    if (this.touch) return this.tier;
    const plan = matchPlan(this.history);
    this.history = { ...this.history, matches: plan.matches };
    save(this.history);
    this.draws = [];
    this.elapsed = 0;
    this.sampling = plan.measure && this.tier !== 'low';
    return this.tier;
  }

  /** One animation callback during play: its interval, and the draw interval (ms) when it drew. Returns a new tier. */
  sample(callbackMs: number, drawMs?: number) {
    if (!this.sampling || callbackMs <= 0) return;
    if (this.elapsed >= 1000 && drawMs && drawMs > 0) this.draws.push(drawMs);
    this.elapsed += callbackMs;
    if (this.elapsed < 3000 || !this.draws.length) return;
    this.sampling = false;
    this.history.tier = desktopTier(this.draws);
    save(this.history);
    if (this.history.tier === this.tier) return;
    return this.tier = this.history.tier;
  }
}

/** What Auto draws a match with. In webcam play the picture shares the computer with the camera's body tracking: on the
 *  reference laptop Performance reads the player 16 times a second and 80 ms late, Balanced 9 times and 130 ms late. */
export function autoPicture(tier: AutoTier, webcam: boolean): AutoTier {
  return webcam ? 'low' : tier;
}

/**
 * How many frames a second a phone draws: 60 while it keeps up, else a steady 30, which feels better than an uneven 45.
 * A drop is remembered for the next matches; every fourth match, or a phone that turns out to have plenty of time, tries
 * 60 again. Two drops in one sitting settle it.
 */
export const PHONE_RATE = { window: 90, missed: 22, share: .22, badWindows: 2, easyWork: 6, easyWindows: 4, retry: 4 } as const;
const rateKey = 'cricket.phone.fps.v1';
export class PhoneRate {
  fps: 60 | 30 = 60;
  private gaps = 0; private late = 0; private slow = 0;
  private bad = 0; private easy = 0; private drops = 0;
  private matches = 0;
  constructor() {
    try {
      const h = JSON.parse(localStorage.getItem(rateKey) ?? 'null');
      if (h?.fps === 30 && Number.isSafeInteger(h.matches)) { this.fps = 30; this.matches = h.matches; }
    } catch { /* Storage can be blocked. */ }
  }
  private save() { try { localStorage.setItem(rateKey, JSON.stringify({ fps: this.fps, matches: this.matches })); } catch { /* Session only. */ } }
  private clear() { this.gaps = this.late = this.slow = 0; }
  begin() {
    this.clear(); this.bad = this.easy = 0;
    this.matches++;
    if (this.fps === 30 && this.drops < 2 && this.matches % PHONE_RATE.retry === 0) this.fps = 60;
    this.save();
  }
  /** One drawn frame in play: the time since the last one and the time spent drawing it (ms). True when the rate changed. */
  sample(gapMs: number, workMs: number): boolean {
    if (!(gapMs > 0) || gapMs > 250) return false; // a load or a tab switch
    this.gaps++;
    if (gapMs > PHONE_RATE.missed) this.late++;
    if (workMs > PHONE_RATE.easyWork) this.slow++;
    if (this.gaps < PHONE_RATE.window) return false;
    const late = this.late / this.gaps > PHONE_RATE.share, easy = this.slow / this.gaps < .1;
    this.clear();
    if (this.fps === 60) {
      this.bad = late ? this.bad + 1 : 0;
      if (this.bad < PHONE_RATE.badWindows) return false;
      this.fps = 30; this.drops++;
    } else {
      this.easy = easy ? this.easy + 1 : 0;
      if (this.easy < PHONE_RATE.easyWindows || this.drops >= 2) return false;
      this.fps = 60;
    }
    this.bad = this.easy = 0;
    this.save();
    return true;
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
