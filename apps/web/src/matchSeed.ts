/**
 * The number that decides every ball, catch and throw of a match. Each match gets a new one, so nobody can learn the
 * balls by heart. `?seed=2026` in the address fixes it: tests and measuring tools replay the same match.
 */
export function matchSeed(search = typeof location === 'undefined' ? '' : location.search): number {
  const fixed = new URLSearchParams(search).get('seed');
  if (fixed?.trim() && Number.isFinite(Number(fixed))) return Number(fixed) | 0;
  return crypto.getRandomValues(new Int32Array(1))[0];
}
