import { describe, expect, it } from 'vitest';
import {
  applyDelivery,
  canDismiss,
  createInnings,
  oversText,
  type DeliveryEvent,
  type Dismissal,
  type End,
  type InningsState,
} from '../packages/cricket/rules';

function event(state: InningsState, overrides: Partial<DeliveryEvent> = {}): DeliveryEvent {
  return { seq: state.nextSeq, batTouched: false, runsCompleted: 0, boundary: 0, ...overrides };
}

function deliver(state: InningsState, overrides: Partial<DeliveryEvent> = {}) {
  const result = applyDelivery(state, event(state, overrides));
  if (result.summary === null) throw new Error('Expected the delivery to be accepted');
  return { state: result.state, summary: result.summary };
}

describe('delivery and over counts', () => {
  it('initializes an innings with configurable limits and two openers', () => {
    const state = createInnings();
    expect(state.config).toEqual({
      overs: 1, ballsPerOver: 6, wickets: 10, target: null, wideRuns: 1, noBallRuns: 1, freeHit: true,
    });
    expect(state).toMatchObject({ striker: 0, nonStriker: 1, nextBatter: 2, complete: false, result: null });
    expect(state.batters).toEqual([
      { id: 0, runs: 0, balls: 0, out: null },
      { id: 1, runs: 0, balls: 0, out: null },
    ]);
    expect(oversText(state)).toBe('0.0');
  });

  it('counts only legal balls toward the over and counts no-balls as balls faced', () => {
    let state = createInnings({ overs: 2 });
    for (let ball = 0; ball < 5; ball += 1) {
      const delivery = deliver(state);
      expect(delivery.summary).toMatchObject({ legal: true, overComplete: false });
      state = delivery.state;
    }
    expect(oversText(state)).toBe('0.5');
    state = deliver(state, { wide: true }).state;
    const noBall = deliver(state, { noBall: true });
    expect(noBall.summary).toMatchObject({ legal: false, overComplete: false });
    expect(noBall.state.batters[0].balls).toBe(6);
    expect(noBall.state.bowler.balls).toBe(5);
    expect(oversText(noBall.state)).toBe('0.5');

    const sixth = deliver(noBall.state);
    expect(sixth.summary).toMatchObject({ legal: true, overComplete: true, inningsComplete: false });
    expect(sixth.state).toMatchObject({ legalBalls: 6, striker: 1, nonStriker: 0 });
    expect(sixth.state.batters[0].balls).toBe(7);
    expect(sixth.state.bowler.balls).toBe(6);
    expect(oversText(sixth.state)).toBe('1.0');

    const wide = deliver(sixth.state, { wide: true });
    expect(wide.summary.overComplete).toBe(false);
    expect(oversText(wide.state)).toBe('1.0');
    expect(oversText(deliver(wide.state).state)).toBe('1.1');
  });

  it('applies running and a dismissal before switching ends at the end of the over', () => {
    const start = createInnings({ overs: 2, ballsPerOver: 1 });
    const { state, summary } = deliver(start, {
      batTouched: true, runsCompleted: 1, dismissal: { kind: 'run-out', batter: 'striker' },
    });
    expect(summary).toMatchObject({ overComplete: true, dismissal: { kind: 'run-out', batterId: 1 } });
    expect(state).toMatchObject({ striker: 0, nonStriker: 2 });
  });
});

