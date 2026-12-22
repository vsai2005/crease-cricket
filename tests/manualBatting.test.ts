import { describe, expect, it } from 'vitest';
import { CricketGame } from '../packages/cricket';
import { BatterConfidence, loftConfidence, START_CONFIDENCE } from '../packages/cricket/confidence';
import { CONTACT_Z, STEP } from '../packages/cricket/config';
import { battingDirection, mapStroke } from '../packages/cricket/manualStroke';
import { advanceBall, ballAt } from '../packages/cricket/physics';
import { classicImpact } from '../packages/cricket/stroke';
import { judgeTiming, MANUAL_WIND_UP_MS, manualTimingMeter, meterSweepSpeed, predictArrival, timingError, timingWindows } from '../packages/cricket/timing';

describe('manual timing', () => {
  it.each([['practice', 2], ['club', 1], ['pro', 0.7]] as const)('judges both sides of the %s timing windows', (difficulty, factor) => {
    expect(timingWindows(difficulty)).toEqual({ perfect: 25 * factor, good: 60 * factor, edge: 120 * factor });
    expect(judgeTiming(-25 * factor, difficulty)).toMatchObject({ label: 'Perfect', quality: 'perfect', speedScale: 1 });
    // Deliberate change (2026-12-23): bat speed used to drop in steps (1, 0.9, 0.7). It now falls off evenly with the error.
    const at = (error: number) => judgeTiming(error * factor, difficulty);
    expect(at(60)).toMatchObject({ label: 'Good', quality: 'good', lateEdge: 0 });
    expect(at(60).speedScale).toBeCloseTo(0.8);
    expect(at(26).speedScale).toBeGreaterThan(0.98);
    expect(at(-120)).toMatchObject({ label: 'Early', quality: 'edge', faceTurn: -25 });
    expect(at(120)).toMatchObject({ label: 'Late', quality: 'edge', faceTurn: 25, lateEdge: 1 });
    expect(at(120).speedScale).toBeCloseTo(0.6);
    for (let error = 0; error < 119; error++) expect(at(error + 1).speedScale).toBeLessThanOrEqual(at(error).speedScale);
    expect(judgeTiming(-121 * factor, difficulty).quality).toBe('miss');
    expect(judgeTiming(121 * factor, difficulty).quality).toBe('miss');
  });

  it('uses wind-up and offset, with a centred good band and slower spin sweep', () => {
    expect(timingError(410, 90, 10, 500)).toBe(10);
    expect(meterSweepSpeed('spin')).toBeLessThan(meterSweepSpeed('pace'));
    const due = 1000 - MANUAL_WIND_UP_MS - 10;
    const spin = manualTimingMeter(due, 1000, 10, 'club', 'spin');
    expect(spin.marker).toBe(0.5);
    expect(spin.good[0] + spin.good[1]).toBeCloseTo(1);
    expect(manualTimingMeter(due + 100, 1000, 10, 'club', 'spin').marker)
      .toBeLessThan(manualTimingMeter(due + 100, 1000, 10, 'club', 'pace').marker);
  });

  it('projects first and last contact through the bounce without mutating the delivery', () => {
    const ball = ballAt({ x: 0, y: 1, z: 0 }, { x: 0, y: -2, z: 19 });
    const release = predictArrival(ball, 0)!;
    expect(release.contact).toBeGreaterThan(CONTACT_Z / 19);
    expect(release.last).toBeGreaterThan(release.contact);
    expect(ball.position.z).toBe(0);
    expect(predictArrival(ball, 0, 1.4)!.contact).toBeLessThan(release.contact);
    let time = 0;
    while (!ball.bounces && time < 1) { advanceBall(ball, STEP); time += STEP; }
    expect(ball.bounces).toBe(1);
    expect(predictArrival(ball, time)?.contact).toBeCloseTo(release.contact, 9);
  });
});

