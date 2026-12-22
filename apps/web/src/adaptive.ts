/**
 * Hardware-adaptive rendering for camera play. Pose inference and the 3D view share one GPU/CPU; on the reference
 * Intel UHD laptop a lean render (scale 0.33, no shadows, 24 fps cap) raised accepted poses from 10.6 to 12.6 /s and
 * lowered p95 sample age from 191 to 173 ms. This controller measures the real workload (accepted poses per second,
 * p95 sample age) and steps DECORATIVE cost down first (crowd, then shadows, then render scale, then the frame cap)
 * before motion quality is ever touched; it steps back up when there is sustained headroom. Pure: the caller feeds
 * measurements and applies the returned tier.
 *
 * Playability V4: the render scale never goes below SCALE_FLOOR. The old 'minimal' tier (scale 0.33, ~420x240 on a
 * 1280x720 view) made the stadium a blur and the ball near the bat a ~1 px smudge, and this laptop never reaches the
 * 14 poses/s threshold (measured 10-12), so camera play always ended there. The remaining savings come from the crowd,
 * shadows and the frame cap.
 */
/** Lowest render scale camera play may use (fraction of the display's pixel ratio). */
export const SCALE_FLOOR = 0.6;
export interface RenderTier { name: 'full' | 'balanced' | 'lean' | 'minimal'; scale: number; shadows: boolean; crowd: boolean; fps: number }

export const TIERS: readonly RenderTier[] = [
  { name: 'full', scale: 0.8, shadows: true, crowd: true, fps: 30 },
  // The crowd is one call of flat pictures now (render/crowdPeople.ts), so it stays until the last step.
  { name: 'balanced', scale: 0.7, shadows: true, crowd: true, fps: 30 },
  { name: 'lean', scale: SCALE_FLOOR, shadows: false, crowd: true, fps: 30 },
  { name: 'minimal', scale: SCALE_FLOOR, shadows: false, crowd: false, fps: 24 },
];

export interface WorkloadSample { posesPerSec: number; ageP95Ms: number }

/** Below this pose rate or above this sample age the render steps down; above / below the second pair it may step up. */
export const ADAPT = { lowPoses: 14, highAge: 200, upPoses: 20, upAge: 160, downAfterMs: 3000, upAfterMs: 12000 } as const;
/** When the camera only has to recognise a swing (the ball waits for it), fewer and later poses will do. A real swing was
 * recognised every time at 9-11 poses a second and 140 ms. */
export const ADAPT_SWING: Record<keyof typeof ADAPT, number> = { lowPoses: 9, highAge: 260, upPoses: 13, upAge: 210, downAfterMs: 3000, upAfterMs: 12000 };

export class AdaptiveRender {
  limits: Record<keyof typeof ADAPT, number> = ADAPT;
  index = 1; // start balanced: the measured Stage 6 camera-play setting
  /** Highest tier allowed (the player's graphics setting): 'full' (0) to 'minimal' (3). The
   * controller still steps DOWN below it when poses suffer; it never steps above it. Balanced and Ultra: 0 (as before).
   * Performance: 2. */
  ceiling = 0;
  private badSince = -Infinity;
  private goodSince = -Infinity;
  /** Graphics V3 step 10: called when a step DOWN is due. Return true if it freed GPU time another way (the dynamic
   * render scale went down): the tier then stays and the bad window starts again. */
  beforeDrop?: () => boolean;
  get tier(): RenderTier { return TIERS[this.index]; }
  clearHistory() { this.badSince = this.goodSince = -Infinity; }
  reset() { this.index = Math.max(1, this.ceiling); this.badSince = this.goodSince = -Infinity; }
  /** Set the ceiling from the graphics setting; returns the tier when that changed the current one. */
  setCeiling(c: number): RenderTier | null {
    this.ceiling = Math.max(0, Math.min(TIERS.length - 1, c));
    if (this.index < this.ceiling) { this.index = this.ceiling; return this.tier; }
    return null;
  }

