import { describe, expect, it } from 'vitest';
import { CricketGame } from '../packages/cricket';
import { BatterConfidence, loftConfidence, START_CONFIDENCE } from '../packages/cricket/confidence';
import { CONTACT_Z, STEP } from '../packages/cricket/config';
import { battingDirection, mapStroke } from '../packages/cricket/manualStroke';
import { advanceBall, ballAt } from '../packages/cricket/physics';
import { classicImpact } from '../packages/cricket/stroke';
import { judgeTiming, MANUAL_WIND_UP_MS, manualTimingMeter, meterSweepSpeed, predictArrival, settledEase, timingError, timingWindows } from '../packages/cricket/timing';

describe('manual timing', () => {
  // Deliberate change (2026-12-23): the windows were 25/60/120 ms on Club, twice that on Practice and .7 of it on Pro. The delay
  // of a phone alone took most of that, so more than half of a usual player's shots on Club were edges or misses.
  it.each([['practice', 70, 150, 260], ['club', 30, 72, 135], ['pro', 18, 42, 78]] as const)('judges both sides of the %s timing windows', (difficulty, perfect, good, edge) => {
    expect(timingWindows(difficulty)).toEqual({ perfect, good, edge });
    const at = (error: number) => judgeTiming(error, difficulty);
    expect(at(0).speedScale).toBe(1);
    expect(at(-perfect)).toMatchObject({ label: 'Perfect', quality: 'perfect', lateEdge: 0 });
    expect(at(-perfect).speedScale).toBeCloseTo(0.85); // power still asks for the very middle
    expect(Math.abs(at(-perfect).fraction)).toBe(0); // the middle of the bat for the whole of the perfect window
    // The bat speed falls off evenly with the error.
    expect(at(good)).toMatchObject({ label: 'Good', quality: 'good', lateEdge: 0 });
    expect(at(good).speedScale).toBeCloseTo(0.6);
    expect(at(perfect + 1).speedScale).toBeGreaterThan(0.83);
    expect(at(-edge)).toMatchObject({ label: 'Early', quality: 'edge', faceTurn: -25, fraction: -1 });
    expect(at(edge)).toMatchObject({ label: 'Late', quality: 'edge', faceTurn: 25, lateEdge: 1, fraction: 1 });
    expect(at(edge).speedScale).toBeCloseTo(0.45);
    for (let error = 0; error < edge; error++) expect(at(error + 1).speedScale === 0 || at(error + 1).speedScale <= at(error).speedScale).toBe(true);
    expect(at(-edge - 1).quality).toBe('miss');
    expect(at(edge + 1).quality).toBe('miss');
  });

  it('gives a batter who has settled in a little more time, never less than a new one', () => {
    expect(settledEase(0)).toBe(1); expect(settledEase(START_CONFIDENCE)).toBe(1); expect(settledEase(1)).toBeCloseTo(1.2); expect(settledEase(9)).toBeCloseTo(1.2);
    expect(judgeTiming(34, 'club').quality).toBe('good');
    expect(judgeTiming(34, 'club', settledEase(1)).quality).toBe('perfect');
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
      return classicImpact('straight', timing.quality, 1, timing.fraction, 'right', ball, 0, undefined, { angle: 0, timing, confidence: 1 });
    };
    const perfect = hit(0);
    expect(hit(-50).batSpeed / perfect.batSpeed).toBeCloseTo(judgeTiming(-50, 'club').speedScale);
    expect(hit(120).batSpeed / perfect.batSpeed).toBeCloseTo(judgeTiming(120, 'club').speedScale);
    expect(hit(120).batSpeed).toBeLessThan(hit(-50).batSpeed);
    expect(hit(-50).velocity.x).toBeLessThan(0);
    expect(hit(50).velocity.x).toBeGreaterThan(0);
    expect(hit(120)).toMatchObject({ region: 'outside-edge', quality: 'edge' });
  });

  it('costs a lofted stroke more than one along the ground when the timing is off', () => {
    const ball = ballAt({ x: 0, y: 0.35, z: CONTACT_Z }, { x: 0, y: 0, z: 23 });
    const kept = (shot: 'loft' | 'straight', error: number) => {
      const speed = (e: number) => { const timing = judgeTiming(e, 'club'); return classicImpact(shot, 'good', 1, timing.fraction, 'right', ball, 0, undefined, { angle: 0, timing, confidence: 1 }).batSpeed; };
      return speed(error) / speed(0);
    };
    expect(kept('loft', 60)).toBeLessThan(kept('straight', 60) - 0.05);
    // Deliberate change (2026-12-23): the loss begins inside the wider perfect window, so a six still asks for its middle.
    expect(kept('loft', 6)).toBeGreaterThan(0.97);
    expect(kept('loft', 28)).toBeLessThan(0.8);
  });

  it('sends a mistimed lofted stroke up instead of out, where it can be caught', () => {
    const ball = ballAt({ x: 0, y: 0.35, z: CONTACT_Z }, { x: 0, y: 0, z: 23 });
    const steep = (error: number) => { const timing = judgeTiming(error, 'club'), v = classicImpact('loft', 'good', 1, timing.fraction, 'right', ball, 0, undefined, { angle: 0, timing, confidence: 1 }).velocity; return Math.atan2(v.y, Math.hypot(v.x, v.z)) * 180 / Math.PI; };
    expect(steep(-60)).toBeGreaterThan(steep(0) + 10); expect(steep(-60)).toBeLessThan(80);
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