describe('wides, no-balls, and free hits', () => {
  it('records a wide penalty and running entirely as wides and rotates strike', () => {
    const { state, summary } = deliver(createInnings({ wideRuns: 2 }), {
      wide: true, batTouched: true, runsCompleted: 1,
    });
    expect(summary).toMatchObject({ legal: false, extraType: 'wide', extras: 3, runsToBatter: 0, totalRuns: 3 });
    expect(state).toMatchObject({ striker: 1, nonStriker: 0, extras: { wides: 3 }, bowler: { balls: 0, runs: 3 } });
    expect(state.batters[0]).toMatchObject({ balls: 0, runs: 0 });
  });

  it.each([4, 6] as const)('scores a wide boundary of %i as four wides plus the penalty', boundary => {
    const { state, summary } = deliver(createInnings(), { wide: true, batTouched: true, boundary, runsCompleted: 1 });
    expect(summary).toMatchObject({ extraType: 'wide', boundary: 4, extras: 5, runsToBatter: 0, totalRuns: 5 });
    expect(state).toMatchObject({ striker: 0, extras: { wides: 5 } });
  });

  it('allows a stumping off a wide and keeps only the wide penalty from the attempted running', () => {
    const { state, summary } = deliver(createInnings(), {
      wide: true, runsCompleted: 1, dismissal: { kind: 'stumped', batter: 'striker' },
    });
    expect(summary).toMatchObject({ dismissal: { kind: 'stumped', batterId: 0 }, extras: 1, totalRuns: 1 });
    expect(state).toMatchObject({ legalBalls: 0, striker: 2, nonStriker: 1, bowler: { wickets: 1, runs: 1 } });
    expect(state.batters[0]).toMatchObject({ balls: 0, out: 'stumped' });
  });

  it.each([{ wide: true }, { noBall: true }])('rejects bowled on %j and still scores running', flags => {
    const { state, summary } = deliver(createInnings(), {
      ...flags, runsCompleted: 2, dismissal: { kind: 'bowled', batter: 'striker' },
    });
    expect(summary).toMatchObject({ rejectedDismissal: 'bowled', dismissal: null, totalRuns: 3 });
    expect(state).toMatchObject({ wickets: 0, bowler: { wickets: 0 } });
  });

  it('gives a no-ball precedence over a wide, with bat runs and the configured penalty', () => {
    const { state, summary } = deliver(createInnings({ noBallRuns: 2 }), {
      wide: true, noBall: true, batTouched: true, runsCompleted: 3,
    });
    expect(summary).toMatchObject({ legal: false, extraType: 'no-ball', runsToBatter: 3, extras: 2, totalRuns: 5 });
    expect(state).toMatchObject({
      striker: 1, nonStriker: 0, extras: { wides: 0, noBalls: 2 }, bowler: { balls: 0, runs: 5 }, freeHitNext: true,
    });
    expect(state.batters[0]).toEqual({ id: 0, balls: 1, runs: 3, out: null });
  });

  it('credits a no-ball six to the batter with one separate extra', () => {
    const { state, summary } = deliver(createInnings(), { noBall: true, batTouched: true, boundary: 6, runsCompleted: 1 });
    expect(summary).toMatchObject({ boundary: 6, extraType: 'no-ball', runsToBatter: 6, extras: 1, totalRuns: 7 });
    expect(state).toMatchObject({ striker: 0, bowler: { balls: 0, runs: 7 } });
    expect(state.batters[0]).toMatchObject({ balls: 1, runs: 6 });
  });

  it('scores an unhit no-ball boundary as four no-ball runs plus the penalty', () => {
    const { state, summary } = deliver(createInnings(), { noBall: true, bodyTouched: true, boundary: 6 });
    expect(summary).toMatchObject({ boundary: 4, extraType: 'no-ball', extras: 5, runsToBatter: 0 });
    expect(state).toMatchObject({ extras: { noBalls: 5, legByes: 0 }, bowler: { runs: 5 } });
  });

  it('allows a run-out on a no-ball and counts the completed run', () => {
    const { state, summary } = deliver(createInnings(), {
      noBall: true, runsCompleted: 1, dismissal: { kind: 'run-out', batter: 'non-striker' },
    });
    expect(summary).toMatchObject({ extras: 2, dismissal: { kind: 'run-out', batterId: 0 } });
    expect(state).toMatchObject({ striker: 1, nonStriker: 2, legalBalls: 0, freeHitNext: true, bowler: { wickets: 0 } });
  });

  it('rejects caught on a free hit, then clears the free hit on the legal delivery', () => {
    const noBall = deliver(createInnings(), { noBall: true });
    expect(noBall.summary.freeHit).toBe(false);
    const { state, summary } = deliver(noBall.state, {
      batTouched: true, runsCompleted: 2, dismissal: { kind: 'caught', batter: 'striker' },
    });
    expect(summary).toMatchObject({ freeHit: true, rejectedDismissal: 'caught', dismissal: null, runsToBatter: 2 });
    expect(state).toMatchObject({ freeHitNext: false, wickets: 0 });
    expect(deliver(state).summary.freeHit).toBe(false);
  });

  it('carries a free hit across a wide and a second no-ball, then permits a run-out', () => {
    const first = deliver(createInnings(), { noBall: true });
    const wide = deliver(first.state, { wide: true, dismissal: { kind: 'stumped', batter: 'striker' } });
    expect(wide.summary).toMatchObject({ legal: false, freeHit: true, rejectedDismissal: 'stumped' });
    expect(wide.state.freeHitNext).toBe(true);
    const second = deliver(wide.state, { noBall: true });
    expect(second.summary).toMatchObject({ legal: false, freeHit: true });
    expect(second.state.freeHitNext).toBe(true);
    const legal = deliver(second.state, { dismissal: { kind: 'run-out', batter: 'striker' } });
    expect(legal.summary).toMatchObject({ legal: true, freeHit: true, dismissal: { kind: 'run-out', batterId: 0 } });
    expect(legal.state.freeHitNext).toBe(false);
  });

  it('keeps free hits off when disabled', () => {
    const noBall = deliver(createInnings({ freeHit: false }), { noBall: true });
    expect(noBall.state.freeHitNext).toBe(false);
    const { summary } = deliver(noBall.state, { dismissal: { kind: 'caught', batter: 'striker' } });
    expect(summary).toMatchObject({ freeHit: false, dismissal: { kind: 'caught', batterId: 0 } });
  });

  const dismissals: Dismissal[] = ['bowled', 'caught', 'lbw', 'run-out', 'stumped', 'hit-wicket'];
  it.each(dismissals)('reports dismissal eligibility for %s', kind => {
    expect(canDismiss(kind, { wide: false, noBall: false, freeHit: false })).toBe(true);
    expect(canDismiss(kind, { wide: true, noBall: false, freeHit: false }))
      .toBe(['stumped', 'run-out', 'hit-wicket'].includes(kind));
    expect(canDismiss(kind, { wide: true, noBall: true, freeHit: false })).toBe(kind === 'run-out');
    expect(canDismiss(kind, { wide: false, noBall: false, freeHit: true })).toBe(kind === 'run-out');
  });
});

