import type { GraphicsQuality } from '../../../../packages/ui';

export function pixelRatio(dpr: number, scale: number) {
  return Math.min(dpr, 2) * scale;
}

type AutoTier = 'balanced' | 'low';
type History = { matches: number; tier?: AutoTier };
const key = 'cricket.graphics.auto.v2';

export function readHistory(): History {
  try {
    const h = JSON.parse(localStorage.getItem(key) ?? 'null');
    if (Number.isSafeInteger(h?.matches) && h.matches >= 0 &&
        (h.tier === 'low' || h.tier === 'balanced' || h.tier === undefined)) return h;
  } catch { /* Storage can be blocked. */ }
  return { matches: 0 };
}

function save(history: History) {
  try { localStorage.setItem(key, JSON.stringify(history)); } catch { /* Session only. */ }
}

export function matchPlan(history: History) {
  const matches = history.matches + 1;
  const measure = !history.tier || matches % 5 === 0;
  return { matches, measure, start: measure ? 'balanced' as const : history.tier! };
}

export function measuredTier(intervals: readonly number[]): AutoTier {
  const sorted = [...intervals].sort((a,b) => a-b);
  return sorted[Math.floor(sorted.length * .95)] > 40 ? 'low' : 'balanced';
}

export function graphicsChoice(gfx: string | null, preference: GraphicsQuality | 'auto') {
  if (gfx === 'performance' || gfx === 'low') return 'low';
  if (gfx === 'high' || gfx === 'balanced') return 'balanced';
  return gfx === 'ultra' ? gfx : preference;
}

export class AutoGraphics {
  private history = readHistory();
  private intervals: number[] = [];
  private elapsed = 0;
  private sampling = false;
  tier: AutoTier = this.history.tier ?? 'balanced';

  begin() {
    const plan = matchPlan(this.history);
    this.history = { matches: plan.matches, tier: plan.measure ? undefined : plan.start };
    save(this.history);
    this.intervals = [];
    this.elapsed = 0;
    this.sampling = plan.measure;
    return this.tier = plan.start;
  }

  sample(ms: number) {
    if (!this.sampling || ms <= 0) return;
    if (this.elapsed >= 1000) this.intervals.push(ms);
    this.elapsed += ms;
    if (this.elapsed < 3000 || !this.intervals.length) return;
    this.sampling = false;
    this.tier = measuredTier(this.intervals);
    this.history.tier = this.tier;
    save(this.history);
    return this.tier;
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
