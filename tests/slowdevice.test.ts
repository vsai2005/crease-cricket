import { afterEach, describe, expect, it, vi } from 'vitest';
import { MotionController } from '../packages/motion/index.ts';
import type { MotionStatus, PoseFrame } from '../packages/motion-sdk/index.ts';
import { createPoseEngine } from '../packages/pose-engine/index.ts';

// When a worker is reused, MotionController may still reference another
// file's pose engine. Load it against this file's generated wrist sequence.
vi.hoisted(() => { vi.resetModules(); });
vi.mock('../packages/pose-engine/index.ts', () => ({ createPoseEngine: vi.fn(), createMainEngine: vi.fn() }));

function rng(seed: number) { let s = seed >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32) * 2 - 1; }

/** Player holding a batting stance (hands together at waist) with real-webcam-like landmark jitter. */
function stance(timestamp: number, rand: () => number, wx = 0, wy = 0, wv = 0.93): PoseFrame {
  const l = new Float32Array(33 * 4), j = 0.006;
  const set = (i: number, x: number, y: number, v = 0.93) => l.set([x + rand() * j, y + rand() * j, 0, v], i * 4);
  set(11, 0.6, 0.32); set(12, 0.4, 0.32); set(15, 0.505 + wx, 0.58 + wy, wv); set(16, 0.495 + wx, 0.58 + wy, wv);
  set(23, 0.57, 0.62); set(24, 0.43, 0.62); set(27, 0.57, 0.92); set(28, 0.43, 0.92);
  return { timestamp, aspectRatio: 4 / 3, capabilities: { image2D: true, estimatedDepth: true }, landmarks: l };
}

afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

describe('slow device end to end (MotionController)', () => {
  it.each([[250, 150], [400, 120], [120, 250]])('calibrates and reaches ready with %i ms between poses and %i ms camera delay, with landmark jitter', async (interval, delay) => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'performance'] });
    const track = Object.assign(new EventTarget(), { stop: vi.fn() });
    const stream = { getTracks: () => [track], getVideoTracks: () => [track] };
    vi.stubGlobal('navigator', { mediaDevices: { getUserMedia: vi.fn(async () => stream) } });
    vi.stubGlobal('window', new EventTarget());
    vi.stubGlobal('document', Object.assign(new EventTarget(), { visibilityState: 'visible' }));
    let nextFrame: VideoFrameRequestCallback | undefined;
    const video = { srcObject: null, play: vi.fn(async () => undefined), pause: vi.fn(), readyState: 2,
      requestVideoFrameCallback: (cb: VideoFrameRequestCallback) => { nextFrame = cb; return 1; }, cancelVideoFrameCallback: vi.fn() };
    const rand = rng(9);
    vi.mocked(createPoseEngine).mockResolvedValue({ backend: 'worker', close: vi.fn(),
      infer: async (_, time) => ({ frame: stance(time, rand), inferenceMs: 120 }) });
    const states: MotionStatus['state'][] = [];
    const controller = new MotionController({ onSwing: vi.fn(), onStatus: (s) => states.push(s.state) });
    await controller.start(video as unknown as HTMLVideoElement, { handedness: 'right', mode: 'compact' });
    let mediaTime = 0, readyAt = -1;
    for (let i = 0; i * interval < 15000 && readyAt < 0; i++) { // 15 s calibration budget
      await vi.advanceTimersByTimeAsync(interval);
      const now = performance.now();
      nextFrame!(now, { mediaTime: ++mediaTime, captureTime: now - delay } as VideoFrameCallbackMetadata);
      await vi.advanceTimersByTimeAsync(0);
      if (states.at(-1) === 'ready') readyAt = (i + 1) * interval;
    }
    console.log(`interval ${interval} ms, delay ${delay} ms: ready after ${readyAt} ms; states ${states.filter((s, i) => s !== states[i - 1]).join('>')}`);
    expect(readyAt).toBeGreaterThan(0);
    expect(readyAt).toBeLessThan(15000);
    controller.stop();
  });

  async function readyController(interval: number) {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'performance'] });
    const track = Object.assign(new EventTarget(), { stop: vi.fn() });
    const stream = { getTracks: () => [track], getVideoTracks: () => [track] };
    vi.stubGlobal('navigator', { mediaDevices: { getUserMedia: vi.fn(async () => stream) } });
    vi.stubGlobal('window', new EventTarget());
    vi.stubGlobal('document', Object.assign(new EventTarget(), { visibilityState: 'visible' }));
    let nextFrame: VideoFrameRequestCallback | undefined;
    const video = { srcObject: null, play: vi.fn(async () => undefined), pause: vi.fn(), readyState: 2,
      requestVideoFrameCallback: (cb: VideoFrameRequestCallback) => { nextFrame = cb; return 1; }, cancelVideoFrameCallback: vi.fn() };
    const rand = rng(5);
    const wrist = { x: 0, y: 0, v: 0.93 };
    vi.mocked(createPoseEngine).mockResolvedValue({ backend: 'worker', close: vi.fn(),
      infer: async (_, time) => ({ frame: stance(time, rand, wrist.x, wrist.y, wrist.v), inferenceMs: 60 }) });
    const states: MotionStatus['state'][] = [];
    const swings: unknown[] = [];
    const controller = new MotionController({ onSwing: (e) => swings.push(e), onStatus: (s) => states.push(s.state) });
    await controller.start(video as unknown as HTMLVideoElement, { handedness: 'right', mode: 'compact' });
    let mediaTime = 0;
    const step = async (x = 0, y = 0, v = 0.93) => {
      Object.assign(wrist, { x, y, v });
      await vi.advanceTimersByTimeAsync(interval);
      const now = performance.now();
      nextFrame!(now, { mediaTime: ++mediaTime, captureTime: now - 80 } as VideoFrameCallbackMetadata);
      await vi.advanceTimersByTimeAsync(0);
    };
    for (let i = 0; i < 40 && states.at(-1) !== 'ready'; i++) await step();
    expect(states.at(-1)).toBe('ready');
    return { states, swings, step, controller };
  }

  it('does not drop tracking when the wrists blur for a moment during a swing', async () => {
    const { states, step, controller } = await readyController(100);
    for (const [x, y] of [[-0.01, -0.05], [-0.02, -0.11], [-0.03, -0.17], [-0.03, -0.2]]) await step(x, y);
    for (let i = 0; i < 5; i++) await step(0, 0, 0.2); // ~500 ms motion blur: wrists not detected
    for (const [x, y] of [[0.02, 0.1], [0.02, 0.12], [0, 0], [0, 0]]) await step(x, y);
    expect(states.slice(-12)).not.toContain('tracking-lost');
    controller.stop();
  });

  it('returns to ready by itself when the player comes back to the stance after a real loss (slow device)', async () => {
    const { states, step, controller } = await readyController(250);
    for (let i = 0; i < 8; i++) await step(0.3, 0.3, 0.1); // walked out / hands gone for 2 s
    expect(states.at(-1)).toBe('tracking-lost');
    let back = -1;
    for (let i = 0; i < 20 && back < 0; i++) { await step(); if (states.at(-1) === 'ready') back = (i + 1) * 250; }
    expect(back).toBeGreaterThan(0);
    expect(back).toBeLessThan(3000);
    controller.stop();
  });
});