describe('running, boundaries, and extras', () => {
  it.each([
    { runs: 0, striker: 0, nonStriker: 1 },
    { runs: 1, striker: 1, nonStriker: 0 },
    { runs: 2, striker: 0, nonStriker: 1 },
    { runs: 3, striker: 1, nonStriker: 0 },
  ])('scores $runs completed runs and leaves batter $striker on strike', ({ runs, striker, nonStriker }) => {
    const { state, summary } = deliver(createInnings(), { batTouched: true, runsCompleted: runs });
    expect(summary).toMatchObject({ runsToBatter: runs, extras: 0, totalRuns: runs, boundary: 0 });
    expect(state).toMatchObject({ runs, striker, nonStriker });
    expect(state.batters[0]).toMatchObject({ runs, balls: 1 });
  });

  it.each([4, 6] as const)('scores a boundary %i without rotating strike', boundary => {
    const { state, summary } = deliver(createInnings(), { batTouched: true, runsCompleted: 1, boundary });
    expect(summary).toMatchObject({ boundary, runsToBatter: boundary, totalRuns: boundary });
    expect(state).toMatchObject({ striker: 0, nonStriker: 1, bowler: { runs: boundary } });
  });

  it('takes the greater completed bat runs when they exceed the boundary', () => {
    const { state, summary } = deliver(createInnings(), { batTouched: true, runsCompleted: 5, boundary: 4 });
    expect(summary).toMatchObject({ boundary: 4, runsToBatter: 5, totalRuns: 5 });
    // Law 19.7.4: runs exceeding the allowance replace it for Law 18.12.2: five runs, so the batters change ends.
    expect(state).toMatchObject({ striker: 1, nonStriker: 0 });
  });

  it('counts an unhit six as four byes without charging the bowler', () => {
    const { state, summary } = deliver(createInnings(), { boundary: 6 });
    expect(summary).toMatchObject({ boundary: 4, extraType: 'bye', extras: 4, runsToBatter: 0 });
    expect(state).toMatchObject({ runs: 4, extras: { byes: 4 }, bowler: { balls: 1, runs: 0 } });
  });

  it('credits running byes to the innings and rotates strike', () => {
    const { state, summary } = deliver(createInnings(), { runsCompleted: 1 });
    expect(summary).toMatchObject({ extraType: 'bye', extras: 1, runsToBatter: 0 });
    expect(state).toMatchObject({ striker: 1, extras: { byes: 1 }, bowler: { runs: 0 } });
    expect(state.batters[0]).toMatchObject({ runs: 0, balls: 1 });
  });

  it.each([
    { boundary: 0 as const, runs: 2 },
    { boundary: 6 as const, runs: 4 },
  ])('scores $runs leg-byes when a stroke or evasion was attempted', ({ boundary, runs }) => {
    const { state, summary } = deliver(createInnings(), {
      bodyTouched: true, legByeAttempt: true, runsCompleted: 2, boundary,
    });
    expect(summary).toMatchObject({ extraType: 'leg-bye', extras: runs, boundary: boundary ? 4 : 0 });
    expect(state).toMatchObject({ runs, extras: { legByes: runs }, bowler: { runs: 0 } });
  });

  it('disallows leg-bye runs without an attempt and still applies the dismissal', () => {
    const { state, summary } = deliver(createInnings(), {
      bodyTouched: true, runsCompleted: 2, boundary: 4, dismissal: { kind: 'lbw', batter: 'striker' },
    });
    expect(summary).toMatchObject({
      boundary: 0, extras: 0, extraType: null, totalRuns: 0, dismissal: { kind: 'lbw', batterId: 0 },
    });
    expect(state).toMatchObject({ runs: 0, wickets: 1, legalBalls: 1, extras: { legByes: 0 } });
  });
});