  /** Feed one measurement window (about once a second). Returns the tier when it changed, else null. */
  update(s: WorkloadSample, nowMs: number): RenderTier | null {
    if (!Number.isFinite(s.posesPerSec) || s.posesPerSec < 0) return null;
    const L = this.limits, bad = s.posesPerSec < L.lowPoses || s.ageP95Ms > L.highAge;
    const good = s.posesPerSec >= L.upPoses && s.ageP95Ms < L.upAge;
    if (bad) { if (this.badSince === -Infinity) this.badSince = nowMs; } else this.badSince = -Infinity;
    if (good) { if (this.goodSince === -Infinity) this.goodSince = nowMs; } else this.goodSince = -Infinity;
    if (bad && nowMs - this.badSince >= L.downAfterMs && this.index < TIERS.length - 1) {
      if (this.beforeDrop?.()) { this.badSince = nowMs; return null; }
      this.index++; this.badSince = -Infinity; return this.tier;
    }
    if (good && nowMs - this.goodSince >= L.upAfterMs && this.index > this.ceiling) {
      this.index--; this.goodSince = -Infinity; return this.tier;
    }
    return null;
  }
}

/**
 * Graphics V3 step 10: dynamic render scale. Moves the render scale between SCALE_MIN and 1.0 (a multiplier on the
 * tier's pixel ratio) from the measured frame time, before any tier is dropped. Hysteresis: the smoothed frame time
 * must stay over budget for DOWN_AFTER_MS to step down, and well under it (headroom) for UP_AFTER_MS to step up, in
 * 0.05 steps, so the canvas (and the post chain's targets) are resized rarely. Pure: feed frame times, apply the scale.
 */
/** `onBudget`: a vsync-locked display never shows frames shorter than its interval, so "within 4 % of the budget" is
 * the headroom signal; a step up that overshoots (a step down within `bounceMs`) doubles the wait before the next one. */
export const DYNAMIC_SCALE = { min: SCALE_FLOOR, max: 1, step: 0.05, over: 1.12, onBudget: 1.04, downAfterMs: 1000, upAfterMs: 4000, maxUpAfterMs: 64000, bounceMs: 3000, smoothing: 0.1, processor: .6 } as const;

export class FrameScaler {
  scale: number = DYNAMIC_SCALE.max;
  /** Smoothed frame time (ms), as fed. */
  frameMs = 0;
  private workMs = 0;
  private overSince = -Infinity;
  private underSince = -Infinity;
  private upAfterMs: number = DYNAMIC_SCALE.upAfterMs;
  private lastUpAt = -Infinity;
  /** budgetMs: the frame time to hold (1000 / target fps). */
  constructor(public budgetMs = 1000 / 60, public minScale: number = DYNAMIC_SCALE.min) {}
  get atFloor() { return this.scale <= this.minScale + 1e-6; }
  reset() { this.scale = DYNAMIC_SCALE.max; this.frameMs = 0; this.overSince = this.underSince = this.lastUpAt = -Infinity; this.upAfterMs = DYNAMIC_SCALE.upAfterMs; }

  /** One frame's duration (ms), and how much of it the processor spent on the draw. Returns the new scale when it
   * changed, else null. Frames over 250 ms (tab switch, load hitch) are ignored. Fewer pixels do not help a slow
   * processor, so a frame that is late because of it leaves the picture sharp. */
  update(frameMs: number, nowMs: number, workMs = 0): number | null {
    if (!(frameMs > 0) || frameMs > 250) return null;
    this.frameMs = this.frameMs ? this.frameMs + (frameMs - this.frameMs) * DYNAMIC_SCALE.smoothing : frameMs;
    this.workMs += (workMs - this.workMs) * DYNAMIC_SCALE.smoothing;
    const over = this.frameMs > this.budgetMs * DYNAMIC_SCALE.over && this.workMs < this.budgetMs * DYNAMIC_SCALE.processor;
    const under = this.frameMs <= this.budgetMs * DYNAMIC_SCALE.onBudget;
    if (over) { if (this.overSince === -Infinity) this.overSince = nowMs; } else this.overSince = -Infinity;
    if (under) { if (this.underSince === -Infinity) this.underSince = nowMs; } else this.underSince = -Infinity;
    if (over && nowMs - this.overSince >= DYNAMIC_SCALE.downAfterMs && !this.atFloor) {
      // The last step up did not fit: wait longer before trying again (no up / down oscillation).
      if (nowMs - this.lastUpAt < DYNAMIC_SCALE.bounceMs + DYNAMIC_SCALE.downAfterMs) this.upAfterMs = Math.min(DYNAMIC_SCALE.maxUpAfterMs, this.upAfterMs * 2);
      this.overSince = nowMs; return this.set(this.scale - DYNAMIC_SCALE.step);
    }
    if (under && nowMs - this.underSince >= this.upAfterMs && this.scale < DYNAMIC_SCALE.max) {
      this.underSince = nowMs; this.lastUpAt = nowMs; return this.set(this.scale + DYNAMIC_SCALE.step);
    }
    return null;
  }

