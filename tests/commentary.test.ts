import { describe, expect, it } from 'vitest';
import { Commentator } from '../apps/web/src/commentary';
import type { GameEvent, GameSnapshot } from '../packages/cricket';

function rig() {
  const said: string[] = []; let end: (() => void) | null = null; let cancels = 0;
  const c = new Commentator((t, onEnd) => { said.push(t); end = onEnd; }, () => { cancels++; });
  return { c, said, finish: () => { const e = end; end = null; e?.(); }, cancels: () => cancels };
}
const snap = (time: number, extra: Partial<GameSnapshot> = {}) => ({ time, events: [], fielders: [], runners: [], ...extra }) as unknown as GameSnapshot;
const ev = (type: GameEvent['type'], t: number, detail?: string, value?: number): GameEvent => ({ type, t, detail, value });

describe('commentary', () => {
  it('speaks confirmed events, never overlaps an equal line, and lets a wicket interrupt', () => {
    const r = rig();
    r.c.onEvent(ev('verdict', 5, 'perfect'), snap(5));
    r.c.onEvent(ev('verdict', 5.1, 'edge'), snap(5.1)); // same priority while speaking: dropped
    expect(r.said).toEqual(['Beautifully timed!']);
    r.c.onEvent(ev('dismissal', 6, 'bowled'), snap(6)); // higher priority: interrupts
    expect(r.said.at(-1)).toBe('Clean bowled!');
    expect(r.cancels()).toBe(1);
  });
  it('rotates phrases (no immediate repeat), skips stale events and tracking loss, and can be turned off', () => {
    const r = rig();
    for (let i = 0; i < 3; i++) { r.c.onEvent(ev('verdict', i, 'miss'), snap(i)); r.finish(); }
    expect(new Set(r.said).size).toBe(3);
    r.c.onEvent(ev('verdict', 1, 'edge'), snap(4)); // 3 s old
    r.c.onEvent(ev('verdict', 5, 'tracking-lost'), snap(5));
    r.c.enabled = false;
    r.c.onEvent(ev('boundary', 6, undefined, 4), snap(6));
    expect(r.said).toHaveLength(3);
  });
  it('does not narrate every leave', () => {
    const r = rig();
    for (let i = 0; i < 3; i++) { r.c.onEvent(ev('verdict', i, 'left'), snap(i)); r.finish(); }
    r.c.onEvent(ev('verdict', 4, 'perfect'), snap(4)); r.finish();
    r.c.onEvent(ev('verdict', 5, 'left'), snap(5));
    expect(r.said).toEqual(['Left alone.', 'Beautifully timed!', 'Watchful leave.']);
  });
  it('says "straight to the fielder" only for a struck ball fielded quickly with no run', () => {
    const r = rig();
    const fielders = [{ id: 4, role: 'fielder' }] as unknown as GameSnapshot['fielders'];
    const bat = ev('bat', 10);
    r.c.onEvent({ ...ev('collect', 11.2), fielder: 4 }, snap(11.2, { events: [bat], fielders }));
    expect(r.said).toEqual(['Straight to the fielder.']);
    r.finish();
    r.c.onEvent({ ...ev('collect', 11.2), fielder: 4 }, snap(11.2, { events: [], fielders })); // unstruck: keeper/fielder take
    expect(r.said).toHaveLength(1);
  });
});
