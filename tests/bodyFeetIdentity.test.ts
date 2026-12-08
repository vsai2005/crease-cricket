import { describe, expect, it, vi } from 'vitest';
import type { Vec3 } from '../packages/bat-tracking/index.ts';
import { FOOT_DWELL_MS, FOOT_LIFT_OFF, FOOT_SPEED_OFF } from '../packages/body-tracking/feet.ts';
import { BodyTracker, IdentityGate, type BodyState, type FootState } from '../packages/body-tracking/index.ts';
import { renderPerson, sequence, type PersonSpec } from '../packages/body-tracking/synthetic3d.ts';
import { HOLD_ESTIMATED_MS, HOLD_LOST_MS } from '../packages/body-tracking/track.ts';
import type { PoseFrame } from '../packages/motion-sdk/index.ts';

const FPS = 40;
const FRAME_MS = 1000 / FPS;
const WARMUP_MS = 400;
const STANCE: PersonSpec = { x: 0, z: 2.6, yawDeg: -90 };
const APEX_MS = 650;
const DESCENT_MS = 750;
const LANDING_MS = 1000;
const OSCILLATION_START_MS = 650;
const RETURN_MS = WARMUP_MS + 525;
const CONFIRM_MS = WARMUP_MS + 1825;
const REPLACEMENT: PersonSpec = { ...STANCE, x: 1.2, z: 3.6 };
const SHORTER_REPLACEMENT: PersonSpec = { ...REPLACEMENT, z: 4.6, height: 1.25 };
const SIDES = [0, 1] as const;
const SIDE_NAME = ['left', 'right'] as const;

function samples(start: number, end: number, render: (t: number) => PoseFrame): PoseFrame[] {
  return Array.from({ length: (end - start) / FRAME_MS + 1 }, (_, i) => render(start + i * FRAME_MS));
}

function standing(end = WARMUP_MS): PoseFrame[] {
  return samples(0, end, t => renderPerson(t, STANCE));
}

function motion(...keys: [number, Partial<PersonSpec>][]): PoseFrame[] {
  return sequence([{ t: 0, spec: STANCE }, { t: WARMUP_MS, spec: STANCE },
    ...keys.map(([t, change]) => ({ t, spec: { ...STANCE, ...change } }))], FPS);
}

function noisyStanding(): PoseFrame[] {
  return sequence([{ t: 0, spec: STANCE }, { t: 2400, spec: STANCE }], FPS, {}, { noise: 0.002 });
}

function step(): PoseFrame[] {
  const raised = { footL: { x: 0, y: 0.15, z: 0.15 } };
  const landed = { footL: { x: 0, y: 0, z: 0.3 } };
  return motion([APEX_MS, raised], [DESCENT_MS, raised], [LANDING_MS, landed], [1600, landed]);
}

function hysteresis(): PoseFrame[] {
  // Ramp into the 4–5.5 cm band, then oscillate for two seconds without a fast lift.
  const liftAt = (t: number) => 0.0475 - 0.0075 * Math.cos(2 * Math.PI * (t - OSCILLATION_START_MS) / 500);
  const ramp = motion([OSCILLATION_START_MS, { footL: { x: 0, y: liftAt(OSCILLATION_START_MS), z: 0 } }]);
  const oscillation = samples(OSCILLATION_START_MS + FRAME_MS, OSCILLATION_START_MS + 2000, t =>
    renderPerson(t, { ...STANCE, footL: { x: 0, y: liftAt(t), z: 0 } }));
  return [...ramp, ...oscillation];
}

const crouch = () => motion([900, { crouch: 0.25 }], [1400, { crouch: 0.25 }], [1900, { crouch: 0 }], [2300, {}]);
const turn = () => motion([1000, { yawDeg: -60 }], [1500, { yawDeg: -60 }]);
const walk = () => motion([1400, { x: 0.5 }], [2000, { x: 0.5, z: 2.1 }]);

const ANKLE_RETURN_MS = WARMUP_MS + HOLD_LOST_MS + 4 * FRAME_MS;

