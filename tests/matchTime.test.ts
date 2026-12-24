import { describe, expect, it } from 'vitest';
import { MATCH_TIME_KEY, matchTime } from '../apps/web/src/matchTime';
import { planSwitch, takeResume } from '../apps/web/src/recovery';

const store = (entries: Record<string, string> = {}) => { const m = new Map(Object.entries(entries)); return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) }; };

describe('day and night matches', () => {
  it('is a day match unless night was chosen; the address wins', () => {
    expect(matchTime('', store())).toBe('day');
    expect(matchTime('', store({ [MATCH_TIME_KEY]: 'night' }))).toBe('night');
    expect(matchTime('?tod=day', store({ [MATCH_TIME_KEY]: 'night' }))).toBe('day');
    expect(matchTime('?tod=night')).toBe('night');
    expect(matchTime('', store({ [MATCH_TIME_KEY]: 'dusk' }))).toBe('dusk'); expect(matchTime('?tod=dusk')).toBe('dusk');
    expect(matchTime('?tod=noon', store({ [MATCH_TIME_KEY]: 'sometime' }))).toBe('day');
    expect(matchTime('', { getItem: () => { throw new Error('blocked'); } })).toBe('day');
  });
  it('goes back into the match after the change, once, and only if there was one', () => {
    const s = store(); planSwitch(s, true);
    expect(takeResume(s)).toBe(true); expect(takeResume(s)).toBe(false);
    planSwitch(s, false); expect(takeResume(s)).toBe(false);
  });
});
