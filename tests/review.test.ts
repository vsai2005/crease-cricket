import { describe, expect, it } from 'vitest';
import { CricketGame, type GameSnapshot } from '../packages/cricket';
import { checkSeconds, computerAsks, judgeLbw, stepAt, stepsOf, track, type Tracking } from '../packages/cricket/review';

const t = (over: Partial<Tracking> = {}): Tracking => ({ pitching: 'in line', impact: 'in line', wickets: 'hitting', at: null, ...over });
const judge = (tr: Tracking, onField: boolean, bat = false, stroke = true, side: 'off' | 'leg' = 'off') => judgeLbw(tr, bat, onField, stroke, side);

describe('the third umpire on an LBW (ICC protocol 3.4)', () => {
  it('three reds are out, whatever was said on the field', () => {
    expect(judge(t(), true)).toEqual({ out: true, verdict: 'stands' });
    expect(judge(t(), false)).toEqual({ out: true, verdict: 'overturned' });
  });
  it('a touch of the bat, or a ball that pitched outside leg stump, is never out', () => {
    for (const onField of [true, false]) {
      expect(judge(t(), onField, true).out).toBe(false);
      expect(judge(t({ pitching: 'outside leg' }), onField).out).toBe(false);
    }
    expect(judge(t({ pitching: 'outside off' }), false).out).toBe(true);
  });
  it("umpire's call keeps the decision, either way", () => {
    for (const part of [{ wickets: "umpire's call" }, { impact: "umpire's call" }] as Partial<Tracking>[]) for (const onField of [true, false])
      expect(judge(t(part), onField)).toEqual({ out: onField, verdict: "umpire's call" });
    // but it cannot save a ball that misses
    expect(judge(t({ impact: "umpire's call", wickets: 'missing' }), true)).toEqual({ out: false, verdict: 'overturned' });
  });
  it('outside off stump he is safe if he played a stroke, and not if he let it go', () => {
    expect(judge(t({ impact: 'outside off' }), true).out).toBe(false);
    expect(judge(t({ impact: 'outside off' }), false, false, false).out).toBe(true);
    expect(judge(t({ impact: 'outside leg' }), true, false, false, 'leg').out).toBe(false);
  });
  it('the centre of the ball decides: half inside is a call, a hair outside is not in line', () => {
    const at = (x: number, y = .4) => track({ pitch: null, impact: { x: 0, y: .3, z: 9 }, hand: 1 }, { x, y, z: 10.06 }).wickets;
    expect([at(.11), at(.13), at(.16), at(0, .70), at(0, .73), at(0, .8)]).toEqual(['hitting', "umpire's call", 'missing', 'hitting', "umpire's call", 'missing']);
    expect(track({ pitch: { x: -.2, y: 0, z: 4 }, impact: { x: .13, y: .3, z: 9 }, hand: 1 }, null)).toMatchObject({ pitching: 'outside leg', impact: "umpire's call", wickets: 'missing' });
    expect(track({ pitch: { x: -.2, y: 0, z: 4 }, impact: { x: .2, y: .3, z: 9 }, hand: -1 }, null)).toMatchObject({ pitching: 'outside off', impact: 'outside leg' });
  });
});

it('the checks come in order and fill their time; a bat on it ends an LBW there', () => {
  expect(stepsOf({ kind: 'lbw', bat: false }).map(s => s[0])).toEqual(['no-ball', 'edge', 'pitching', 'impact', 'wickets']);
  expect(stepsOf({ kind: 'lbw', bat: true }).map(s => s[0])).toEqual(['no-ball', 'edge']);
  const a = { kind: 'lbw', bat: false } as const;
  expect(stepAt(a, 0).step).toBe('no-ball'); expect(stepAt(a, checkSeconds(a) - .01)).toMatchObject({ step: 'wickets' }); expect(stepAt(a, 99)).toMatchObject({ step: 'wickets', k: 1 });
});
it('the computer asks when it was wronged, rarely when it was not, and never without a review', () => {
  const share = (win: boolean, call: boolean) => { let n = 0; for (let i = 0; i < 100; i++) if (computerAsks(win, call, 1, false, i / 100)) n++; return n; };
  expect(share(true, false)).toBeGreaterThan(65); expect(share(false, false)).toBeLessThan(15); expect(computerAsks(true, false, 0, true, 0)).toBe(false);
});

