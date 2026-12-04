import { describe, expect, it } from 'vitest';
import { CricketGame, PITCH_MARKER_MAX_Z, type CricketOptions, type GameSnapshot } from '../packages/cricket';
import { BOWLERS, type LengthKind, type Variation } from '../packages/cricket/bowling';
import { BALL_RADIUS, STEP } from '../packages/cricket/config';
import { advanceBall, ballAt, copyBall, predictFirstBounce, type Ball, type Point } from '../packages/cricket/physics';

const TOLERANCE_METRES = 0.05;
const SEARCH_TIMEOUT_MS = 30_000;
const DELIVERY_STEP_LIMIT = 6_000;
const BOWLER_IDS = ['practice', 'swing', 'express', 'offspin', 'legspin'] as const;
const LENGTHS = ['yorker', 'full', 'good', 'short', 'bouncer'] as const satisfies readonly LengthKind[];
const SWING_VARIATIONS = ['inswinger', 'outswinger'] as const satisfies readonly Variation[];
const OPTIONS = { seed: 3, difficulty: 'club', bowler: 'swing', target: 100, overs: 1 } as const;

type Delivery = NonNullable<GameSnapshot['delivery']>;
type DeliverySample = {
  options: CricketOptions;
  attempt: number;
  released: GameSnapshot;
  observed: GameSnapshot;
};

function updateUntil(game: CricketGame, reached: (snapshot: GameSnapshot) => boolean, step = STEP): GameSnapshot {
  let snapshot = game.getSnapshot();
  for (let i = 0; i < DELIVERY_STEP_LIMIT; i += 1) {
    if (reached(snapshot)) return snapshot;
    game.update(step);
    snapshot = game.getSnapshot();
  }
  throw new Error(`Delivery stalled in ${snapshot.phase} at ${snapshot.time} s`);
}

function betweenDeliveries({ phase }: GameSnapshot): boolean {
  return phase === 'ready' || phase === 'complete';
}

function release(game: CricketGame): GameSnapshot {
  const snapshot = updateUntil(game, s => s.stage !== 'runup');
  expect(snapshot.stage).toBe('delivery');
  return snapshot;
}

function findDelivery(
  matches: (delivery: Delivery) => boolean,
  overrides: CricketOptions = {},
  bowlers: readonly (typeof BOWLER_IDS)[number][] = BOWLER_IDS,
): DeliverySample | undefined {
  for (const bowler of bowlers) {
    for (let seed = 1; seed <= 40; seed += 1) {
      const options = { ...OPTIONS, ...overrides, bowler, seed };
      const game = new CricketGame(options);
      for (let attempt = 1; attempt <= 6 && game.getSnapshot().phase === 'ready'; attempt += 1) {
        game.start();
        const released = release(game);
        const observed = updateUntil(game, s => Boolean(s.delivery?.pitch) || s.phase === 'result');
        if (observed.delivery && matches(observed.delivery)) return { options, attempt, released, observed };
        updateUntil(game, betweenDeliveries, 0.25);
      }
    }
  }
}

function requireDelivery(sample: DeliverySample | undefined, description: string): DeliverySample {
  if (!sample) throw new Error(`No ${description} delivery in the bounded seed search`);
  return sample;
}

function startSample({ options, attempt }: DeliverySample): CricketGame {
  const game = new CricketGame(options);
  for (let previous = 1; previous < attempt; previous += 1) {
    game.start();
    updateUntil(game, betweenDeliveries, 0.25);
  }
  game.start();
  return game;
}

function expectPoint(point: Point | null | undefined, description: string): Point {
  if (!point) throw new Error(`Expected a finite ${description} point, received ${String(point)}`);
  expect(typeof point, description).toBe('object');
  expect(Array.isArray(point), description).toBe(false);
  expect(new Set(Reflect.ownKeys(point)), description).toEqual(new Set(['x', 'y', 'z']));
  for (const axis of ['x', 'y', 'z'] as const) {
    expect(Number.isFinite(point[axis]), `${description}.${axis}`).toBe(true);
  }
  return point;
}

function expectAccuratePrediction(sample: DeliverySample): void {
  const { options, attempt, released, observed } = sample;
  const description = `${options.bowler}, seed ${options.seed}, delivery ${attempt}`;
  const predicted = expectPoint(released.pitchPrediction, `release prediction for ${description}`);
  const actual = expectPoint(observed.delivery?.pitch, `actual bounce for ${description}`);
  expect(expectPoint(released.pitchMarker, 'release marker')).toEqual(predicted);
  expect(observed.pitchPrediction).toEqual(predicted);
  expect(Math.hypot(predicted.x - actual.x, predicted.z - actual.z), description)
    .toBeLessThanOrEqual(TOLERANCE_METRES);
}

