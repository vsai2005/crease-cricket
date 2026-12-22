import { describe, expect, it } from 'vitest';
import { BackButton } from '../apps/web/src/backButton';
import { clearMatch, matchOptions, matchScore, readMatch, writeMatch, type MatchSetup, type SavedMatch } from '../apps/web/src/savedMatch';
import { bowlingAttack, CricketGame } from '../packages/cricket';

const setup: MatchSetup = { input: 'manual', role: 'bowl', difficulty: 'club', hand: 'left', control: 'easy', movement: 'full', overs: 5, target: 40, seed: 77, attack: bowlingAttack(5, 77) };
function store(full = false) {
  const items = new Map<string, string>();
  return { items, getItem: (k: string) => items.get(k) ?? null, setItem: (k: string, v: string) => { if (full) throw new Error('quota'); items.set(k, v); }, removeItem: (k: string) => { items.delete(k); } };
}
function played(balls: number, m = setup): CricketGame {
  const g = new CricketGame(matchOptions(m));
  for (let n = 0; n < balls; n++) { g.start(); while (!['ready', 'complete'].includes(g.getSnapshot().phase)) g.update(1 / 30); }
  return g;
}

describe('the unfinished match on this device', () => {
  const game = played(8), match: SavedMatch = { setup, ladder: { step: 1, hits: 2, misses: 0 }, state: game.save()! };

  it('comes back as it was kept, and continues', () => {
    const s = store();
    expect(readMatch(s)).toBeNull();
    writeMatch(s, match);
    const back = readMatch(s)!;
    expect(back).toEqual(JSON.parse(JSON.stringify(match)));
    const next = new CricketGame(matchOptions(back.setup));
    expect(next.restore(back.state)).toBe(true);
    const a = next.getSnapshot(), b = game.getSnapshot();
    expect([a.score, a.wickets, a.balls, a.target, a.overs, a.history]).toEqual([b.score, b.wickets, b.balls, 40, 5, b.history]);
    expect(matchScore(back)).toBe(`${b.score}/${b.wickets} after ${Math.floor(b.balls / 6)}.${b.balls % 6} of 5 overs`);
    clearMatch(s);
    expect(readMatch(s)).toBeNull();
  });

  it('stays small: a ten-over match fits the browser\'s store many times over', () => {
    const long = { ...setup, overs: 10 as const, attack: bowlingAttack(10, 5), target: 500 }, g = played(59, long);
    expect(JSON.stringify({ setup: long, ladder: match.ladder, state: g.save() }).length).toBeLessThan(60_000);
  });

  it('is ignored when damaged or from an unknown set-up, and never throws', () => {
    const s = store(), put = (v: unknown) => { s.items.set('crease.match.v1', typeof v === 'string' ? v : JSON.stringify(v)); return readMatch(s); };
    for (const v of ['', '{', 'null', '[]', '7', '"x"', {}, { setup }, { setup, state: {} }, { ...match, setup: undefined }]) expect(put(v)).toBeNull();
    for (const change of [{ overs: 7 }, { difficulty: 'hard' }, { input: 'phone' }, { target: -1 }, { seed: 0.5 }, { attack: ['swing'] }, { attack: [1, 2, 3, 4, 5] }, { attack: 'swing' }])
      expect(put({ ...match, setup: { ...setup, ...change } }), JSON.stringify(change)).toBeNull();
    expect(put({ ...match, ladder: { step: 9, hits: 0, misses: 0 } })!.ladder.step).toBe(0);
    expect(put({ ...match, ladder: null })!.ladder).toEqual({ step: 0, hits: 0, misses: 0 });
    expect(put(match)).not.toBeNull();
  });

  it('is skipped where the browser keeps nothing', () => {
    expect(readMatch(undefined)).toBeNull();
    expect(() => { writeMatch(undefined, match); writeMatch(store(true), match); clearMatch(undefined); }).not.toThrow();
    const locked = { getItem() { throw new Error('no'); }, setItem() { throw new Error('no'); }, removeItem() { throw new Error('no'); } };
    expect(readMatch(locked)).toBeNull();
    expect(() => { writeMatch(locked, match); clearMatch(locked); }).not.toThrow();
  });

  it('gives each kind of match its own rules', () => {
    const camera = { ...setup, input: 'camera', role: 'bat' } as const;
    expect(matchOptions(setup)).toMatchObject({ batControl: 'classic', aiBatter: 'good', swingAssist: false, assist: 0, timingScale: 1, readablePace: false });
    expect(matchOptions({ ...camera, control: 'beginner' })).toMatchObject({ batControl: 'live', autoHit: true, startPace: 'crawl', swingAssist: true, assist: 0.12, timingScale: 1.5, aiBatter: undefined });
    expect(matchOptions(camera)).toMatchObject({ batControl: 'live', autoHit: false, startPace: undefined, swingAssist: true, readablePace: true });
    expect(matchOptions({ ...camera, control: 'natural' })).toMatchObject({ batControl: 'live', swingAssist: false, assist: 0, readablePace: false, timingScale: 1.5 });
  });
});