function hideAnkle(): PoseFrame[] {
  const hidden = samples(WARMUP_MS + FRAME_MS, ANKLE_RETURN_MS - FRAME_MS, t =>
    // The coordinates of the invisible ankle should not move the held foot.
    renderPerson(t, { ...STANCE, footL: { x: 0, y: 0.15, z: 0.3 } }, {}, { hidden: [27] }));
  return [...standing(), ...hidden, renderPerson(ANKLE_RETURN_MS, STANCE)];
}

function replacementFrames(person: PersonSpec, end: number): PoseFrame[] {
  return [...standing(), ...samples(WARMUP_MS + FRAME_MS, end, t => renderPerson(t, person))];
}

function emptyFrame(t: number): PoseFrame {
  return { ...renderPerson(t, STANCE), landmarks: new Float32Array(0) };
}

function emptyAroundLock(): PoseFrame[] {
  return [emptyFrame(0), ...samples(FRAME_MS, WARMUP_MS, t => renderPerson(t, STANCE)), emptyFrame(WARMUP_MS + FRAME_MS)];
}

function returnAfterAbsence(): PoseFrame[] {
  const absence = samples(WARMUP_MS + FRAME_MS, RETURN_MS - FRAME_MS, t =>
    renderPerson(t, STANCE, {}, { visibility: 0 }));
  return [...standing(), ...absence, renderPerson(RETURN_MS, { ...STANCE, x: 0.03, z: 2.58 })];
}

function replay(frames: PoseFrame[], confirmAt?: number): BodyState[] {
  const tracker = new BodyTracker();
  return frames.map(frame => {
    if (frame.timestamp === confirmAt) tracker.identity.confirm();
    return tracker.update(frame);
  });
}

function footOf(state: BodyState, side: 0 | 1): FootState {
  const foot = state.feet[side];
  if (!foot) throw new Error(`Missing ${SIDE_NAME[side]} foot at ${state.t} ms`);
  return foot;
}

function feetAfterWarmup(states: BodyState[], side: 0 | 1) {
  return states.filter(({ t }) => t >= WARMUP_MS).map(state => ({ t: state.t, foot: footOf(state, side) }));
}

const distance = (a: Vec3, b: Vec3) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);

function positionSpread(positions: Vec3[]): number {
  let spread = 0;
  for (const [i, position] of positions.entries()) {
    for (let j = 0; j < i; j++) spread = Math.max(spread, distance(position, positions[j]));
  }
  return spread;
}

