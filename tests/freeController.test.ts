import { afterEach, describe, expect, it, vi } from 'vitest';
import { FreeMotionController } from '../packages/motion/free.ts';
import { idleFrames, shotFrames, type BodySpec } from '../packages/bat-tracking/synthetic.ts';
import type { MotionState, PoseFrame } from '../packages/motion-sdk/index.ts';
import { createPoseEngine } from '../packages/pose-engine/index.ts';

// Bind MotionController to this file's pose engine even when Vitest reuses a worker.
vi.hoisted(() => { vi.resetModules(); });
vi.mock('../packages/pose-engine/index.ts', () => ({ createPoseEngine: vi.fn(), createMainEngine: vi.fn() }));
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

const spec: BodySpec = { cx: 0.45, cy: 0.35, torso: 0.28, yawDeg: 60, hand: 'right', seed: 2 };

async function harness(script: PoseFrame[], interval = 66, capture?: () => Promise<ImageBitmap>) {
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
  vi.mocked(createPoseEngine).mockResolvedValue({ backend: 'worker', capture, close: vi.fn(),
    infer: async (_, time) => ({ frame: { ...script[Math.min(i++, script.length - 1)], timestamp: time }, inferenceMs: 40 }) });
  const states: MotionState[] = [], shots: string[] = []; let bats = 0;
  const c = new FreeMotionController({ onStatus: s => states.push(s.state), onBat: () => bats++, onSwing: e => shots.push(e.shot) }, { handedness: 'right', mode: 'full', control: 'natural' });
  await c.start(video as unknown as HTMLVideoElement);
  let media = 0;
  const run = async (n: number) => { for (let k = 0; k < n; k++) { await vi.advanceTimersByTimeAsync(interval); const now = performance.now(); next!(now, { mediaTime: ++media, captureTime: now - 60 } as VideoFrameCallbackMetadata); await vi.advanceTimersByTimeAsync(0); } };
  return { c, video, track, states, shots, run, emit:(mediaTime:number)=>next!(performance.now(),{mediaTime} as VideoFrameCallbackMetadata), bats: () => bats };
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

it('releases the stream, inference engine and video callback on hide', async () => {
  const { c, video, track } = await harness([]);
  const engine = await vi.mocked(createPoseEngine).mock.results.at(-1)!.value;
  Object.assign(document, { visibilityState: 'hidden' });
  document.dispatchEvent(new Event('visibilitychange'));
  c.stop();
  expect(track.stop).toHaveBeenCalledOnce();
  expect(video.srcObject).toBeNull();
  expect(video.pause).toHaveBeenCalledOnce();
  expect(video.cancelVideoFrameCallback).toHaveBeenCalled();
  expect(engine.close).toHaveBeenCalledOnce();
});

it('stops a late permission grant before attaching video or loading pose', async () => {
  let grant!: (stream: MediaStream) => void;
  const getUserMedia = vi.fn(() => new Promise<MediaStream>(resolve => { grant = resolve; }));
  vi.stubGlobal('navigator', { mediaDevices: { getUserMedia } });
  vi.stubGlobal('window', new EventTarget());
  vi.stubGlobal('document', new EventTarget());
  const c = new FreeMotionController({ onStatus: vi.fn(), onBat: vi.fn(), onSwing: vi.fn() },
    { handedness: 'right', mode: 'full', control: 'natural' });
  const video = { srcObject: null, play: vi.fn() };
  const tracks = [{ stop: vi.fn() }, { stop: vi.fn() }];
  expect(getUserMedia).not.toHaveBeenCalled();
  const start = c.start(video as unknown as HTMLVideoElement);
  window.dispatchEvent(new Event('pagehide'));
  grant({ getTracks: () => tracks } as unknown as MediaStream);
  await start;
  for (const track of tracks) expect(track.stop).toHaveBeenCalledOnce();
  expect(video.play).not.toHaveBeenCalled();
  expect(video.srcObject).toBeNull();
});

it('bounds outstanding copies and closes late images after stop',async()=>{
  const finish: Array<(b: ImageBitmap)=>void>=[];
  const h=await harness(idleFrames(spec,500),66,()=>new Promise(resolve=>finish.push(resolve)));
  await h.run(6);
  expect(finish.length).toBe(2);
  expect(h.c.stats.captureSkipped).toBe(4);
  h.c.stop();
  const close=vi.fn();
  for(const done of finish)done({close} as unknown as ImageBitmap);
  await vi.advanceTimersByTimeAsync(0);
  expect(close).toHaveBeenCalledTimes(2);
  expect(h.c.stats.results).toBe(0);
});

it('does not substitute a later image for a failed copy',async()=>{
  const h=await harness(idleFrames(spec,500),66,async()=>{throw Error('copy failed');});
  await h.run(3);
  expect(h.c.stats.droppedBefore).toBe(3);
  expect(h.c.stats.results).toBe(0);
  h.c.stop();
});

it('skips duplicate and regressing timestamps before copying camera pixels',async()=>{
  const copy=vi.fn(async()=>({close:vi.fn()} as unknown as ImageBitmap));
  const h=await harness(idleFrames(spec,500),66,copy);
  await h.run(1);
  for(const t of [1,1,.5,NaN])h.emit(t);
  await h.run(1);
  expect(copy).toHaveBeenCalledTimes(2);
  expect(h.c.stats.results).toBe(2);
  h.c.stop();
});

it('uses the newest completed copy when bitmap promises resolve out of order',async()=>{
  const finish: Array<(b:ImageBitmap)=>void>=[];
  const h=await harness(idleFrames(spec,500),66,()=>new Promise(resolve=>finish.push(resolve)));
  await h.run(2);
  const old=vi.fn(), fresh=vi.fn();
  finish[1]({close:fresh} as unknown as ImageBitmap);
  await vi.advanceTimersByTimeAsync(0);
  finish[0]({close:old} as unknown as ImageBitmap);
  await vi.advanceTimersByTimeAsync(0);
  expect(old).toHaveBeenCalledOnce();
  expect(h.c.stats.results).toBe(1);
  expect(h.c.stats.dispatchAgeMs).toEqual([60]);
  h.c.stop();
});

it('dispatches a ready worker frame before callbacks and preserves result order',async()=>{
  const frames=idleFrames(spec,500);
  const h=await harness(frames,66,async()=>({close:vi.fn()} as unknown as ImageBitmap));
  const engine=await vi.mocked(createPoseEngine).mock.results.at(-1)!.value;
  const order:string[]=[];
  let finish!:()=>void;
  engine.infer=async(_:unknown,time:number)=>{
    order.push('dispatch '+time);
    if(order.length===1)await new Promise<void>(resolve=>{finish=resolve;});
    return {frame:{...frames[0],timestamp:time},inferenceMs:45};
  };
  const record=h.c.quality.record.bind(h.c.quality);
  vi.spyOn(h.c.quality,'record').mockImplementation((...args)=>{
    order.push('result '+args[0].timestamp);
    return record(...args);
  });
  await h.run(2);
  expect(order).toEqual(['dispatch 6']);
  finish();
  await vi.advanceTimersByTimeAsync(0);
  expect(order).toEqual(['dispatch 6','dispatch 72','result 6','result 72']);
  h.c.stop();
});
