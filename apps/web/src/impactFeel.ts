/**
 * Physics V2 step 4: impact feel ("juice"). Short and proportional, as game-feel guides advise (hit-stop 60-120 ms;
 * shake 0.1-0.3 s scaled by the hit; layered with the existing contact sounds); never long enough to feel like lag.
 */
export interface Feel { stopMs: number; kickPx: number; buzzMs: number; shudder: boolean }

/** What a contact of this quality and exit speed (m/s) feels like. */
export function impactFeel(quality: string, exitSpeed: number): Feel {
  const v = Number.isFinite(exitSpeed) ? Math.max(0, Math.min(46, exitSpeed)) : 0, k = v / 46;
  if (quality === 'edge') return { stopMs: 0, kickPx: 1.5, buzzMs: 60, shudder: true };
  const clean = quality === 'perfect';
  return { stopMs: Math.round((clean ? 70 : 45) + 30 * k), kickPx: +(2 + 7 * k * k).toFixed(1), buzzMs: clean ? 35 : 25, shudder: false };
}

/** Small decaying wobble (m) for the drawn bat after an edge: `t` seconds since the contact. */
export function shudder(t: number): number {
  if (t < 0 || t > 0.18) return 0;
  return 0.012 * Math.sin(t * 2 * Math.PI * 28) * (1 - t / 0.18);
}
