import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  CALIBRATION_MAX_FRAME_MOVEMENT,
  CALIBRATION_MIN_FRAMES,
  CALIBRATION_MIN_VISIBILITY,
  FrameClock,
  MotionController,
  readBody,
  StanceCalibration,
  StanceFilter,
  SwingDetector,
  type BodySample,
} from '../packages/motion/index.ts';
import {
  classifyShot,
  generateIdleTrajectory,
  generateShotTrajectory,
  SHOTS,
  type Shot,
  type SwingEvent,
  type WristPoint,
} from '../packages/cricket-motion/index.ts';
import type { Handedness, MotionStatus, MovementMode, PoseFrame } from '../packages/motion-sdk/index.ts';
import { createPoseEngine } from '../packages/pose-engine/index.ts';

// Bind MotionController to this file's pose engine even when Vitest reuses a worker.
vi.hoisted(() => { vi.resetModules(); });
vi.mock('../packages/pose-engine/index.ts', () => ({ createPoseEngine: vi.fn(), createMainEngine: vi.fn() }));

function pose(timestamp: number, wristShiftX = 0, wristShiftY = 0, hasLowerBody = true, wristConfidence = 0.9): PoseFrame {
  const landmarks = new Float32Array(33 * 4);
  landmarks.set([0.65, 0.32, 0, 0.95], 11 * 4);
  landmarks.set([0.35, 0.32, 0, 0.95], 12 * 4);
  landmarks.set([0.51 + wristShiftX, 0.53 + wristShiftY, 0, wristConfidence], 15 * 4);
  landmarks.set([0.45 + wristShiftX, 0.54 + wristShiftY, 0, wristConfidence], 16 * 4);
  if (hasLowerBody) {
    landmarks.set([0.62, 0.61, 0, 0.94], 23 * 4);
    landmarks.set([0.38, 0.61, 0, 0.94], 24 * 4);
    landmarks.set([0.61, 0.9, 0, 0.93], 27 * 4);
    landmarks.set([0.37, 0.9, 0, 0.93], 28 * 4);
  }
  return { timestamp, aspectRatio: 4 / 3, capabilities: { image2D: true, estimatedDepth: true }, landmarks };
}

function scaledPose(
  timestamp: number,
  options: {
    bodyScale: number;
    distance: number;
    bodyShiftX?: number;
    bodyShiftY?: number;
    wristShiftX?: number;
    wristShiftY?: number;
    visibility?: number;
  },
): PoseFrame {
  const aspectRatio = 4 / 3;
  const factor = options.bodyScale / options.distance;
  const visibility = options.visibility ?? 0.9;
  const bodyShiftX = options.bodyShiftX ?? 0;
  const bodyShiftY = options.bodyShiftY ?? 0;
  const wristShiftX = options.wristShiftX ?? 0;
  const wristShiftY = options.wristShiftY ?? 0;
  const landmarks = new Float32Array(33 * 4);
  const put = (id: number, dx: number, dy: number, extraX = 0, extraY = 0) => {
    landmarks.set([0.5 + dx * factor + bodyShiftX + extraX, 0.5 + dy * factor + bodyShiftY + extraY, 0, visibility], id * 4);
  };
  put(11, 0.12, -0.14);
  put(12, -0.12, -0.14);
  put(15, 0.01, 0.04, wristShiftX, wristShiftY);
  put(16, -0.04, 0.05, wristShiftX, wristShiftY);
  put(23, 0.095, 0.08);
  put(24, -0.085, 0.08);
  put(27, 0.08, 0.3);
  put(28, -0.08, 0.3);
  return { timestamp, aspectRatio, capabilities: { image2D: true, estimatedDepth: true }, landmarks };
}

function calibrate(mode: MovementMode) {
  const calibration = new StanceCalibration();
  for (let time = 0; time < 800; time += 40) calibration.push(readBody(pose(time), mode).sample);
  expect(calibration.progress).toBe(1);
  expect(calibration.quality).toBeGreaterThanOrEqual(0);
  expect(calibration.quality).toBeLessThanOrEqual(1);
  return calibration.stance!;
}

function harness(hand: Handedness, mode: MovementMode) {
  const stance = calibrate(mode);
  const filter = new StanceFilter();
  const detector = new SwingDetector(hand, mode);
  let time = 760;
  const push = (x = 0, y = 0, dt = 40, confidence = 0.9) => {
    time += dt;
    const sample = readBody(pose(time, x * (hand === 'right' ? 1 : -1), y, true, confidence), mode).sample;
    if (!sample) {
      filter.reset();
      detector.interrupt();
      return null;
    }
    return detector.push(filter.push(sample, stance));
  };
  for (let index = 0; index < 6; index++) expect(push()).toBeNull();
  expect(detector.phase).toBe('ready');
  return { push, detector };
}

