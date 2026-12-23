import { describe, expect, it } from 'vitest';
import { CricketGame, type FielderView, type GameSnapshot } from '../packages/cricket';
import { WICKET_Z } from '../packages/cricket/config';
import { keepsBall } from '../apps/web/src/render/fieldAim';

describe('a throw comes in', () => {
  it('goes to the man over the stumps: nobody on the way cuts it off', () => {
    let thrown = 0, atStumps = 0, waiting = 0;
    for (let seed = 1; seed <= 26; seed++) {
      const g = new CricketGame({ seed, difficulty: 'practice' });
      g.start(); g.update(g.getSnapshot().contactTime ?? 1.6); g.swing(seed % 2 ? 'pull' : 'sweep', .82);
      for (let i = 0, since = -1, end = 0; i < 420; i++) {
        g.update(1 / 30);
        const s = g.getSnapshot(), e = s.events?.find(e => e.type === 'throw');
        if (e && e.detail === 'to receiver' && since < 0) { since = i; thrown++; end = e.end === 'striker' ? WICKET_Z : -WICKET_Z; }
        const away = (f: FielderView) => Math.hypot(f.x, f.z - end);
        if (since >= 0 && i === since + 20 && s.fielders!.some(f => f.id !== e!.fielder && away(f) < 3)) waiting++;
        const holder = since >= 0 && i > since ? s.fielders!.find(f => f.hasBall) : undefined;
        // Taken over the stumps before the look above: somebody was there in time.
        if (holder) { if (away(holder) < 2.5) { atStumps++; if (i < since + 20) waiting++; } break; }
        if (s.phase === 'result' || s.phase === 'ready') break;
      }
    }
    expect(thrown).toBeGreaterThan(12);
    expect(waiting / thrown).toBeGreaterThan(.9);
    // One taken away from the stumps is a fumble or a bad throw.
    expect(atStumps / thrown).toBeGreaterThan(.7);
  });

  it('the keeper keeps the ball when nobody is running, and throws when somebody is', () => {
    const keeper = { role: 'keeper', hasBall: true, x: 0, z: WICKET_Z + .5 } as FielderView, deep = { role: 'fielder', hasBall: true, x: 40, z: 5 } as FielderView;
    const s = (state: string) => ({ runners: [{ target: 'bowler', state }, { target: 'striker', state }] }) as unknown as GameSnapshot;
    expect(keepsBall(keeper, s('set'))).toBe(true);
    expect(keepsBall(keeper, s('running'))).toBe(false);
    expect(keepsBall(deep, s('set'))).toBe(false);
    expect(keepsBall({ ...deep, x: 1, z: -WICKET_Z - 1 }, s('set'))).toBe(true);
  });
});