describe('dismissals and batter placement', () => {
  it.each(['bowled', 'caught', 'lbw', 'stumped', 'hit-wicket'] as const)(
    'credits %s to the bowler and puts the new batter on strike even after crossing',
    kind => {
      const { state, summary } = deliver(createInnings(), {
        batTouched: true, runsCompleted: 1, dismissal: { kind, batter: 'striker' },
      });
      expect(summary).toMatchObject({ dismissal: { kind, batterId: 0 }, rejectedDismissal: null, totalRuns: 0 });
      expect(state).toMatchObject({ striker: 2, nonStriker: 1, nextBatter: 3, wickets: 1, bowler: { wickets: 1 } });
      expect(state.batters).toEqual([
        { id: 0, balls: 1, runs: 0, out: kind },
        { id: 1, balls: 0, runs: 0, out: null },
        { id: 2, balls: 0, runs: 0, out: null },
      ]);
    },
  );

  const runOuts: { brokenEnd: End; batterId: number; striker: number; nonStriker: number }[] = [
    { brokenEnd: 'striker-end', batterId: 1, striker: 2, nonStriker: 0 },
    { brokenEnd: 'bowler-end', batterId: 0, striker: 1, nonStriker: 2 },
  ];
  it.each(runOuts)('replaces the batter at the broken $brokenEnd after running', entry => {
    const { brokenEnd, batterId, striker, nonStriker } = entry;
    const { state, summary } = deliver(createInnings(), {
      batTouched: true, runsCompleted: 1,
      dismissal: { kind: 'run-out', batter: brokenEnd === 'striker-end' ? 'non-striker' : 'striker', brokenEnd },
    });
    expect(summary).toMatchObject({ dismissal: { kind: 'run-out', batterId }, runsToBatter: 1, totalRuns: 1 });
    expect(state).toMatchObject({ striker, nonStriker, wickets: 1, bowler: { wickets: 0, runs: 1 } });
    expect(state.batters[batterId].out).toBe('run-out');
    expect(state.batters[0]).toMatchObject({ runs: 1, balls: 1 });
  });
});

