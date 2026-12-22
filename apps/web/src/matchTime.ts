/** Day or floodlit night, chosen before the match. `?tod=` in the address wins (tools and tests). */
export type MatchTime = 'day' | 'night';
export const MATCH_TIME_KEY = 'crease.time.v1';
export function matchTime(search: string, storage?: Pick<Storage, 'getItem'>): MatchTime {
  const asked = new URLSearchParams(search).get('tod');
  if (asked === 'night' || asked === 'day') return asked;
  try { return storage?.getItem(MATCH_TIME_KEY) === 'night' ? 'night' : 'day'; } catch { return 'day'; }
}