const backlift = [[-0.025, -0.05], [-0.055, -0.11], [-0.1, -0.17], [-0.12, -0.24], [-0.12, -0.24]];
const downswing = [[-0.09, -0.17], [-0.04, -0.12], [0.03, -0.01], [0.15, 0.09], [0.18, 0.1]];

describe('pose input and calibration', () => {
  it('rejects stale, future, duplicate and out-of-order timestamps', () => {
    const clock = new FrameClock();
    expect(clock.accept(100, 105)).toBe(true);
    expect(clock.accept(100, 110)).toBe(false);
    expect(clock.accept(99, 111)).toBe(false);
    expect(clock.accept(110, 311)).toBe(false);
    expect(clock.accept(460, 420)).toBe(false);
    expect(clock.accept(Number.NaN, 420)).toBe(false);
    expect(clock.accept(400, 421)).toBe(true);
  });

  it('calibrates compact and full settings and requires the lower body for full movement', () => {
    expect(readBody(pose(10, 0, 0, false), 'compact').sample).not.toBeNull();
    expect(readBody(pose(10, 0, 0, false), 'full').sample).toBeNull();
    expect(readBody(pose(10, 0, 0, true, 0.3), 'compact').sample).toBeNull();
    expect(readBody(pose(10, 0.7), 'compact').sample).toBeNull();
    expect(calibrate('compact').scale).toBeGreaterThan(0);
    expect(calibrate('full').scale).toBeGreaterThan(0);
  });

  it('restarts the stable stance window after movement, confidence loss or a capture gap', () => {
    const calibration = new StanceCalibration();
    const push = (t: number, y = 0) => calibration.push(readBody(pose(t, 0, y), 'compact').sample);
    push(0);
    push(40);
    expect(calibration.progress).toBeGreaterThan(0);
    push(80, -0.18);
    expect(calibration.progress).toBe(0);
    push(120);
    push(160);
    expect(calibration.progress).toBeGreaterThan(0);
    calibration.push(null);
    expect(calibration.progress).toBe(0);
    push(200);
    push(240);
    push(600);
    expect(calibration.progress).toBe(0);
    expect(calibration.stance).toBeNull();
  });

  it.each(['compact', 'full'] as const)(
    'calibrates consistently across three body scales and two distances in %s mode',
    (mode) => {
      const bodyScales = [0.75, 1.0, 1.25];
      const distances = [1.0, 2.0];
      const stances: BodySample[] = [];
      for (const bodyScale of bodyScales) {
        for (const distance of distances) {
          const calibration = new StanceCalibration();
          for (let index = 0; index < CALIBRATION_MIN_FRAMES - 1; index++) {
            calibration.push(readBody(scaledPose(index * 40, { bodyScale, distance }), mode).sample);
            expect(calibration.stance).toBeNull();
            expect(calibration.progress).toBeLessThan(1);
            expect(calibration.quality).toBeGreaterThanOrEqual(0);
            expect(calibration.quality).toBeLessThanOrEqual(1);
          }
          calibration.push(readBody(scaledPose((CALIBRATION_MIN_FRAMES - 1) * 40, { bodyScale, distance }), mode).sample);
          expect(calibration.progress).toBe(1);
          expect(calibration.stance).not.toBeNull();
          expect(calibration.quality).toBeGreaterThan(0);
          expect(calibration.quality).toBeLessThanOrEqual(1);
          stances.push(calibration.stance!);
        }
      }
      expect(stances).toHaveLength(6);
      const baseline = stances[0];
      for (const stance of stances) {
        expect(stance.x).toBeCloseTo(baseline.x, 4);
        expect(stance.y).toBeCloseTo(baseline.y, 4);
        expect(stance.gripSpan).toBeCloseTo(baseline.gripSpan, 4);
        expect(stance.torso).toBeCloseTo(baseline.torso, 4);
      }
    },
  );

  it('requires landmark visibility of at least 0.6 and reflects visibility in quality', () => {
    const lowVisibility = new StanceCalibration();
    for (let index = 0; index < CALIBRATION_MIN_FRAMES + 5; index++) {
      lowVisibility.push(readBody(scaledPose(index * 40, { bodyScale: 1.0, distance: 1.0, visibility: CALIBRATION_MIN_VISIBILITY - 0.01 }), 'compact').sample);
    }
    expect(lowVisibility.stance).toBeNull();
    expect(lowVisibility.progress).toBe(0);
    expect(lowVisibility.quality).toBe(0);

    const thresholdVisibility = new StanceCalibration();
    const highVisibility = new StanceCalibration();
    for (let index = 0; index < CALIBRATION_MIN_FRAMES; index++) {
      thresholdVisibility.push(readBody(scaledPose(index * 40, { bodyScale: 1.0, distance: 1.0, visibility: CALIBRATION_MIN_VISIBILITY }), 'compact').sample);
      highVisibility.push(readBody(scaledPose(index * 40, { bodyScale: 1.0, distance: 1.0, visibility: 0.95 }), 'compact').sample);
    }
    expect(thresholdVisibility.stance).not.toBeNull();
    expect(highVisibility.stance).not.toBeNull();
    expect(thresholdVisibility.quality).toBeGreaterThan(0);
    expect(thresholdVisibility.quality).toBeLessThan(highVisibility.quality);
    expect(highVisibility.quality).toBeLessThanOrEqual(1);
  });

  it('rejects calibration when movement exceeds 0.04 shoulder widths between frames', () => {
    const aspectRatio = 4 / 3;
    for (const distance of [1.0, 2.0]) {
      const shoulderWidth = (0.24 / distance) * aspectRatio;
      const bodyMoving = new StanceCalibration();
      const wristMoving = new StanceCalibration();
      for (let index = 0; index < CALIBRATION_MIN_FRAMES + 5; index++) {
        const shiftX = index % 2 === 0 ? 0 : ((CALIBRATION_MAX_FRAME_MOVEMENT + 0.01) * shoulderWidth) / aspectRatio;
        bodyMoving.push(readBody(scaledPose(index * 40, { bodyScale: 1.0, distance, bodyShiftX: shiftX }), 'full').sample);
        wristMoving.push(readBody(scaledPose(index * 40, { bodyScale: 1.0, distance, wristShiftX: shiftX }), 'compact').sample);
        expect(bodyMoving.quality).toBeGreaterThanOrEqual(0);
        expect(bodyMoving.quality).toBeLessThanOrEqual(1);
        expect(wristMoving.quality).toBeGreaterThanOrEqual(0);
        expect(wristMoving.quality).toBeLessThanOrEqual(1);
      }
      expect(bodyMoving.stance).toBeNull();
      expect(bodyMoving.progress).toBe(0);
      expect(wristMoving.stance).toBeNull();
      expect(wristMoving.progress).toBe(0);
    }

    const nearShoulderWidth = 0.24 * aspectRatio;
    const slightJitter = new StanceCalibration();
    const steady = new StanceCalibration();
    for (let index = 0; index < CALIBRATION_MIN_FRAMES; index++) {
      const jitterX = index % 2 === 0 ? 0 : ((CALIBRATION_MAX_FRAME_MOVEMENT - 0.01) * nearShoulderWidth) / aspectRatio;
      slightJitter.push(readBody(scaledPose(index * 40, { bodyScale: 1.0, distance: 1.0, bodyShiftX: jitterX }), 'compact').sample);
      steady.push(readBody(scaledPose(index * 40, { bodyScale: 1.0, distance: 1.0 }), 'compact').sample);
    }
    expect(slightJitter.stance).not.toBeNull();
    expect(slightJitter.quality).toBeGreaterThan(0);
    expect(slightJitter.quality).toBeLessThan(steady.quality);
    expect(steady.quality).toBeLessThanOrEqual(1);
  });
});

