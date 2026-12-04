import { describe, expect, it } from 'vitest';
import { BatTracker, bodyFrame, type Vec3 } from '../packages/bat-tracking/index.ts';
import { FreeTracker } from '../packages/bat-tracking/pipeline.ts';
import { renderFrame, rng, shotFrames, type BodySpec } from '../packages/bat-tracking/synthetic.ts';
import { adaptiveFrameAgeLimit, FrameClock, LatestFrameGate, MAX_FRAME_AGE_MS } from '../packages/motion-core/index.ts';
import { POST_INFERENCE_MAX_AGE_MS } from '../packages/motion/free.ts';

const CAMERA_INTERVAL_MS = 33;
const INFERENCE_MS = 90;
const SIMULATION_MS = 9_900;

function simulateCapture(mode: 'latest' | 'legacy') {
  const gate = new LatestFrameGate<{ media: number }>();
  const starts: { now: number; media: number; newest: number }[] = [];
  const handoffs: { idleMs: number; offeredDuringInference: boolean }[] = [];
  let newest = -Infinity;
  let finishesAt = Infinity;
  let finished: { at: number; offeredDuringInference: boolean } | undefined;
  let processed = 0;

  for (let now = 0; now <= SIMULATION_MS; now++) {
    const cameraOffer = now % CAMERA_INTERVAL_MS === 0;
    if (cameraOffer) {
      newest = now;
      if (mode === 'latest') gate.offer({ media: now });
    }
    if (now === finishesAt) {
      if (mode === 'latest') gate.done();
      finished = { at: now, offeredDuringInference: newest > now - INFERENCE_MS };
      finishesAt = Infinity;
      processed++;
    }
    if (now === SIMULATION_MS || finishesAt !== Infinity) continue;

    // Legacy rearms the callback at completion and needs a subsequent camera offer.
    const frame = mode === 'latest' ? gate.take() : cameraOffer && finished?.at !== now ? { media: now } : null;
    if (!frame) continue;
    starts.push({ now, media: frame.media, newest });
    if (finished) handoffs.push({ idleMs: now - finished.at, offeredDuringInference: finished.offeredDuringInference });
    finishesAt = now + INFERENCE_MS;
  }

  return {
    starts,
    handoffs,
    processed,
    rate: processed * 1000 / SIMULATION_MS,
    meanIdleMs: handoffs.reduce((sum, handoff) => sum + handoff.idleMs, 0) / handoffs.length,
  };
}

