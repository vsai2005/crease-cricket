/**
 * Playability V4: what to tell a camera player after a delivery they did not hit, so they know what to change.
 * `reject` is the engine's last refused swing this delivery (CricketGame.swingReject); `outOfReach` is a timed swing
 * whose bat could not reach the ball (Easy).
 */
export interface MissInput { kind: string; reject: { reason: string; timing: number | null } | null; outOfReach: boolean }

const secs = (t: number | null) => (t === null ? '' : ` by ${Math.abs(t).toFixed(1)} s`);

export function cameraHint(m: MissInput): string | null {
  if (m.kind === 'tracking-lost') return 'Keep both hands in view of the camera';
  if (m.kind !== 'left' && m.kind !== 'miss' && m.kind !== 'early' && m.kind !== 'late') return null;
  if (m.reject?.reason === 'early') return `Too early${secs(m.reject.timing)}: start your swing as the ball pitches`;
  if (m.reject?.reason === 'late') return `Too late${secs(m.reject.timing)}: start your swing a little sooner`;
  if (m.outOfReach) return 'Out of reach: stand in line with the ball';
  if (m.kind === 'left') return 'No swing seen: swing through, a bit bigger or faster';
  return null;
}