/** A browser history in miniature. go() answers later, as in a browser. */
function browser(start: unknown[] = [null]) {
  const entries = [...start], pending: (() => void)[] = [];
  let at = entries.length - 1, popped = () => {};
  const history = {
    get state() { return entries[at]; },
    pushState(state: unknown) { entries.splice(at + 1, Infinity, state); at++; },
    go(n = 0) { pending.push(() => { if (at + n < 0 || at + n >= entries.length) return; at += n; popped(); }); },
  };
  return {
    history, get length() { return entries.length; }, get at() { return at; },
    listen(f: () => void) { popped = f; },
    settle() { while (pending.length) pending.shift()!(); },
    press(n: number) { history.go(n); this.settle(); },
  };
}

describe('the Back button', () => {
  function app(start?: unknown[]) {
    const b = browser(start), seen: string[] = [];
    let where: 'lobby' | 'setup' | 'play' | 'paused' = 'lobby';
    const depth = () => ({ lobby: 0, setup: 1, play: 2, paused: 1 })[where];
    const go = (to: typeof where) => { where = to; seen.push(to); button.setDepth(depth()); };
    const button = new BackButton(b.history, () => go(where === 'play' ? 'paused' : 'lobby'));
    b.listen(() => button.popped());
    button.setDepth(0);
    b.settle();
    return { b, go: (to: typeof where) => { go(to); b.settle(); }, seen, get where() { return where; } };
  }

  it('pauses a running match, then returns to the lobby, then leaves the game', () => {
    const a = app();
    a.go('setup'); a.go('play');
    a.b.press(-1); expect(a.where).toBe('paused');
    a.b.press(-1); expect(a.where).toBe('lobby');
    expect(a.b.at).toBe(0);
  });

  it('pauses again after the match goes on', () => {
    const a = app();
    a.go('setup'); a.go('play');
    for (let n = 0; n < 5; n++) { a.b.press(-1); expect(a.where).toBe('paused'); a.go('play'); }
    expect(a.b.length).toBe(3);
  });

  it('follows the player\'s own way out, so the lobby is always the first entry', () => {
    const a = app();
    for (let n = 0; n < 4; n++) { a.go('setup'); a.go('play'); a.go('paused'); a.go('lobby'); expect(a.b.at).toBe(0); }
    expect(a.b.length).toBeLessThanOrEqual(3);
  });

  it('starts from the lobby again after a reload in the middle of a match', () => {
    const a = app(['elsewhere', null, { creaseDepth: 1 }, { creaseDepth: 2 }]);
    expect(a.b.at).toBe(1);
    a.go('setup'); a.go('play'); a.b.press(-1);
    expect(a.where).toBe('paused');
  });

  it('has nothing ahead: Forward stays where the player is', () => {
    const a = app();
    a.go('setup'); a.go('play'); a.b.press(-1); a.b.press(1);
    expect(a.where).toBe('paused');
    expect(a.b.at).toBe(1);
  });

  it('keeps up when the player is quicker than the browser', () => {
    const b = browser(), button = new BackButton(b.history, () => { throw new Error('nobody pressed Back'); });
    b.listen(() => button.popped());
    for (const d of [0, 1, 2, 1, 0, 1, 2]) button.setDepth(d);
    b.settle();
    expect(b.at).toBe(2);
    for (const d of [1, 0]) button.setDepth(d);
    b.settle();
    expect(b.at).toBe(0);
  });
});
