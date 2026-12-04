/**
 * Batting verdict: what the player is told about the bat and the ball for one delivery. Decided only from verified
 * engine evidence (a registered bat-ball contact, or the ball having passed with the bat path known or unknown), never
 * from a recognised shot label.
 */
import type { ContactRegion, LiveQuality } from './livebat';
import type { ContactQuality } from './shots';

export type BatVerdict = 'perfect' | 'clean' | 'early' | 'late' | 'edge' | 'defended' | 'miss' | 'tracking-lost' | 'left';

export interface VerdictInfo { kind: BatVerdict; /** Contact (or swing) time minus the ideal contact time, s. */ timing: number | null;
  /** Camera miss: closest the MEASURED bat came to the ball (m), the explanation for a miss that looked close. */ missBy?: number }

/** Timing fraction of the window beyond which a contact is called early / late (shots.ts GOOD_TIMING_FRACTION). */
export const LATE_EARLY_FRACTION = 0.64;
/** A contact with the bat moving slower than this (m/s) and a soft exit is a defensive block. */
export const DEFEND_BAT_SPEED = 6;
export const DEFEND_EXIT_SPEED = 16;

export interface ContactEvidence {
  quality: ContactQuality | LiveQuality;
  /** Contact time minus the delivery's ideal contact time (s). */
  timing: number;
  early: number; late: number;
  /** Live bat only. */
  region?: ContactRegion;
  batSpeed?: number;
  exitSpeed?: number;
  /** Classic (keyboard) stroke label: only used for the defensive block, which has no bat speed there. */
  classicShot?: string;
}

export function contactVerdict(e: ContactEvidence): VerdictInfo {
  const timing = e.timing;
  const fraction = timing <= 0 ? -timing / e.early : timing / e.late;
  const edgeRegion = e.region === 'inside-edge' || e.region === 'outside-edge' || e.region === 'handle' || e.region === 'back';
  let kind: BatVerdict;
  if (edgeRegion || e.quality === 'edge') kind = 'edge';
  else if (e.batSpeed !== undefined ? e.batSpeed < DEFEND_BAT_SPEED && (e.exitSpeed ?? 0) < DEFEND_EXIT_SPEED : e.classicShot === 'defend') kind = 'defended';
  else if (fraction > LATE_EARLY_FRACTION) kind = timing < 0 ? 'early' : 'late';
  else if (e.quality === 'perfect' && (e.region === undefined || e.region === 'sweet-spot')) kind = 'perfect';
  else kind = 'clean';
  return { kind, timing };
}

export interface MissEvidence {
  /** Live: bat samples bracketed the ball's arrival with trusted poses (the bat path there is known). */
  trackingCovered: boolean;
  /** A stroke was attempted (classic swing, or a live bat moving at the ball). */
  attempted: boolean;
  /** Swing time minus ideal contact time, when known (classic), or the measured bat's closest approach time minus the
   * ball's arrival (camera). */
  timing?: number | null;
  /** Camera: closest approach of the measured bat to the ball (m). */
  missBy?: number;
}

export function missVerdict(e: MissEvidence): VerdictInfo {
  if (!e.trackingCovered) return { kind: 'tracking-lost', timing: null };
  return { kind: e.attempted ? 'miss' : 'left', timing: e.timing ?? null, ...(e.missBy !== undefined && e.attempted ? { missBy: e.missBy } : {}) };
}

/** Short HUD text for a verdict. */
export function verdictLabel(v: VerdictInfo): string {
  switch (v.kind) {
    case 'perfect': return 'Perfect timing';
    case 'clean': return 'Clean hit';
    case 'early': return 'Early shot';
    case 'late': return 'Late shot';
    case 'edge': return 'Edge';
    case 'defended': return 'Defensive block';
    case 'miss': return v.timing === null ? 'Swing and miss' : `Swing and miss · ${v.timing < 0 ? 'early' : 'late'}${v.missBy !== undefined ? ` by ${Math.max(1, Math.round(v.missBy * 100))} cm` : ''}`;
    case 'tracking-lost': return 'Tracking lost';
    case 'left': return 'Left alone';
  }
}