describe('stroke selection and response', () => {
  it.each([
    [0, 0, 'front', false, 'straight', 'straight'],
    [1, 1, 'front', false, 'cover', 'cover'],
    [-1, 1, 'front', false, 'straight', 'straight'],
    [-1, 0, 'front', false, 'pull', 'pull'],
    [-1, -1, 'front', false, 'sweep', 'sweep'],
    [-1, -1, 'front', true, 'loft', 'loft'],
    [1, 0, 'back', false, 'cover', 'cut'],
    [-1, 0, 'back', false, 'pull', 'pull'],
    [0, 0, 'back', false, 'defend', 'backdefend'],
    [0, 0, 'back', true, 'loft', 'loft'],
    [1, 0, 'back', true, 'loft', 'cut'],
    [-1, 0, 'back', true, 'loft', 'pull'],
    [0, 0, 'auto', false, 'straight', 'straight'],
  ] as const)('maps aim (%i,%i), %s foot, loft %s to %s / %s', (x, y, foot, loft, shot, clip) => {
    const direction = battingDirection(x, y);
    expect(mapStroke(direction, foot, loft)).toEqual({ shot, clip, angle: direction.angle });
  });

  it('applies timing scales, turns the launch early/late, and moves late contact onto an edge', () => {
    const ball = ballAt({ x: 0, y: 0.35, z: CONTACT_Z }, { x: 0, y: 0, z: 23 });
    const hit = (error: number) => {
      const timing = judgeTiming(error, 'club');
      if (timing.quality === 'miss') throw new Error('test requires contact');
      return classicImpact('straight', timing.quality, 1, error / 120, 'right', ball, 0, undefined, { angle: 0, timing, confidence: 1 });
    };
    const perfect = hit(0);
    expect(hit(-40).batSpeed / perfect.batSpeed).toBeCloseTo(judgeTiming(-40, 'club').speedScale);
    expect(hit(105).batSpeed / perfect.batSpeed).toBeCloseTo(judgeTiming(105, 'club').speedScale);
    expect(hit(105).batSpeed).toBeLessThan(hit(-40).batSpeed);
    expect(hit(-40).velocity.x).toBeLessThan(0);
    expect(hit(40).velocity.x).toBeGreaterThan(0);
    expect(hit(105)).toMatchObject({ region: 'outside-edge', quality: 'edge' });
  });

  it('costs a lofted stroke more than one along the ground when the timing is off', () => {
    const ball = ballAt({ x: 0, y: 0.35, z: CONTACT_Z }, { x: 0, y: 0, z: 23 });
    const kept = (shot: 'loft' | 'straight', error: number) => {
      const speed = (e: number) => { const timing = judgeTiming(e, 'club'); return classicImpact(shot, 'good', 1, e / 120, 'right', ball, 0, undefined, { angle: 0, timing, confidence: 1 }).batSpeed; };
      return speed(error) / speed(0);
    };
    expect(kept('loft', 50)).toBeLessThan(kept('straight', 50) - 0.05);
    expect(kept('loft', 20)).toBe(1);
  });

  it('glances a ground sweep behind square and keeps a high sweep a top edge', () => {
    const timing = judgeTiming(0, 'club');
    const swing = { angle: -135, timing, confidence: 1 };
    const sweep = (height: number) => classicImpact('sweep', 'perfect', 1, 0, 'right',
      ballAt({ x: 0, y: height, z: CONTACT_Z }, { x: 0, y: 0, z: 23 }), 0, undefined, swing);
    expect(sweep(0.3).velocity.x).toBeLessThan(0);
    expect(sweep(0.3).velocity.z).toBeGreaterThan(0);
    expect(sweep(0.8)).toMatchObject({ quality: 'edge', topEdge: true });
  });

  it('keeps confidence per batter, ignores edges/misses and penalizes only unsettled lofts', () => {
    const confidence = new BatterConfidence();
    confidence.record(0, 'perfect');
    confidence.record(0, 'good');
    confidence.record(0, 'edge');
    confidence.record(0, 'miss');
    expect(confidence.get(0)).toBeCloseTo(0.55);
    expect(confidence.get(1)).toBe(START_CONFIDENCE);
    expect(loftConfidence(confidence.get(0))).toEqual({ speedScale: 1, extraElevation: 0 });
    expect(loftConfidence(confidence.get(1)).speedScale).toBeLessThan(1);
    expect(loftConfidence(confidence.get(1)).extraElevation).toBeGreaterThan(0);
    for (let i = 0; i < 8; i++) confidence.record(0, 'perfect');
    expect(confidence.get(0)).toBe(1);
    confidence.reset();
    expect(confidence.get(0)).toBe(START_CONFIDENCE);
  });
});

function released(format: 'open' | 't20' | 'odi' = 'open') {
  const game = new CricketGame({
    seed: 20, difficulty: 'club', runup: 'none', manualBatting: { format, inputOffsetMs: 12 },
    autoRun: false, legacyDeliveries: true,
  });
  game.start();
  game.update(game.getSnapshot().releaseTime! + STEP);
  return game;
}

describe('manual batting in the match engine', () => {
  it('uses the submitted press time and existing impact/running paths', () => {
    const game = released();
    const m = game.getSnapshot().manualBatting!;
    const press = m.arrival!.contact - (MANUAL_WIND_UP_MS + m.offsetMs) / 1000;
    expect(game.callManualRun('run')).toBe(false);
    game.update(press + 0.065 - game.getSnapshot().time);
    expect(game.swingManual('straight', 'straight', 0, press)).toBe(true);
    expect(game.swingManual('pull', 'pull', -90, press)).toBe(false);
    game.update(0.09);
    const snap = game.getSnapshot();
    expect(snap.manualBatting).toMatchObject({ clip: 'straight', timing: { label: 'Perfect' }, feedback: 'green', canRun: true });
    expect(snap.manualBatting?.confidence).toBeGreaterThan(START_CONFIDENCE);
    expect(snap.events?.filter(event => event.type === 'bat')).toHaveLength(1);
    expect(game.callManualRun('run')).toBe(true);
    expect(game.callManualRun('stop')).toBe(true);
    game.update(12);
    const completed = game.getSnapshot();
    expect(completed.history).toHaveLength(1);
    expect(completed.manualBatting?.confidence).toBe(snap.manualBatting?.confidence);
  });

  it('moves the contact plane on advance and blocks advance after pitching', () => {
    const game = released();
    const arrival = game.getSnapshot().manualBatting!.arrival!;
    expect(game.charge()).toBe(true);
    expect(game.getSnapshot().manualBatting!.arrival!.contact).toBeLessThan(arrival.contact);
    expect(game.getSnapshot().manualBatting!.advance).toBeCloseTo(1.4);
    const alreadyPitched = released();
    while (!alreadyPitched.getSnapshot().delivery?.pitch && alreadyPitched.getSnapshot().phase === 'bowling') alreadyPitched.update(STEP);
    expect(alreadyPitched.getSnapshot().delivery?.pitch).toBeTruthy();
    expect(alreadyPitched.charge()).toBe(false);
  });

  it('leaves without animating or claiming a stroke, and hides the action in limited formats', () => {
    const game = released();
    expect(game.leaveBall()).toBe(true);
    expect(game.swingManual('straight', 'straight', 0, game.getSnapshot().time)).toBe(false);
    game.update(3);
    expect(game.getSnapshot().events?.some(event => event.type === 'bat')).toBe(false);
    expect(game.getSnapshot().swingProgress).toBe(0);
    for (const format of ['t20', 'odi'] as const) expect(released(format).leaveBall()).toBe(false);
  });
});
