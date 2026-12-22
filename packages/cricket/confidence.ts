import type { ContactQuality } from './shots';

export const START_CONFIDENCE = 0.25;
export const LOFT_CONFIDENCE = 0.5;

export class BatterConfidence {
  private readonly levels = new Map<number, number>();

  get(batter: number, pending?: ContactQuality | null): number {
    const level = this.levels.get(batter) ?? START_CONFIDENCE;
    const gain = pending === 'perfect' ? 0.18 : pending === 'good' ? 0.12 : 0;
    return Math.min(1, level + gain);
  }

  record(batter: number, quality: ContactQuality): void {
    if (quality === 'perfect' || quality === 'good') this.levels.set(batter, this.get(batter, quality));
  }

  /** Batters whose level has changed, for a saved match (reset takes them back). */
  entries(): [batter: number, level: number][] {
    return [...this.levels];
  }

  reset(levels: readonly [batter: number, level: number][] = []): void {
    this.levels.clear();
    for (const [batter, level] of levels) this.levels.set(batter, level);
  }
}

/** Shorter, higher carries before the batter settles give the field time to get under the ball. */
export function loftConfidence(confidence: number) {
  const deficit = 1 - Math.max(0, Math.min(1, confidence / LOFT_CONFIDENCE));
  return { speedScale: 1 - 0.28 * deficit, extraElevation: 8 * deficit };
}
