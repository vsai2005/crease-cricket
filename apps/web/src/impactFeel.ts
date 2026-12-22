/** Camera contact feedback scales with the ball's exit speed. */
export interface Feel { stopMs: number; kickPx: number; buzzMs: number; shudder: boolean }

/** What a contact of this quality and exit speed (m/s) feels like. */
export function impactFeel(quality: string, exitSpeed: number): Feel {
  const v = Number.isFinite(exitSpeed) ? Math.max(0, Math.min(46, exitSpeed)) : 0, k = v / 46;
  if (quality === 'edge') return { stopMs: 0, kickPx: 1.5, buzzMs: 60, shudder: true };
  // A block needs a light touch. Ease into the existing response by
  // 15 m/s so a defensive shot does not freeze like a full drive.
  const u = Math.min(1,v/15), strength = u*u*(3-2*u);
  const clean = quality === 'perfect';
  return {
    stopMs: Math.round(strength*((clean ? 70 : 45) + 30*k)),
    kickPx: +(strength*(2+7*k*k)).toFixed(1),
    buzzMs: Math.round(8 + strength*((clean ? 15 : 9) + 12*k)),
    shudder: false,
  };
}

/** Small decaying wobble (m) for the drawn bat after an edge: `t` seconds since the contact. */
export function shudder(t: number): number {
  if (t < 0 || t > 0.18) return 0;
  return 0.012 * Math.sin(t * 2 * Math.PI * 28) * (1 - t / 0.18);
}
