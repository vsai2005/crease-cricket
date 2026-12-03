import { afterEach, describe, expect, it, vi } from 'vitest';
import { MotionController } from '../packages/motion/index.ts';
import type { MotionStatus, PoseFrame } from '../packages/motion-sdk/index.ts';
import { createPoseEngine } from '../packages/pose-engine/index.ts';

vi.mock('../packages/pose-engine/index.ts', () => ({ createPoseEngine: vi.fn(), createMainEngine: vi.fn() }));

function rng(seed: number) { let s = seed >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32) * 2 - 1; }

/** Player holding a batting stance (hands together at waist) with real-webcam-like landmark jitter. */
function stance(timestamp: number, rand: () => number): PoseFrame {
  const l = new Float32Array(33 * 4), j = 0.006;
  const set = (i: number, x: number, y: number, v = 0.93) => l.set([x + rand() * j, y + rand() * j, 0, v], i * 4);
  set(11, 0.6, 0.32); set(12, 0.4, 0.32); set(15, 0.505, 0.58); set(16, 0.495, 0.58);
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
});