describe('Foot contact through BodyTracker', () => {
  it('1. keeps both feet planted and below 1 cm of jitter while standing', () => {
    const states = replay(noisyStanding());
    for (const side of SIDES) {
      const trace = feetAfterWarmup(states, side);
      const released = trace.filter(({ foot }) => !foot.planted);
      const first = released[0];
      const last = released.at(-1);
      const detail = first && last
        ? `, from ${first.t} to ${last.t} ms (first speed ${first.foot.speed} m/s, lift ${first.foot.lift} m)`
        : '';
      expect.soft(released.length, `${SIDE_NAME[side]} unplanted frames out of ${trace.length}${detail}`).toBe(0);
      const locked = trace.filter(({ foot }) => foot.planted).map(({ foot }) => foot.position);
      expect.soft(positionSpread(locked), `${SIDE_NAME[side]} planted position spread (m)`).toBeLessThan(0.01);
    }
  });

  it('2. releases the lifted left foot, then plants it at landing while the right stays planted', () => {
    const states = replay(step());
    const left = feetAfterWarmup(states, 0);
    const right = feetAfterWarmup(states, 1);
    const plantedWhileRaised = left.filter(({ t, foot }) => t >= APEX_MS && t <= DESCENT_MS && foot.planted);
    expect.soft(plantedWhileRaised.map(({ t }) => t), 'left still planted at peak lift (ms)').toEqual([]);
    expect.soft(right.filter(({ foot }) => !foot.planted).map(({ t }) => t), 'right released during left step (ms)').toEqual([]);
    const releasedIndex = left.findIndex(({ foot }) => !foot.planted);
    const replanted = releasedIndex < 0 ? undefined : left.slice(releasedIndex + 1).find(({ foot }) => foot.planted);
    expect.soft(replanted?.t, `left must replant by ${LANDING_MS + 300} ms`).toBeDefined();
    if (replanted) {
      const delay = replanted.t - LANDING_MS;
      expect.soft(delay, 'left replant delay relative to landing (ms)').toBeGreaterThanOrEqual(0);
      expect.soft(delay, 'left replant delay relative to landing (ms)').toBeLessThanOrEqual(300);
      expect.soft(left.filter(({ t, foot }) => t > replanted.t && !foot.planted).map(({ t }) => t),
        'left released after planting again (ms)').toEqual([]);
    }
  });

  it('3. releases only after motion begins and replants only after the full calm dwell', () => {
    const trace = feetAfterWarmup(replay(step()), 0);
    const release = trace.findIndex(({ foot }) => !foot.planted);
    expect(release, 'left must transition out of its initial planted state').toBeGreaterThanOrEqual(0);
    expect.soft(trace[release].t, 'release timestamp (ms)').toBeGreaterThan(WARMUP_MS);
    const replant = trace.findIndex(({ foot }, i) => i > release && foot.planted);
    expect(replant, `left never replanted after release at ${trace[release].t} ms`).toBeGreaterThan(release);

    const calm = (foot: FootState) => foot.state === 'tracked' && foot.lift < FOOT_LIFT_OFF && foot.speed < FOOT_SPEED_OFF;
    let start = replant;
    while (start > release && calm(trace[start - 1].foot)) start--;
    const { t, foot } = trace[replant];
    expect.soft(calm(foot), `replant at ${t} ms had lift ${foot.lift} m and speed ${foot.speed} m/s`).toBe(true);
    expect(t - trace[start].t, `replant at ${t} ms, continuous calm from ${trace[start].t} ms`).toBeGreaterThanOrEqual(FOOT_DWELL_MS);
  });

  it('4. changes planted state at most twice during two seconds of lift in the hysteresis band', () => {
    const trace = feetAfterWarmup(replay(hysteresis()), 0);
    const flips = trace.filter(({ t, foot }, i) => t > OSCILLATION_START_MS && foot.planted !== trace[i - 1].foot.planted).map(({ t }) => t);
    expect(flips.length, `left changed planted state at ${flips.join(', ')} ms`).toBeLessThanOrEqual(2);
  });

  it('5. keeps both feet planted within 3 cm through a 25 cm crouch', () => {
    const states = replay(crouch());
    for (const side of SIDES) {
      const trace = feetAfterWarmup(states, side);
      expect.soft(trace.filter(({ foot }) => !foot.planted).map(({ t }) => t), `${SIDE_NAME[side]} released during crouch (ms)`).toEqual([]);
      expect.soft(positionSpread(trace.map(({ foot }) => foot.position)), `${SIDE_NAME[side]} position spread (m)`).toBeLessThanOrEqual(0.03);
    }
  });

  it('6. keeps both feet planted and the pelvis within 5 cm during a turn in place', () => {
    const states = replay(turn()).filter(({ t }) => t >= WARMUP_MS);
    for (const side of SIDES) {
      expect.soft(states.filter(state => !footOf(state, side).planted).map(({ t }) => t), `${SIDE_NAME[side]} released during turn (ms)`).toEqual([]);
    }
    const offsets = states.map(({ t, root }) => {
      if (!root) throw new Error(`Missing pelvis at ${t} ms`);
      const { x, y, z } = root.pelvis;
      return Math.hypot(x, y, z);
    });
    expect(Math.max(...offsets), 'maximum pelvis offset (m)').toBeLessThanOrEqual(0.05);
  });

  it('7. never outputs negative lift or penetrates the initial learned ground', () => {
    for (const [name, frames] of [['noisy stance', noisyStanding()], ['step', step()], ['crouch', crouch()]] as const) {
      const states = replay(frames);
      for (const side of SIDES) {
        const first = states.find(state => state.feet[side]?.planted);
        if (!first) throw new Error(`No initial ${SIDE_NAME[side]} contact in ${name}`);
        const ground = footOf(first, side).position.y;
        const trace = states.filter(({ t }) => t >= first.t).map(state => ({ t: state.t, foot: footOf(state, side) }));
        const lowest = trace.reduce((a, b) => a.foot.position.y <= b.foot.position.y ? a : b);
        const context = `${name}, ${SIDE_NAME[side]}`;
        expect.soft(Math.min(...trace.map(({ foot }) => foot.lift)), `${context} minimum lift (m)`).toBeGreaterThanOrEqual(0);
        expect.soft(lowest.foot.position.y, `${context} lowest y at ${lowest.t} ms (m), initial ground ${ground} m`).toBeGreaterThanOrEqual(ground);
      }
    }
  });

  it('8. holds an occluded left ankle through estimated, unavailable and lost, then recovers', () => {
    const trace = feetAfterWarmup(replay(hideAnkle()), 0);
    const initial = trace[0].foot;
    const restored = trace[trace.length - 1].foot;
    const hidden = trace.slice(1, -1);
    expect.soft(initial.state).toBe('tracked');
    for (const { t, foot } of hidden) {
      const gap = t - WARMUP_MS;
      const expected = gap < HOLD_ESTIMATED_MS ? 'estimated' : gap < HOLD_LOST_MS ? 'unavailable' : 'lost';
      expect.soft(foot.state, `left ankle hidden for ${gap} ms`).toBe(expected);
    }
    expect.soft(Math.max(...hidden.map(({ foot }) => distance(foot.position, initial.position))), 'maximum held-position drift (m)').toBe(0);
    expect.soft(restored.state).toBe('tracked');
    expect(distance(restored.position, hidden[hidden.length - 1].foot.position), 'left ankle jump on return (m)').toBeLessThanOrEqual(0.05);
  });
});