describe('innings completion', () => {
  it('completes after its allotted overs with no chase result when setting a total', () => {
    let state = createInnings();
    for (let ball = 0; ball < 5; ball += 1) state = deliver(state).state;
    expect(state.complete).toBe(false);
    const last = deliver(state);
    expect(last.summary).toMatchObject({ overComplete: true, inningsComplete: true });
    expect(last.state).toMatchObject({ complete: true, result: null, legalBalls: 6 });
  });

  it('completes when all out without introducing another batter', () => {
    const first = deliver(createInnings({ wickets: 2 }), { dismissal: { kind: 'bowled', batter: 'striker' } });
    const last = deliver(first.state, { dismissal: { kind: 'caught', batter: 'striker' } });
    expect(last.summary).toMatchObject({ overComplete: false, inningsComplete: true, dismissal: { batterId: 2 } });
    expect(last.state).toMatchObject({ complete: true, wickets: 2, nextBatter: 3, legalBalls: 2, result: null });
    expect(last.state.batters).toHaveLength(3);
    expect(last.state.batters[2].out).toBe('caught');
  });

  it('wins immediately when a mid-over extra reaches the target', () => {
    const four = deliver(createInnings({ target: 5 }), { batTouched: true, boundary: 4 });
    expect(four.state).toMatchObject({ complete: false, result: null });
    const winning = deliver(four.state, { wide: true });
    expect(winning.summary).toMatchObject({ legal: false, overComplete: false, inningsComplete: true });
    expect(winning.state).toMatchObject({ complete: true, result: 'won', runs: 5, legalBalls: 1 });
  });

  it.each([
    { target: 5, result: 'tied' },
    { target: 6, result: 'lost' },
  ])('records a $result chase at a target of $target after scoring four', ({ target, result }) => {
    const { state, summary } = deliver(createInnings({ ballsPerOver: 1, target }), { batTouched: true, boundary: 4 });
    expect(summary.inningsComplete).toBe(true);
    expect(state).toMatchObject({ complete: true, result, runs: 4 });
  });
});