function copyOf(ball: Ball): Ball {
  return copyBall(ballAt(ball.position, ball.velocity), ball);
}

function stepToBounce(ball: Ball): Point {
  for (let i = 0; i < 400; i += 1) {
    const point = advanceBall(ball, STEP);
    if (point) return point;
  }
  throw new Error('The physics fixture did not bounce within 400 steps');
}

describe('ball pitch indicator', () => {
  it.each(LENGTHS)('predicts the first bounce of a %s delivery within 0.05 m', length => {
    expectAccuratePrediction(requireDelivery(findDelivery(d => d.length === length), length));
  }, SEARCH_TIMEOUT_MS);

  it.each(SWING_VARIATIONS)('predicts the first bounce of an %s within 0.05 m', variation => {
    expectAccuratePrediction(requireDelivery(findDelivery(d => d.variation === variation), variation));
  }, SEARCH_TIMEOUT_MS);

  it('predicts the first bounce of a spin delivery within 0.05 m', () => {
    const sample = findDelivery(d =>
      (d.bowler === BOWLERS.offspin.name && d.variation === 'off-break') ||
      (d.bowler === BOWLERS.legspin.name && d.variation === 'leg-break'),
    {}, ['offspin', 'legspin']);
    expectAccuratePrediction(requireDelivery(sample, 'off-break or leg-break'));
  }, SEARCH_TIMEOUT_MS);

  it('shows no marker for an incoming full toss', () => {
    const sample = findDelivery(d => d.length === 'full-toss');
    if (sample) {
      const game = startSample(sample);
      expect(game.getSnapshot().delivery?.length).toBe('full-toss');
      updateUntil(game, s => {
        expect(s.pitchPrediction).toBeNull();
        expect(s.pitchMarker).toBeNull();
        return s.phase === 'result';
      });
      return;
    }

    const ball = ballAt({ x: 0, y: 1, z: PITCH_MARKER_MAX_Z - 0.1 }, { x: 0, y: 0, z: 25 });
    const advanced = copyOf(ball);
    expect(advanceBall(advanced, STEP)).toBeNull();
    expect(advanced.position.z).toBeGreaterThanOrEqual(PITCH_MARKER_MAX_Z);
    expect(predictFirstBounce(ball, STEP, STEP, PITCH_MARKER_MAX_Z)).toBeNull();
  }, SEARCH_TIMEOUT_MS);

  it('shows one finite marker point at release and none during the run-up', () => {
    const game = new CricketGame(OPTIONS);
    expect(game.getSnapshot().pitchMarker).toBeNull();
    expect(game.getSnapshot().pitchPrediction).toBeNull();
    game.start();
    expect(game.getSnapshot().stage).toBe('runup');
    const released = updateUntil(game, s => {
      if (s.stage !== 'runup') return true;
      expect(s.pitchPrediction).toBeNull();
      expect(s.pitchMarker).toBeNull();
      return false;
    });
    expect(released.stage).toBe('delivery');
    expect(released.events?.some(event => event.type === 'release')).toBe(true);
    expect(released.delivery?.pitch).toBeNull();
    expect(expectPoint(released.pitchMarker, 'release marker')).toEqual(released.pitchPrediction);
  });

  it('removes the marker on the first bounce', () => {
    const game = new CricketGame(OPTIONS);
    game.start();
    const marker = expectPoint(release(game).pitchMarker, 'release marker');
    const bounced = updateUntil(game, s => {
      if (s.delivery?.pitch || s.phase === 'result') return true;
      expect(s.pitchMarker).toEqual(marker);
      return false;
    });
    expectPoint(bounced.delivery?.pitch, 'first actual bounce');
    expect(bounced.pitchMarker).toBeNull();
    game.update(STEP);
    expect(game.getSnapshot().pitchMarker).toBeNull();
  });

  it('removes the marker after trusted live bat contact before the first bounce', () => {
    const game = new CricketGame({ ...OPTIONS, batControl: 'live' });
    const unstruck = new CricketGame(OPTIONS);
    unstruck.start();
    release(unstruck);
    unstruck.update(5 * STEP);
    const intercept = unstruck.getSnapshot().ball;

    game.start();
    const predicted = expectPoint(release(game).pitchMarker, 'release marker');
    expect(intercept.z).toBeLessThan(predicted.z);
    game.update(STEP);

    for (const xOffset of [-0.24, -0.16, -0.08, 0, 0.08, 0.16, 0.24]) {
      expect(game.getSnapshot().pitchMarker).toEqual(predicted);
      const grip = { x: intercept.x + xOffset, y: intercept.y + 0.55, z: intercept.z };
      const tip = { x: grip.x, y: intercept.y - 0.29, z: intercept.z };
      game.batSample(grip, tip, 0, true);
      const snapshot = game.getSnapshot();
      if (snapshot.contact || snapshot.liveContact) break;
      game.update(STEP);
    }

    const struck = game.getSnapshot();
    const contact = struck.contact ?? struck.liveContact;
    expect(expectPoint(contact?.point, 'live contact').z).toBeLessThan(predicted.z);
    expect(struck.delivery?.pitch).toBeNull();
    expect(struck.pitchMarker).toBeNull();
  });

  it('removes the marker when the ball hits a pad before pitching', () => {
    const sample = requireDelivery(findDelivery(
      d => d.length === 'yorker' && d.pitch !== null && d.pitch.z > 9.3 && d.pitch.z < PITCH_MARKER_MAX_Z,
      { batControl: 'live' },
    ), 'late-pitching yorker');
    const game = startSample(sample);
    const predicted = expectPoint(release(game).pitchMarker, 'release marker');

    // Move the front pad into line while holding the bat blade above the delivery.
    const grip = { x: predicted.x - 0.08, y: 4, z: 8.5 };
    const tip = { ...grip, y: 3.16 };
    const stopped = updateUntil(game, s => {
      if (s.events?.some(event => event.type === 'pad') || s.delivery?.pitch || s.phase === 'result') return true;
      expect(s.pitchMarker).toEqual(predicted);
      game.batSample(grip, tip, 0, true);
      return false;
    });
    const pad = stopped.events?.find(event => event.type === 'pad');
    expect(pad?.z).toBeLessThan(predicted.z);
    expect(stopped.contact).toBeNull();
    expect(stopped.liveContact).toBeNull();
    expect(stopped.delivery?.pitch).toBeNull();
    expect(stopped.pitchMarker).toBeNull();
  }, SEARCH_TIMEOUT_MS);

  it('leaves no marker after holdBowler cancels the run-up', () => {
    const game = new CricketGame(OPTIONS);
    game.start();
    game.update(0.2);
    expect(game.getSnapshot()).toMatchObject({ stage: 'runup', pitchMarker: null, pitchPrediction: null });
    expect(game.holdBowler()).toBe(true);
    game.update(2);
    expect(game.getSnapshot()).toMatchObject({
      phase: 'ready', delivery: null, pitchPrediction: null, pitchMarker: null, balls: 0, history: [],
    });
  });

  it('clears the marker at the result and between deliveries, then marks the next release', () => {
    const game = new CricketGame(OPTIONS);
    game.start();
    expectPoint(release(game).pitchMarker, 'first delivery marker');
    expect(updateUntil(game, s => s.phase === 'result').pitchMarker).toBeNull();
    expect(updateUntil(game, betweenDeliveries)).toMatchObject({ phase: 'ready', pitchMarker: null });

    game.start();
    expect(game.getSnapshot()).toMatchObject({ stage: 'runup', pitchPrediction: null, pitchMarker: null });
    expectPoint(release(game).pitchMarker, 'second delivery marker');
  });

  it('rejects first-bounce predictions for grounded, already-bounced, and cutoff-crossing balls', () => {
    const incoming = ballAt({ x: 0, y: 1, z: 0 }, { x: 0, y: -2, z: 15 });
    const bounced = copyOf(incoming);
    const actual = stepToBounce(bounced);
    expect(bounced.bounces).toBe(1);
    expect(bounced.grounded).toBe(false);
    expect(predictFirstBounce(bounced, STEP, STEP, PITCH_MARKER_MAX_Z)).toBeNull();

    const grounded = ballAt({ x: 0, y: BALL_RADIUS, z: 0 }, { x: 0, y: 0, z: 2 });
    grounded.grounded = true;
    expect(predictFirstBounce(grounded, STEP, STEP, PITCH_MARKER_MAX_Z)).toBeNull();

    expect(predictFirstBounce(incoming, STEP, STEP, actual.z + 0.01)).toEqual(actual);
    expect(predictFirstBounce(incoming, STEP, STEP, actual.z)).toBeNull();
    expect(predictFirstBounce(incoming, STEP, STEP, actual.z - 0.01)).toBeNull();
  });

  it('hides the marker when disabled by option or by property before release', () => {
    const enabled = new CricketGame({ ...OPTIONS, pitchIndicator: true });
    enabled.start();
    const expected = expectPoint(release(enabled).pitchPrediction, 'enabled prediction');
    const disabledByOption = new CricketGame({ ...OPTIONS, pitchIndicator: false });
    const disabledByProperty = new CricketGame(OPTIONS);
    disabledByOption.start();
    disabledByProperty.start();
    disabledByProperty.pitchIndicator = false;

    for (const [setting, game] of [['option', disabledByOption], ['property', disabledByProperty]] as const) {
      expect(game.getSnapshot().pitchMarker).toBeNull();
      const released = release(game);
      expect.soft(released.pitchPrediction, `release prediction with marker disabled by ${setting}`).toEqual(expected);
      const result = updateUntil(game, s => {
        expect(s.pitchMarker, `disabled by ${setting}`).toBeNull();
        return s.phase === 'result';
      });
      expectPoint(result.delivery?.pitch, `actual bounce with marker disabled by ${setting}`);
    }
  });

  it('predicts on a copy without changing position, velocity, spin, orientation, or bounces', () => {
    const ball = ballAt({ x: -0.2, y: 1.8, z: -9 }, { x: 0.3, y: -2, z: 20 }, 0.1);
    ball.spin = { x: 40, y: 13, z: -8 };
    const before = structuredClone(ball);
    const actual = stepToBounce(copyOf(ball));
    const scratch = ballAt({ x: 1, y: 2, z: 3 }, { x: 4, y: 5, z: 6 });

    expect(predictFirstBounce(ball, STEP, STEP, PITCH_MARKER_MAX_Z)).toEqual(actual);
    expect(ball).toStrictEqual(before);
    expect(predictFirstBounce(ball, STEP, STEP, PITCH_MARKER_MAX_Z, 400, scratch)).toEqual(actual);
    expect(ball).toStrictEqual(before);
    expect(predictFirstBounce(ball, STEP, STEP, PITCH_MARKER_MAX_Z, 400, ball)).toEqual(actual);
    expect(ball, 'source ball passed as scratch').toStrictEqual(before);
  });

  it('preserves random state, history, score, and every sampled ball position over a full over', () => {
    const enabled = new CricketGame({ ...OPTIONS, pitchIndicator: true });
    const disabled = new CricketGame({ ...OPTIONS, pitchIndicator: false });
    let on = enabled.getSnapshot();
    let off = disabled.getSnapshot();
    let markersSeen = 0;

    for (let attempt = 1; attempt <= 18 && on.phase !== 'complete'; attempt += 1) {
      enabled.start();
      disabled.start();
      on = enabled.getSnapshot();
      off = disabled.getSnapshot();
      expect(on.phase).toBe('bowling');
      expect(on.delivery).toEqual(off.delivery);
      expect(on.ball).toStrictEqual(off.ball);
      let played = false;

      for (let step = 0; step < DELIVERY_STEP_LIMIT && !betweenDeliveries(on); step += 1) {
        if (!played && attempt % 2 === 1 && on.phase === 'bowling' && on.time >= on.contactTime) {
          expect(enabled.swing('straight', 0.75)).toBe(disabled.swing('straight', 0.75));
          played = true;
        }
        enabled.update(STEP);
        disabled.update(STEP);
        on = enabled.getSnapshot();
        off = disabled.getSnapshot();
        const context = `delivery ${attempt}, step ${step + 1}`;
        expect({ ball: on.ball, phase: on.phase, history: on.history, score: on.score }, context)
          .toStrictEqual({ ball: off.ball, phase: off.phase, history: off.history, score: off.score });
        if (on.pitchMarker) markersSeen += 1;
      }

      expect(betweenDeliveries(on)).toBe(true);
    }

    expect(markersSeen).toBeGreaterThan(0);
    expect(on).toMatchObject({ phase: 'complete', balls: 6 });
    expect(off).toMatchObject({ phase: 'complete', balls: 6 });
  }, SEARCH_TIMEOUT_MS);
});