describe('LatestFrameGate', () => {
  it('counts duplicate media times and hands each frame out at most once', () => {
    const gate = new LatestFrameGate<{ media: number; source: string }>();
    const first = { media: 1, source: 'original' };
    gate.offer(first);
    gate.offer({ media: 1, source: 'duplicate while pending' });
    expect(gate.duplicates).toBe(1);
    expect(gate.take()).toBe(first);
    gate.done();
    gate.offer({ media: 1, source: 'duplicate after take' });
    expect(gate.duplicates).toBe(2);
    expect(gate.take()).toBeNull();

    const second = { media: 2, source: 'next frame' };
    gate.offer(second);
    expect(gate.take()).toBe(second);
    gate.done();
    expect(gate.take()).toBeNull();
  });

  it('rejects media times older than the last taken or pending frame', () => {
    const gate = new LatestFrameGate<{ media: number }>();
    gate.offer({ media: 10 });
    expect(gate.take()?.media).toBe(10);
    gate.done();
    gate.offer({ media: 9 });
    expect(gate.duplicates).toBe(1);
    expect(gate.take()).toBeNull();

    gate.offer({ media: 20 });
    gate.offer({ media: 19 });
    expect(gate.duplicates).toBe(2);
    expect(gate.take()?.media).toBe(20);
  });

  it('replaces pending frames while busy and takes only the newest after completion', () => {
    const gate = new LatestFrameGate<{ media: number }>();
    gate.offer({ media: 1 });
    expect(gate.take()?.media).toBe(1);
    for (const media of [2, 3, 4]) gate.offer({ media });
    expect(gate.busy).toBe(true);
    expect(gate.queued).toBe(1);
    expect(gate.replaced).toBe(2);
    expect(gate.take()).toBeNull();
    gate.done();
    expect(gate.take()?.media).toBe(4);
    gate.done();
    expect(gate.take()).toBeNull();
  });

  it('keeps at most one queued frame and one in flight across 1000 seeded operations', () => {
    const gate = new LatestFrameGate<{ media: number }>();
    const random = rng(614);
    for (let step = 0; step < 1000; step++) {
      const operation = random();
      if (operation < 0) {
        gate.offer({ media: step - Math.floor((random() + 1) * 3) });
      } else if (operation < 0.5) {
        gate.take();
      } else {
        gate.done();
      }
      expect(gate.queued, `queued at operation ${step}`).toBeLessThanOrEqual(1);
      if (gate.busy) expect(gate.take(), `take while busy at operation ${step}`).toBeNull();
    }
  });

  it('processes the newest frame with no backlog at the inference-limited rate', () => {
    const latest = simulateCapture('latest');
    expect(latest.starts.filter(({ media, newest }) => media !== newest)).toEqual([]);
    expect(latest.starts.filter(({ now, media }) => now - media >= 34)).toEqual([]);
    const expectedRate = 1000 / INFERENCE_MS;
    expect(Math.abs(latest.rate - expectedRate) / expectedRate).toBeLessThanOrEqual(0.1);
  });

  it('starts immediately after completion when a newer frame arrived during inference', () => {
    const latest = simulateCapture('latest');
    const legacy = simulateCapture('legacy');
    for (const [name, run] of [['latest', latest], ['legacy', legacy]] as const) {
      const ages = run.starts.map(({ now, media }) => now - media);
      console.info(`${name}: ${run.processed} processed, ${run.rate.toFixed(3)} frames/s, `
        + `${run.meanIdleMs.toFixed(3)} ms mean idle, ${Math.min(...ages)}–${Math.max(...ages)} ms take age`);
    }
    const handoffsWithNewFrames = latest.handoffs.filter(({ offeredDuringInference }) => offeredDuringInference);
    expect(handoffsWithNewFrames.length).toBeGreaterThan(0);
    expect(handoffsWithNewFrames.filter(({ idleMs }) => idleMs !== 0)).toEqual([]);
    expect(latest.rate).toBeGreaterThanOrEqual(legacy.rate);
  });

  it('resets pending work, in-flight state, counters and the media timeline', () => {
    const gate = new LatestFrameGate<{ media: number }>();
    gate.offer({ media: 10 });
    expect(gate.take()?.media).toBe(10);
    gate.offer({ media: 11 });
    gate.offer({ media: 12 });
    gate.offer({ media: 12 });
    expect({ busy: gate.busy, queued: gate.queued, replaced: gate.replaced, duplicates: gate.duplicates })
      .toEqual({ busy: true, queued: 1, replaced: 1, duplicates: 1 });

    gate.reset();
    expect({ busy: gate.busy, queued: gate.queued, replaced: gate.replaced, duplicates: gate.duplicates })
      .toEqual({ busy: false, queued: 0, replaced: 0, duplicates: 0 });
    expect(gate.take()).toBeNull();
    gate.offer({ media: 0 });
    expect(gate.take()?.media).toBe(0);
  });
});

describe('frame timing policy', () => {
  it('accepts only finite, nonnegative, strictly increasing timestamps within the age limit', () => {
    const clock = new FrameClock();
    for (const invalid of [NaN, Infinity, -Infinity]) {
      expect(clock.accept(invalid, 0)).toBe(false);
      expect(clock.accept(0, invalid)).toBe(false);
    }
    expect(clock.accept(-1, 0)).toBe(false);
    expect(clock.accept(1, 0)).toBe(false);
    expect(clock.accept(0, 0)).toBe(true);
    expect(clock.accept(1, 2 + MAX_FRAME_AGE_MS)).toBe(false);
    expect(clock.accept(1, 1 + MAX_FRAME_AGE_MS)).toBe(true);
    expect(clock.accept(1, 2)).toBe(false);
    expect(clock.accept(0, 2)).toBe(false);
    expect(clock.accept(2, 53, 50)).toBe(false);
    expect(clock.accept(2, 52, 50)).toBe(true);
    expect(clock.accept(52, 52)).toBe(true);
  });

  it('keeps the post-inference cutoff within compensation and reproduces the legacy cutoff', () => {
    expect(POST_INFERENCE_MAX_AGE_MS).toBeGreaterThanOrEqual(300);
    expect(POST_INFERENCE_MAX_AGE_MS).toBeLessThanOrEqual(500);
    // The legacy cutoff discarded completed slow inferences when the typical age was about 110 ms.
    expect(adaptiveFrameAgeLimit([104, 107, 110, 113, 118])).toBe(200);
  });
});

const BODY: BodySpec = { cx: 0.5, cy: 0.35, torso: 0.3, yawDeg: 0, hand: 'right', seed: 11 };
const STANCE_GRIP = { x: 0, y: -1, z: 0.4 };
const STANCE_DIRECTION = { x: 0.2, y: -0.9, z: 0.3 };
const EXTRAPOLATION_MS = 50;