describe('Active-player identity', () => {
  it('9. always accepts the same player walking sideways and then toward the camera', () => {
    const frames = walk();
    const gate = new IdentityGate();
    expect.soft(frames.filter(frame => !gate.update(frame).accept).map(frame => frame.timestamp), 'gate rejected at these timestamps (ms)').toEqual([]);
    expect(replay(frames).filter(({ identity }) => !identity.accept).map(({ t }) => t), 'body tracker rejected at these timestamps (ms)').toEqual([]);
  });

  it('10. rejects a sudden replacement and preserves the pelvis on rejected frames', () => {
    const frames = replacementFrames(REPLACEMENT, WARMUP_MS + 200);
    const gate = new IdentityGate();
    const decisions = frames.map(frame => ({ t: frame.timestamp, ...gate.update(frame) })).filter(({ t }) => t > WARMUP_MS);
    expect.soft(decisions.filter(({ accept, reason }) => accept || (reason !== 'jump' && reason !== 'scale'))).toEqual([]);
    const states = replay(frames);
    const before = states.find(({ t }) => t === WARMUP_MS)?.root;
    if (!before) throw new Error('Missing pelvis immediately before the replacement');
    for (const state of states.filter(({ t }) => t > WARMUP_MS)) {
      expect.soft(state.identity.accept, `body tracker accepted the replacement at ${state.t} ms`).toBe(false);
      expect.soft(state.root?.pelvis, `pelvis at ${state.t} ms`).toEqual(before.pelvis);
    }
  });

  it('11. requires explicit confirmation before accepting a persistent replacement', () => {
    for (const [label, person] of [['replacement', REPLACEMENT], ['shorter, farther replacement', SHORTER_REPLACEMENT]] as const) {
      const frames = replacementFrames(person, CONFIRM_MS + 100);
      const gate = new IdentityGate();
      const decisions = frames.map(frame => {
        if (frame.timestamp === CONFIRM_MS) gate.confirm();
        return { t: frame.timestamp, ...gate.update(frame) };
      });
      const preConfirm = decisions.filter(({ t }) => t > WARMUP_MS && t < CONFIRM_MS);
      const prompt = preConfirm.find(({ state }) => state === 'confirm');
      const firstAccepted = preConfirm.find(({ accept }) => accept);
      const late = preConfirm.find(({ t }) => t >= WARMUP_MS + FRAME_MS + 1100);
      expect.soft(late?.state, `${label}: state at ${late?.t} ms, first confirmation prompt at ${prompt?.t} ms`).toBe('confirm');
      expect.soft(firstAccepted, `${label}: first acceptance before explicit confirmation (${CONFIRM_MS} ms)`).toBeUndefined();
      const after = decisions.filter(({ t }) => t >= CONFIRM_MS);
      expect.soft(after.filter(({ accept, state }) => !accept || state !== 'locked'), `${label}: frames after confirm()`).toEqual([]);
    }
  });

  it('12. reacquires the original player after a 500 ms absence without confirmation', () => {
    const frames = returnAfterAbsence();
    const gate = new IdentityGate();
    const decisions = frames.map(frame => gate.update(frame));
    const body = replay(frames).map(({ identity }) => identity);
    for (const trace of [decisions, body]) {
      expect.soft(trace.filter(({ accept }, i) => frames[i].timestamp > WARMUP_MS && frames[i].timestamp < RETURN_MS && accept)).toEqual([]);
      expect.soft(trace[trace.length - 1]).toMatchObject({ accept: true, state: 'locked' });
    }
  });

  it('13. rejects empty landmark arrays before and after locking without throwing', () => {
    const frames = emptyAroundLock();
    const gate = new IdentityGate();
    const decisions = frames.map(frame => gate.update(frame));
    const body = replay(frames).map(({ identity }) => identity);
    for (const trace of [decisions, body]) {
      expect.soft(trace[0]).toEqual({ accept: false, state: 'searching', reason: 'absent' });
      expect.soft(trace[trace.length - 1]).toEqual({ accept: false, state: 'locked', reason: 'absent' });
    }
  });
});