/** Overs bowled by the player to a computer batter: every offer of a review is taken or left in turn. */
function play(seed: number, reviews: number, overs = 5) {
  const g = new CricketGame({ seed, difficulty: 'club', aiBatter: 'club', overs, target: 999, reviews, attack: ['swing', 'offspin'] } as never);
  const seen: { by: string; kind: string; verdict: string; out: boolean; onField: boolean | null; wicket: boolean; margin: number; spent: number }[] = [];
  let guard = 0, last: GameSnapshot['review'] = null, before = { batting: reviews, fielding: reviews }, offers = 0, balls = 0;
  g.start();
  while (g.getSnapshot().phase !== 'complete' && guard++ < 200_000) {
    g.update(1 / 30);
    const s = g.getSnapshot();
    if (s.review?.stage === 'offer' && s.review.clock > .5) g.askReview(offers++ % 2 === 0);
    if (s.review && s.phase !== 'result' && s.phase !== 'complete') last = s.review;
    if (s.history.length > balls) {
      balls = s.history.length;
      const h = s.history.at(-1)!, r = last as GameSnapshot['review'];
      if (r?.stage === 'done') seen.push({ by: r.by, kind: r.appeal.kind, verdict: r.verdict, out: r.out, onField: r.appeal.onField, wicket: h.wicket, margin: r.appeal.margin, spent: before.batting + before.fielding - s.reviewsLeft!.batting - s.reviewsLeft!.fielding });
      last = null; before = { ...s.reviewsLeft! };
    }
    if (s.phase === 'ready') g.start();
  }
  return { g, seen, end: g.getSnapshot(), guard };
}

describe('reviews in a match', () => {
  const games = Array.from({ length: 14 }, (_, i) => play(100 + i * 7, 2));
  const all = games.flatMap(g => g.seen);
  it('every match comes to its end, and the wickets on the board are the ones that stood', () => {
    for (const { end } of games) { expect(end.phase).toBe('complete'); expect(end.wickets).toBe(end.history.filter(h => h.wicket).length); }
    expect(all.length).toBeGreaterThan(6);
    for (const r of all) expect(r.wicket).toBe(r.out);
  });
  it('close run-outs go upstairs and are decided by the crease', () => {
    const runs = all.filter(r => r.by === 'umpire'); expect(runs.length).toBeGreaterThan(1);
    for (const r of runs) { expect(r.out).toBe(r.margin < 0); expect(Math.abs(r.margin)).toBeLessThan(.85); expect(r.spent).toBe(0); }
  });
  it('only a review that changed nothing is lost, and nobody has more than two of those', () => {
    for (const r of all.filter(r => r.by !== 'umpire')) expect(r.spent).toBe(r.verdict === 'stands' ? 1 : 0);
    for (const { end } of games) for (const side of ['batting', 'fielding'] as const) expect(end.reviewsLeft![side]).toBeGreaterThanOrEqual(0);
  });
  it('the player is asked only when the decision went against them, and a declined review leaves it', () => {
    const g = new CricketGame({ seed: 3, reviews: 2 }); expect(g.askReview(true)).toBe(false); expect(g.skipReview()).toBe(false);
  });
  it('without them the umpire is right and nobody asks', () => {
    const { seen, end } = play(100, 0); expect(seen).toEqual([]); expect(end.review).toBeNull(); expect(end.reviewsLeft).toBeUndefined();
  });
  it('a match that is taken up again has the reviews it had', () => {
    const { g } = games[0], match = (g as unknown as { innings: { complete: boolean } }).innings.complete; expect(match).toBe(true);
    const one = new CricketGame({ seed: 9, difficulty: 'club', aiBatter: 'club', overs: 3, target: 999, reviews: 2 });
    one.start(); let n = 0; while (one.getSnapshot().history.length < 1 && n++ < 5000) one.update(1 / 30);
    const saved = one.save()!; expect(saved.reviews).toEqual([2, 2]);
    const two = new CricketGame({ seed: 9, difficulty: 'club', aiBatter: 'club', overs: 3, target: 999, reviews: 2 });
    expect(two.restore({ ...saved, reviews: [1, 0] })).toBe(true); expect(two.getSnapshot().reviewsLeft).toEqual({ batting: 1, fielding: 0 });
    expect(two.restore({ ...saved, reviews: [1, 'x'] })).toBe(false);
  });
});
if (process.env.LAB) it('how often', async () => {
  const n = { balls: 0, lbwOut: 0, wickets: 0 } as Record<string, number>;
  for (let i = 0; i < 16; i++) { const { seen, end } = play(+process.env.FROM! + i, 2, 6); n.balls += end.balls; n.wickets += end.wickets; for (const h of end.history) if (h.outcome === 'lbw') n.lbwOut++; for (const r of seen) { const k = `${r.kind} by ${r.by}: ${r.verdict}${r.by === 'umpire' ? r.out ? ' out' : ' in' : ''}`; n[k] = (n[k] ?? 0) + 1; } }
  (await import('node:fs')).writeFileSync(process.env.LAB!, JSON.stringify(n, null, 1));
}, 300000);