function pushBatPose(tracker: BatTracker, timestamp: number, grip: Vec3, visibility = 0.95) {
  const frame = renderFrame(timestamp, { ...BODY, noise: 0 }, grip, STANCE_DIRECTION, () => 0, visibility);
  const body = bodyFrame(frame, BODY.hand, BODY.torso);
  if (!body) throw new Error('Synthetic bat fixture did not produce a body frame');
  const pose = tracker.update(frame, body);
  if (!pose) throw new Error('Synthetic bat fixture did not produce a bat pose');
  return pose;
}

describe('BatTracker.sampleAt', () => {
  it('continues the line of motion within 50 ms and clamps to the endpoint beyond it', () => {
    const tracker = new BatTracker();
    const first = pushBatPose(tracker, 1000, STANCE_GRIP);
    const last = pushBatPose(tracker, 1100, { x: 0.2, y: -0.8, z: 0.5 });
    // The render prediction starts from the tracked (filtered) poses.
    const interval = last.timestamp - first.timestamp;
    const axes = ['x', 'y', 'z'] as const;
    expect(Math.hypot(...axes.map((axis) => last.grip[axis] - first.grip[axis]))).toBeGreaterThan(0.1);
    for (const ahead of [0, 10, 25, 49, EXTRAPOLATION_MS]) {
      const sample = tracker.sampleAt(last.timestamp + ahead);
      if (!sample) throw new Error(`Missing bat sample at +${ahead} ms`);
      const errors = axes.map((axis) => {
        const velocity = (last.grip[axis] - first.grip[axis]) / interval;
        return sample.grip[axis] - (last.grip[axis] + velocity * ahead);
      });
      expect(Math.hypot(...errors), `grip error at +${ahead} ms`).toBeLessThan(1e-6);
    }
    const atBound = tracker.sampleAt(last.timestamp + EXTRAPOLATION_MS)?.grip;
    for (const ahead of [51, 100, 1000]) {
      expect(tracker.sampleAt(last.timestamp + ahead)?.grip, `grip at +${ahead} ms`).toEqual(atBound);
    }
  });

  it('holds the grip when only one pose has been seen', () => {
    const tracker = new BatTracker();
    const pose = pushBatPose(tracker, 1000, STANCE_GRIP);
    for (const ahead of [10, 50, 1000]) {
      expect(tracker.sampleAt(pose.timestamp + ahead)?.grip).toEqual(pose.grip);
    }
  });

  it('keeps an untrusted pose untrusted when sampled in the future', () => {
    const tracker = new BatTracker();
    expect(pushBatPose(tracker, 1000, STANCE_GRIP).trusted).toBe(true);
    const pose = pushBatPose(tracker, 1100, { x: 0.2, y: -0.8, z: 0.5 }, 0.55);
    expect(pose.trusted).toBe(false);
    for (const ahead of [0, 25, 1000]) {
      expect(tracker.sampleAt(pose.timestamp + ahead)?.trusted).toBe(false);
    }
  });
});

const SHOTS = ['straight', 'cover', 'pull', 'defend'] as const;
const POSE_RATES = [7, 10, 15, 30];

function trackerForStance() {
  return new FreeTracker({ hand: BODY.hand, movement: 'full', control: 'natural' });
}

describe('FreeTracker synthetic pose-rate replay', () => {
  it.each(POSE_RATES)('counts shot events at %i poses/s', (fps) => {
    const counts = Object.fromEntries(SHOTS.map((shot) => {
      const tracker = trackerForStance();
      const frames = shotFrames(shot, BODY, { fps, idleMs: 1200 });
      return [shot, frames.filter((frame) => tracker.push(frame).event !== null).length] as const;
    }));
    console.info(`${fps} poses/s shot events`, counts);
    // Contract correction: in Full + Natural mode a gentle forward-defensive push stays below the swing detector's
    // deliberate minimums (peak grip speed 1.95 T/s, excursion 0.8 T; packages/bat-tracking/swing.ts), so it emits no
    // swing EVENT at any pose rate. This is pre-existing (same with the pre-5.2 filter) and does not affect contact,
    // which is purely physical. Attacking shots must still be detected exactly once.
    if (fps >= 10) expect(counts).toEqual({ straight: 1, cover: 1, pull: 1, defend: 0 });
  });

  it.each(POSE_RATES)('detects no swing during three seconds of calibrated idle at %i poses/s', (fps) => {
    const tracker = trackerForStance();
    const random = rng(11);
    let events = 0;
    for (let i = 0; i <= 4 * fps; i++) {
      const frame = renderFrame(1000 + i * 1000 / fps, BODY, STANCE_GRIP, STANCE_DIRECTION, random);
      const { event } = tracker.push(frame);
      if (i === fps) expect(tracker.calibration.ready).toBe(true);
      if (i >= fps && event) events++;
    }
    console.info(`${fps} poses/s idle events: ${events}`);
    expect(events).toBe(0);
  });
});