describe('intentional swing detection', () => {
  it.each([['right', 'compact'], ['left', 'compact'], ['right', 'full'], ['left', 'full']] as const)(
    'emits one swing from a %s-handed %s fixture and suppresses follow-through', (hand, mode) => {
      const { push, detector } = harness(hand, mode);
      const events = [...backlift, ...downswing, ...backlift, ...downswing].map(([x, y]) => push(x, y)).filter((event) => event !== null);
      expect(events).toHaveLength(1);
      expect(events[0]).toEqual({
        timestamp: expect.any(Number),
        power: expect.any(Number),
        direction: expect.any(Number),
        shot: expect.any(String),
      });
      expect(SHOTS).toContain(events[0].shot);
      expect(events[0].timestamp).toBeGreaterThan(1100);
      expect(events[0].power).toBeGreaterThan(0);
      expect(events[0].power).toBeLessThanOrEqual(1);
      expect(events[0].direction).toBeLessThan(0);
      expect(detector.phase).toBe('follow-through');
    },
  );

  it('ignores jitter, downward-only motion and a slow return', () => {
    const { push } = harness('right', 'compact');
    const jitterAndDip = [[0.01, -0.01], [-0.015, 0.015], [0.02, -0.01], [0.03, 0.13], [0.02, 0.2], [0, 0]];
    for (const [x, y] of [...jitterAndDip, ...backlift]) expect(push(x, y)).toBeNull();
    for (let index = 1; index <= 12; index++) expect(push(-0.12 + 0.01 * index, -0.24 + 0.02 * index, 70)).toBeNull();
  });

  it.each(['low confidence', 'capture gap'] as const)('discards an incomplete swing across %s', (interruption) => {
    const { push, detector } = harness('right', 'compact');
    for (const [x, y] of backlift) expect(push(x, y)).toBeNull();
    expect(detector.phase).toBe('backlift');
    if (interruption === 'low confidence') expect(push(-0.12, -0.24, 40, 0.1)).toBeNull();
    else expect(push(-0.12, -0.24, 300)).toBeNull();
    for (const [x, y] of downswing) expect(push(x, y)).toBeNull();
  });

  it('ignores repeated detector timestamps and rearms after returning to the calibrated stance', () => {
    const { push } = harness('right', 'compact');
    const first = [...backlift, ...downswing].map(([x, y]) => push(x, y)).find(Boolean);
    expect(first).toBeDefined();
    expect(push(-0.25, -0.4, 0)).toBeNull();
    for (let index = 0; index < 25; index++) expect(push()).toBeNull();
    const second = [...backlift, ...downswing].map(([x, y]) => push(x, y)).find(Boolean);
    expect(second?.timestamp).toBeGreaterThan(first!.timestamp + 650);
  });
});

