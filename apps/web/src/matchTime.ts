/** Day, the evening with the lights just on, or floodlit night, chosen before the match. `?tod=` in the address wins (tools and tests). */
export const MATCH_TIMES = ['day', 'dusk', 'night'] as const;
export type MatchTime = typeof MATCH_TIMES[number];
const known = (v: string | null | undefined): v is MatchTime => (MATCH_TIMES as readonly (string | null | undefined)[]).includes(v);
/** What the menus call them, and the front page. */
export const TIME_NAMES: Record<MatchTime, { choice: string; ground: string }> = {
  day: { choice: 'Day · afternoon sun', ground: 'Afternoon sun' }, dusk: { choice: 'Evening · sunset, lights on', ground: 'Sunset, lights on' }, night: { choice: 'Night · under floodlights', ground: 'Under floodlights' },
};
export const MATCH_TIME_KEY = 'crease.time.v1';
export function matchTime(search: string, storage?: Pick<Storage, 'getItem'>): MatchTime {
  const asked = new URLSearchParams(search).get('tod');
  if (known(asked)) return asked;
  try { const kept = storage?.getItem(MATCH_TIME_KEY); return known(kept) ? kept : 'day'; } catch { return 'day'; }
}