describe('reducer inputs and cumulative state', () => {
  it('rejects duplicate and out-of-order sequence numbers and accepts the next one', () => {
    const initial = createInnings();
    const firstEvent = event(initial);
    const { state } = deliver(initial);
    const duplicate = applyDelivery(state, firstEvent);
    const skipped = applyDelivery(state, event(state, { seq: state.nextSeq + 1 }));
    for (const rejected of [duplicate, skipped]) {
      expect(rejected.state).toBe(state);
      expect(rejected.summary).toBeNull();
    }
    expect(deliver(state).state.nextSeq).toBe(state.nextSeq + 1);
  });

  it.each([-1, 1.5, Number.NaN, Number.POSITIVE_INFINITY])('rejects an invalid completed run count of %s', runsCompleted => {
    const state = createInnings();
    const result = applyDelivery(state, event(state, { runsCompleted }));
    expect(result.state).toBe(state);
    expect(result.summary).toBeNull();
  });

  it('rejects the next event after the innings is complete', () => {
    const { state } = deliver(createInnings({ wickets: 1 }), { dismissal: { kind: 'bowled', batter: 'striker' } });
    const result = applyDelivery(state, event(state));
    expect(result.state).toBe(state);
    expect(result.summary).toBeNull();
  });

  it('preserves the previous state and copies nested entries in modified arrays', () => {
    const { state } = deliver(createInnings(), { dismissal: { kind: 'bowled', batter: 'striker' } });
    const snapshot = structuredClone(state);
    const delivery = event(state, { batTouched: true, runsCompleted: 1 });
    const deliverySnapshot = structuredClone(delivery);
    const next = applyDelivery(state, delivery).state;
    expect(state).toEqual(snapshot);
    expect(delivery).toEqual(deliverySnapshot);
    expect(next).not.toBe(state);
    expect(next.batters).not.toBe(state.batters);
    expect(next.batters[2]).not.toBe(state.batters[2]);
    expect(next.log).not.toBe(state.log);
    expect(next.log[0]).toEqual(state.log[0]);
    expect(next.log[0].dismissal).not.toBe(state.log[0].dismissal);
    expect(next.log).toHaveLength(2);
  });

  it('accumulates score, extras, both sets of stats, and sequential summaries over a mixed over', () => {
    const deliveries: Partial<DeliveryEvent>[] = [
      { batTouched: true, runsCompleted: 1 },
      { wide: true, runsCompleted: 1 },
      { noBall: true, batTouched: true, boundary: 6 },
      { runsCompleted: 1, dismissal: { kind: 'caught', batter: 'striker' } },
      { bodyTouched: true, legByeAttempt: true, boundary: 4 },
      { batTouched: true, runsCompleted: 2, dismissal: { kind: 'run-out', batter: 'non-striker' } },
      { dismissal: { kind: 'bowled', batter: 'striker' } },
      { batTouched: true, runsCompleted: 3 },
    ];
    const state = deliveries.reduce((innings, delivery) => deliver(innings, delivery).state, createInnings());
    expect(state).toMatchObject({
      nextSeq: 8, runs: 20, wickets: 2, legalBalls: 6, striker: 3, nonStriker: 2, complete: true,
      extras: { wides: 2, noBalls: 1, byes: 1, legByes: 4 },
      bowler: { balls: 6, runs: 15, wickets: 1 },
    });
    expect(state.batters).toEqual([
      { id: 0, runs: 7, balls: 3, out: 'run-out' },
      { id: 1, runs: 2, balls: 3, out: 'bowled' },
      { id: 2, runs: 0, balls: 0, out: null },
      { id: 3, runs: 3, balls: 1, out: null },
    ]);
    expect(state.log.map(delivery => delivery.seq)).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
    expect(state.log.map(delivery => delivery.totalRuns)).toEqual([1, 2, 7, 1, 4, 2, 0, 3]);
    expect(state.log.at(-1)).toMatchObject({ overComplete: true, inningsComplete: true });
  });
});

describe('Law 19 boundary runs', () => {
  it('19.7: the run in progress counts toward the greater total when the batters have crossed', () => {
    const { summary } = deliver(createInnings(), { batTouched: true, runsCompleted: 4, boundary: 4, crossedAtBoundary: true });
    expect(summary).toMatchObject({ boundary: 4, runsToBatter: 5 });
  });
  it('19.8: an overthrow to the boundary scores the allowance PLUS the runs (completed + crossed at the throw)', () => {
    const { state, summary } = deliver(createInnings(), { batTouched: true, runsCompleted: 2, boundary: 4, overthrow: { runs: 3 } });
    expect(summary).toMatchObject({ boundary: 4, runsToBatter: 7 });
    expect(state).toMatchObject({ striker: 1, nonStriker: 0 }); // three runs: the batters change ends
  });
});