function scenarios(): { name: string; frames: PoseFrame[]; confirmAt?: number }[] {
  return [
    { name: 'noisy stance', frames: noisyStanding() },
    { name: 'step', frames: step() },
    { name: 'hysteresis', frames: hysteresis() },
    { name: 'crouch', frames: crouch() },
    { name: 'turn', frames: turn() },
    { name: 'hidden ankle', frames: hideAnkle() },
    { name: 'walk', frames: walk() },
    { name: 'replacement', frames: replacementFrames(REPLACEMENT, CONFIRM_MS + 100), confirmAt: CONFIRM_MS },
    { name: 'shorter replacement', frames: replacementFrames(SHORTER_REPLACEMENT, CONFIRM_MS + 100), confirmAt: CONFIRM_MS },
    { name: 'return from absence', frames: returnAfterAbsence() },
    { name: 'empty frame', frames: emptyAroundLock() },
  ];
}

it('replays the same input to deeply equal BodyStates in fresh trackers', () => {
  vi.useFakeTimers({ toFake: ['performance'] });
  try {
    for (const { name, frames, confirmAt } of scenarios()) {
      expect.soft(replay(frames, confirmAt), name).toEqual(replay(frames, confirmAt));
    }
  } finally {
    vi.useRealTimers();
  }
});

it('keeps every numeric BodyState field finite across all scenarios', () => {
  const nonFinite: string[] = [];
  function visit(value: unknown, path: string): void {
    if (typeof value === 'number' && !Number.isFinite(value)) nonFinite.push(`${path} = ${value}`);
    if (value !== null && typeof value === 'object') {
      for (const [key, entry] of Object.entries(value)) visit(entry, `${path}.${key}`);
    }
  }
  for (const { name, frames, confirmAt } of scenarios()) {
    for (const state of replay(frames, confirmAt)) visit(state, `${name} at ${state.t} ms`);
  }
  expect(nonFinite).toEqual([]);
});
