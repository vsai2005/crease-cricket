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
  { name: 'balanced', scale: 0.7, shadows: true, crowd: false, fps: 30 },
  { name: 'lean', scale: SCALE_FLOOR, shadows: false, crowd: false, fps: 30 },
  { name: 'minimal', scale: SCALE_FLOOR, shadows: false, crowd: false, fps: 24 },
];

export interface WorkloadSample { posesPerSec: number; ageP95Ms: number }

/** Below this pose rate or above this sample age the render steps down; above / below the second pair it may step up. */
export const ADAPT = { lowPoses: 14, highAge: 200, upPoses: 20, upAge: 160, downAfterMs: 3000, upAfterMs: 12000 } as const;

export class AdaptiveRender {
  index = 1; // start balanced: the measured Stage 6 camera-play setting
  /** Highest tier allowed (the player's graphics setting): 'full' (0) to 'minimal' (3). The
   * controller still steps DOWN below it when poses suffer; it never steps above it. Balanced and Ultra: 0 (as before).
   * Performance: 2. */
  ceiling = 0;
  private badSince = -Infinity;
  private goodSince = -Infinity;
  get tier(): RenderTier { return TIERS[this.index]; }
  reset() { this.index = Math.max(1, this.ceiling); this.badSince = this.goodSince = -Infinity; }
  /** Set the ceiling from the graphics setting; returns the tier when that changed the current one. */
  setCeiling(c: number): RenderTier | null {
    this.ceiling = Math.max(0, Math.min(TIERS.length - 1, c));
    if (this.index < this.ceiling) { this.index = this.ceiling; return this.tier; }
    return null;
  }

  /** Feed one measurement window (about once a second). Returns the tier when it changed, else null. */
  update(s: WorkloadSample, nowMs: number): RenderTier | null {
    if (!Number.isFinite(s.posesPerSec) || s.posesPerSec <= 0) return null;
    const bad = s.posesPerSec < ADAPT.lowPoses || s.ageP95Ms > ADAPT.highAge;
    const good = s.posesPerSec >= ADAPT.upPoses && s.ageP95Ms < ADAPT.upAge;
    if (bad) { if (this.badSince === -Infinity) this.badSince = nowMs; } else this.badSince = -Infinity;
    if (good) { if (this.goodSince === -Infinity) this.goodSince = nowMs; } else this.goodSince = -Infinity;
    if (bad && nowMs - this.badSince >= ADAPT.downAfterMs && this.index < TIERS.length - 1) {
      this.index++; this.badSince = -Infinity; return this.tier;
    }
    if (good && nowMs - this.goodSince >= ADAPT.upAfterMs && this.index > this.ceiling) {
      this.index--; this.goodSince = -Infinity; return this.tier;
    }
    return null;
  }
}