function runTrajectory(points: ReadonlyArray<WristPoint>, handedness: Handedness, mode: MovementMode) {
  const stance = calibrate(mode);
  const filter = new StanceFilter();
  const detector = new SwingDetector(handedness, mode);
  let time = 760;
  const push = (x = 0, y = 0, dt = 40) => {
    time += dt;
    const sample = readBody(pose(time, -x * 0.3, y * 0.4), mode).sample;
    expect(sample).not.toBeNull();
    return detector.push(filter.push(sample!, stance));
  };
  for (let index = 0; index < 6; index++) expect(push()).toBeNull();
  expect(detector.phase).toBe('ready');
  const events: SwingEvent[] = [];
  for (let index = 0; index < points.length; index++) {
    const dt = index === 0 ? 40 : points[index].timestamp - points[index - 1].timestamp;
    const event = push(points[index].x, points[index].y, dt);
    if (event) events.push(event);
  }
  return events;
}

describe('six-shot classification', () => {
  it('classifies at least 95 percent of 480 noisy synthetic trajectories across all six shots and both hands', () => {
    const samplesPerGroup = 40;
    let total = 0;
    let correct = 0;
    for (const handedness of ['right', 'left'] as const) {
      for (const shot of SHOTS) {
        let groupCorrect = 0;
        for (let sampleIndex = 0; sampleIndex < samplesPerGroup; sampleIndex++) {
          const seed = (SHOTS.indexOf(shot) + 1) * 1000 + (handedness === 'right' ? 100 : 500) + sampleIndex;
          const trajectory = generateShotTrajectory(shot, handedness, seed, { noise: 0.05 });
          const events = runTrajectory(trajectory, handedness, 'compact');
          total++;
          if (events.length === 1 && events[0].shot === shot) {
            correct++;
            groupCorrect++;
          }
        }
        expect(groupCorrect / samplesPerGroup).toBeGreaterThanOrEqual(0.9);
      }
    }
    expect(total).toBe(480);
    expect(correct / total).toBeGreaterThanOrEqual(0.95);
  });

  it('supports full-body mode and mirrors classification rules for left-handed players', () => {
    for (const handedness of ['right', 'left'] as const) {
      for (const shot of SHOTS) {
        const trajectory = generateShotTrajectory(shot, handedness, 700 + SHOTS.indexOf(shot), { noise: 0.05 });
        const events = runTrajectory(trajectory, handedness, 'full');
        expect(events).toHaveLength(1);
        expect(events[0].shot).toBe(shot);
      }
    }

    const rightCover = generateShotTrajectory('cover', 'right', 901, { noise: 0.05 });
    const unmirroredOnLeft = runTrajectory(rightCover, 'left', 'compact');
    expect(unmirroredOnLeft).toHaveLength(1);
    expect(unmirroredOnLeft[0].shot).not.toBe('cover');

    const leftCover = generateShotTrajectory('cover', 'left', 901, { noise: 0.05 });
    const mirroredOnLeft = runTrajectory(leftCover, 'left', 'compact');
    expect(mirroredOnLeft).toHaveLength(1);
    expect(mirroredOnLeft[0].shot).toBe('cover');
  });

  it('produces zero swings across 300 frames of idle jitter for both hands and modes', () => {
    for (const handedness of ['right', 'left'] as const) {
      for (const mode of ['compact', 'full'] as const) {
        const idle = generateIdleTrajectory(300, handedness === 'right' ? 17 : 31, { noise: 0.05 });
        const events = runTrajectory(idle, handedness, mode);
        expect(events).toHaveLength(0);
      }
    }
  });

  it('maps representative wrist-path features to all six cricket shots', () => {
    const cases: Array<{ features: Parameters<typeof classifyShot>[0]; expected: Shot }> = [
      { features: { horizontalDirection: 0.02, verticalDirection: 0.8, peakSpeed: 6.0 }, expected: 'straight' },
      { features: { horizontalDirection: 0.75, verticalDirection: 0.4, peakSpeed: 6.2 }, expected: 'cover' },
      { features: { horizontalDirection: -0.75, verticalDirection: -0.25, peakSpeed: 6.4 }, expected: 'pull' },
      { features: { horizontalDirection: -0.75, verticalDirection: 0.65, peakSpeed: 5.8 }, expected: 'sweep' },
      { features: { horizontalDirection: 0.05, verticalDirection: 0.75, peakSpeed: 2.7 }, expected: 'defend' },
      { features: { horizontalDirection: 0.0, verticalDirection: -0.85, peakSpeed: 7.1 }, expected: 'loft' },
    ];
    for (const { features, expected } of cases) {
      expect(classifyShot(features)).toBe(expected);
    }
  });
});