  /** Step down now (a tier drop is pending). Returns true when the scale went down. */
  stepDown(): boolean {
    if (this.atFloor) return false;
    this.set(this.scale - DYNAMIC_SCALE.step);
    return true;
  }

  private set(v: number): number {
    this.scale = Math.round(Math.min(DYNAMIC_SCALE.max, Math.max(this.minScale, v)) * 100) / 100;
    return this.scale;
  }
}

/** Only stationary background fielders can skip animation in desktop camera play. */
export function backgroundFielder(index:number, state:string, hasBall:boolean, distanceSquared:number) {
  return index > 0 && state === 'ready' && !hasBall && distanceSquared > 12 ** 2;
}

/** Only trim fine joint corrections beyond the distant kit boundary.
 * The actor's clip, hop and position continue to follow the simulation. */
export function distantFieldDetail(index:number,state:string,hasBall:boolean,distanceSquared:number) {
  return index > 0 && !hasBall && distanceSquared > 16 ** 2 &&
    (state === 'split' || state === 'ready' || state === 'walk-in');
}

/** Smallest useful scaler setting, rounded down so the last step reaches the pixel floor. */
export function usefulMinimum(base:number,tierScale:number) {
  return Math.max(base,Math.min(1,Math.floor(100*SCALE_FLOOR/tierScale)/100));
}

type Counts = {results:number; framesSeen:number; ages:number[]};
export class PoseWindow {
  private start=0;
  private results=0;
  private trusted=0;
  private seen=0;
  private source?:Counts;
  reset(){this.source=undefined;}
  sample(s:Counts, now:number, trusted=s.results):WorkloadSample|null {
    if(this.source!==s || now<this.start || s.results<this.results || trusted<this.trusted){
      this.source=s; this.trusted=trusted; this.start=now; this.results=s.results; this.seen=s.framesSeen;
      return null;
    }
    const elapsed=now-this.start;
    if(elapsed<1000)return null;
    // Count only usable bat poses for the rate. Age still covers the full
    // inference workload, including results with uncertain wrist tracking.
    const usable=trusted-this.trusted;
    this.trusted=trusted;
    const n=s.results-this.results, frames=s.framesSeen-this.seen;
    this.start=now;this.results=s.results;this.seen=s.framesSeen;
    if(!n && !frames)return null;
    const ages=n?s.ages.slice(-n).sort((a,b)=>a-b):[];
    return {posesPerSec:usable*1000/elapsed,ageP95Ms:ages[Math.ceil(ages.length*.95)-1]??0};
  }
}

/** Allow a desktop camera session to try 60 Hz only with sustained spare
 * render and tracking time. A slow trial backs off for the next 30 s. */
export class CameraCadence {
  private fast=false;
  private good=0;
  private retryAt=0;
  private draws=0;
  private slow=0;
  reset(){ this.fast=false; this.good=this.draws=this.slow=this.retryAt=0; }
  get fps(){return this.fast?60:30;}
  draw(costMs:number,intervalMs:number){
    this.draws++;
    if(costMs>10 || intervalMs>(this.fast?24:42)) this.slow++;
  }
  sample(s:WorkloadSample,now:number){
    const eligible=this.draws>=(this.fast?50:28) && this.slow<=this.draws*.1 &&
      s.posesPerSec>=(this.fast?18:24) && s.ageP95Ms<=(this.fast?140:110);
    this.draws=this.slow=0;
    if(!eligible){
      if(this.fast)this.retryAt=now+30000;
      this.fast=false;this.good=0;
    }else if(now>=this.retryAt && ++this.good>=4) this.fast=true;
  }
}
