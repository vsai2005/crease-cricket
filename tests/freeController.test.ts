import { afterEach, describe, expect, it, vi } from 'vitest';
import { FreeMotionController } from '../packages/motion/free.ts';
import { idleFrames, shotFrames, type BodySpec } from '../packages/bat-tracking/synthetic.ts';
import type { MotionState, PoseFrame } from '../packages/motion-sdk/index.ts';
import { createPoseEngine } from '../packages/pose-engine/index.ts';

vi.mock('../packages/pose-engine/index.ts', () => ({ createPoseEngine: vi.fn(), createMainEngine: vi.fn() }));
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

const spec: BodySpec = { cx: 0.45, cy: 0.35, torso: 0.28, yawDeg: 60, hand: 'right', seed: 2 };

async function harness(script: PoseFrame[], interval = 66) {
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'performance'] });
  const track = Object.assign(new EventTarget(), { stop: vi.fn() });
  const stream = { getTracks: () => [track], getVideoTracks: () => [track] };
  vi.stubGlobal('navigator', { mediaDevices: { getUserMedia: vi.fn(async () => stream) } });
  vi.stubGlobal('window', new EventTarget());
  vi.stubGlobal('document', Object.assign(new EventTarget(), { visibilityState: 'visible' }));
  let next: VideoFrameRequestCallback | undefined;
  const video = { srcObject: null, play: vi.fn(async () => undefined), pause: vi.fn(), readyState: 2,
    requestVideoFrameCallback: (cb: VideoFrameRequestCallback) => { next = cb; return 1; }, cancelVideoFrameCallback: vi.fn() };
  let i = 0;
  vi.mocked(createPoseEngine).mockResolvedValue({ backend: 'worker', close: vi.fn(),
    infer: async (_, time) => ({ frame: { ...script[Math.min(i++, script.length - 1)], timestamp: time }, inferenceMs: 40 }) });
  const states: MotionState[] = [], shots: string[] = []; let bats = 0;
  const c = new FreeMotionController({ onStatus: s => states.push(s.state), onBat: () => bats++, onSwing: e => shots.push(e.shot) }, { handedness: 'right', mode: 'full', control: 'natural' });
  await c.start(video as unknown as HTMLVideoElement);
  let media = 0;
  const run = async (n: number) => { for (let k = 0; k < n; k++) { await vi.advanceTimersByTimeAsync(interval); const now = performance.now(); next!(now, { mediaTime: ++media, captureTime: now - 60 } as VideoFrameCallbackMetadata); await vi.advanceTimersByTimeAsync(0); } };
  return { c, states, shots, run, bats: () => bats };
}

describe('FreeMotionController (no stance, continuous bat)', () => {
  it('is ready within ~1 s of the player being visible side-on, with no stance; bat pose every frame; swing detected', async () => {
    const script = [...idleFrames(spec, 1500), ...shotFrames('pull', spec, { fps: 15 })];
    const h = await harness(script);
    await h.run(18);
    expect(h.states).toContain('ready');
    expect(h.states.indexOf('ready') - h.states.indexOf('calibrating')).toBeLessThanOrEqual(16);
    await h.run(script.length - 18);
    expect(h.bats()).toBeGreaterThan(script.length * 0.9);
    expect(h.shots).toEqual(['pull']);
    h.c.stop();
  });
  it('loses tracking only when the player leaves, and is ready again immediately on return (no recalibration)', async () => {
    const empty: PoseFrame = { timestamp: 0, aspectRatio: 4 / 3, capabilities: { image2D: true, estimatedDepth: true }, landmarks: new Float32Array(0) };
    const before = idleFrames(spec, 1500);
    const script = [...before, ...Array(20).fill(empty), ...idleFrames({ ...spec, cx: 0.6, torso: 0.22 }, 1500)];
    const h = await harness(script);
    await h.run(before.length);
    expect(h.states.at(-1)).toBe('ready');
    await h.run(20);
    expect(h.states.at(-1)).toBe('tracking-lost');
    await h.run(3);
    expect(h.states.at(-1)).toBe('ready');
    expect(h.states.slice(h.states.lastIndexOf('tracking-lost'))).not.toContain('calibrating');
    h.c.stop();
  });
});