describe('camera lifecycle', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it('waits for explicit start and releases every track if permission resolves after stop', async () => {
    let grant: (stream: MediaStream) => void = () => undefined;
    const getUserMedia = vi.fn(() => new Promise<MediaStream>((resolve) => { grant = resolve; }));
    vi.stubGlobal('navigator', { mediaDevices: { getUserMedia } });
    vi.stubGlobal('window', new EventTarget());
    vi.stubGlobal('document', new EventTarget());
    const status = vi.fn<(value: MotionStatus) => void>();
    const controller = new MotionController({ onStatus: status, onSwing: vi.fn() });
    expect(getUserMedia).not.toHaveBeenCalled();
    const start = controller.start({} as HTMLVideoElement, { mode: 'compact', handedness: 'right' });
    expect(getUserMedia).toHaveBeenCalledOnce();
    controller.stop();
    const tracks = [{ stop: vi.fn() }, { stop: vi.fn() }];
    grant({ getTracks: () => tracks } as unknown as MediaStream);
    await start;
    expect(tracks.every((track) => track.stop.mock.calls.length === 1)).toBe(true);
    expect(status.mock.calls.map(([value]) => value.state)).toEqual(['requesting', 'stopped']);
  });

  it('reports permission denial without emitting a swing', async () => {
    const getUserMedia = vi.fn(async () => { throw new DOMException('blocked', 'NotAllowedError'); });
    vi.stubGlobal('navigator', { mediaDevices: { getUserMedia } });
    vi.stubGlobal('window', new EventTarget());
    vi.stubGlobal('document', new EventTarget());
    const status = vi.fn();
    const swing = vi.fn();
    const controller = new MotionController({ onStatus: status, onSwing: swing });
    await controller.start({} as HTMLVideoElement, { mode: 'compact', handedness: 'right', deviceId: 'camera' });
    expect(getUserMedia).toHaveBeenCalledWith(expect.objectContaining({ audio: false, video: expect.objectContaining({ deviceId: { exact: 'camera' } }) }));
    expect(status).toHaveBeenLastCalledWith(expect.objectContaining({ state: 'error', message: expect.stringContaining('denied') }));
    expect(swing).not.toHaveBeenCalled();
  });

  it('keeps the cause of a pose model load failure and releases the camera', async () => {
    const track = { stop: vi.fn() };
    const stream = { getTracks: () => [track], getVideoTracks: () => [] };
    vi.stubGlobal('navigator', { mediaDevices: { getUserMedia: vi.fn(async () => stream) } });
    vi.stubGlobal('window', new EventTarget());
    vi.stubGlobal('document', new EventTarget());
    const video = { srcObject: null, play: vi.fn(async () => undefined), pause: vi.fn() };
    const failure = new Error(`WASM file missing at http://localhost/wasm/vision.wasm or C:\\models\\pose.task ${'x'.repeat(120)}`);
    failure.name = 'LoadError';
    vi.mocked(createPoseEngine).mockRejectedValueOnce(failure);
    const status = vi.fn<(value: MotionStatus) => void>();
    const controller = new MotionController({ onStatus: status, onSwing: vi.fn() });
    await controller.start(video as unknown as HTMLVideoElement, { handedness: 'right', mode: 'compact' });
    const last = status.mock.calls.at(-1)![0];
    const cause = last.message.split(' Cause: ')[1] ?? '';
    expect(last.state).toBe('error');
    expect(last.message).toContain('The local pose model could not load. Reload the page and check that the local model and WASM files are available.');
    expect(last.message).toContain('Cause: LoadError: WASM file missing');
    expect(cause.length).toBeGreaterThan(0);
    expect(cause.length).toBeLessThanOrEqual(120);
    expect(last.message).not.toContain('http');
    expect(last.message).not.toContain('/wasm');
    expect(last.message).not.toContain('C:\\');
    expect(last.message).not.toContain('pose.task');
    expect(track.stop).toHaveBeenCalledOnce();
    expect(video.pause).toHaveBeenCalledOnce();
    expect(video.srcObject).toBeNull();
  });

  it('requires fresh stance after prolonged tracking loss and releases the stream on disconnect', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'performance'] });
    const track = Object.assign(new EventTarget(), { stop: vi.fn() });
    const stream = { getTracks: () => [track], getVideoTracks: () => [track] };
    vi.stubGlobal('navigator', { mediaDevices: { getUserMedia: vi.fn(async () => stream) } });
    vi.stubGlobal('window', new EventTarget());
    vi.stubGlobal('document', Object.assign(new EventTarget(), { visibilityState: 'visible' }));
    let nextFrame: VideoFrameRequestCallback | undefined;
    const video = {
      srcObject: null, play: vi.fn(async () => undefined), pause: vi.fn(), readyState: 2,
      requestVideoFrameCallback: (callback: VideoFrameRequestCallback) => { nextFrame = callback; return 1; },
      cancelVideoFrameCallback: vi.fn(),
    };
    let wrists: [number, number, number] = [0, 0, 0.9];
    const close = vi.fn();
    vi.mocked(createPoseEngine).mockResolvedValue({ backend: 'worker', close,
      infer: async (_, time) => ({ frame: pose(time, wrists[0], wrists[1], true, wrists[2]), inferenceMs: 1 }),
    });
    const states: MotionStatus['state'][] = [];
    const swing = vi.fn();
    const controller = new MotionController({ onSwing: swing, onStatus: (status) => states.push(status.state) });
    let mediaTime = 0;
    const feed = async (frames: number) => {
      for (let index = 0; index < frames; index++) {
        await vi.advanceTimersByTimeAsync(40);
        nextFrame!(performance.now(), { mediaTime: ++mediaTime } as VideoFrameCallbackMetadata);
        await vi.advanceTimersByTimeAsync(0);
      }
    };

    await controller.start(video as unknown as HTMLVideoElement, { handedness: 'right', mode: 'compact' });
    await feed(25);
    expect(states.at(-1)).toBe('ready');
    expect(controller.calibrationQuality).toBeGreaterThan(0);
    expect(controller.calibrationQuality).toBeLessThanOrEqual(1);
    wrists = [0, 0, 0.1];
    await feed(11);
    expect(states.at(-1)).toBe('tracking-lost');
    wrists = [-0.12, -0.24, 0.9];
    await feed(10);
    expect(states.at(-1)).toBe('tracking-lost');
    wrists = [0, 0, 0.9];
    await feed(10);
    expect(states.at(-1)).toBe('ready');
    expect(swing).not.toHaveBeenCalled();
    track.dispatchEvent(new Event('ended'));
    expect(states.at(-1)).toBe('error');
    expect(controller.calibrationQuality).toBe(0);
    expect(track.stop).toHaveBeenCalledOnce();
    expect(close).toHaveBeenCalledOnce();
    expect(video.srcObject).toBeNull();
  });
});
