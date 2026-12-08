import type { InferenceBackend } from '../motion-sdk/index.ts';
import type { PoseDelegate, PoseModel, PoseResult, WorkerRequest, WorkerResponse } from './protocol.ts';
export type { PoseDelegate, PoseModel } from './protocol.ts';

/** Engine configuration (Stage 6; Stage 7 hardware adaptation will set these). */
export interface PoseEngineOptions { delegate?: PoseDelegate; model?: PoseModel; /** Model input width in px (height keeps the aspect). */ inputWidth?: number }
export const DEFAULT_INPUT_WIDTH = 320;

/** Measurement knobs on the page URL: `?delegate=cpu|gpu`, `?model=lite|full|heavy`, `?input=<px>`. */
export function urlEngineOptions(): PoseEngineOptions {
  try {
    const q = new URLSearchParams(location.search);
    const model = q.get('model')?.toLowerCase(), input = Number(q.get('input'));
    return {
      delegate: q.get('delegate')?.toLowerCase() === 'cpu' ? 'CPU' : 'GPU',
      model: model === 'full' || model === 'heavy' ? model : 'lite',
      inputWidth: Number.isFinite(input) && input >= 96 && input <= 1920 ? Math.round(input) : DEFAULT_INPUT_WIDTH,
    };
  } catch { return { delegate: 'GPU', model: 'lite', inputWidth: DEFAULT_INPUT_WIDTH }; }
}

export interface PoseEngine {
  readonly backend: InferenceBackend;
  readonly delegate?: PoseDelegate;
  /** `shot`: the frame's pixels captured at its callback (capture()); without it the video's current frame is used,
   * which can be newer than `timestamp` when inference was busy (Playability V4 measured ~31-77 ms). */
  infer(video: HTMLVideoElement, timestamp: number, shot?: ImageBitmap): Promise<PoseResult>;
  /** Capture the video's current frame at model input size, now (call it in the frame callback). */
  capture?(video: HTMLVideoElement): Promise<ImageBitmap>;
  close(): void;
}

function waitForWorker(worker: Worker, message: WorkerRequest, signal: AbortSignal, timeoutMs: number,
  transfer: Transferable[] = []): Promise<WorkerResponse> {
  return new Promise((resolve, reject) => {
    signal.throwIfAborted();
    const controller = new AbortController();
    const finish = (error?: unknown, response?: WorkerResponse) => {
      clearTimeout(timeout);
      controller.abort();
      if (response) resolve(response);
      else reject(error);
    };
    const timeout = setTimeout(() => finish(new Error('Local pose worker timed out.')), timeoutMs);
    const options = { signal: controller.signal, once: true };
    signal.addEventListener('abort', () => finish(signal.reason), options);
    worker.addEventListener('error', (event) => finish(new Error(event.message || 'Local pose worker failed.')), options);
    worker.addEventListener('messageerror', () => finish(new Error('Could not read pose worker output.')), options);
    worker.addEventListener('message', ({ data }: MessageEvent<WorkerResponse>) => {
      if (data.type === 'error') finish(new Error(data.message));
      else finish(undefined, data);
    }, options);
    try {
      worker.postMessage(message, transfer);
    } catch (error) {
      finish(error);
    }
  });
}

/**
 * Model input size. `inputWidth` is the width of a 4:3 frame; the row count (inputWidth * 3/4, 240 by default) is kept
 * for every aspect, so a wide (16:9) full-view frame gets a wider input (427x240) instead of fewer rows: the player
 * stays the same size to the model (Mirror plan phase 1).
 */
export function inputSize(inputWidth: number, videoWidth: number, videoHeight: number) {
  const h = Math.round(inputWidth * 3 / 4), a = videoWidth > 0 && videoHeight > 0 ? videoWidth / videoHeight : 4 / 3;
  return { resizeWidth: Math.max(1, Math.round(h * Math.max(a, 4 / 3))), resizeHeight: Math.max(1, Math.round(h * Math.max(a, 4 / 3) / a)) };
}

const WORKER_INIT_TIMEOUT_MS = 60000; // phones can need well over 25 s for the first WASM + model load
const FRAME_TIMEOUT_MS = 10000; // warm-up already ran during init; this only guards a hung worker

async function createWorkerEngine(signal: AbortSignal, opts: Required<PoseEngineOptions>): Promise<PoseEngine> {
  const worker = new Worker(new URL('./pose.worker.ts', import.meta.url), { type: 'module' });
  const lifetime = new AbortController();
  const close = () => {
    lifetime.abort();
    worker.terminate();
  };
  signal.addEventListener('abort', close, { once: true, signal: lifetime.signal });
  let delegate: PoseDelegate | undefined;
  try {
    const ready = await waitForWorker(worker, { type: 'init', origin: location.origin, delegate: opts.delegate, model: opts.model }, lifetime.signal, WORKER_INIT_TIMEOUT_MS);
    if (ready.type !== 'ready') throw new Error('Unexpected pose worker initialization response.');
    delegate = ready.delegate;
  } catch (error) {
    close();
    throw error;
  }
  return {
    backend: 'worker',
    delegate,
    capture(video) {
      return createImageBitmap(video, { ...inputSize(opts.inputWidth, video.videoWidth, video.videoHeight), resizeQuality: 'low' });
    },
    async infer(video, timestamp, shot) {
      const t0 = performance.now();
      const bitmap = shot ?? await createImageBitmap(video, { ...inputSize(opts.inputWidth, video.videoWidth, video.videoHeight), resizeQuality: 'low' });
      const t1 = performance.now();
      try {
        const response = await waitForWorker(worker, {
          type: 'frame', bitmap, timestamp, aspectRatio: bitmap.width / bitmap.height,
        }, lifetime.signal, FRAME_TIMEOUT_MS, [bitmap]);
        if (response.type !== 'result') throw new Error('Unexpected pose worker frame response.');
        return { ...response.result, prepareMs: t1 - t0, roundtripMs: performance.now() - t1 };
      } finally {
        bitmap.close();
      }
    },
    close,
  };
}

let mainInitialization: Promise<unknown> = Promise.resolve();

export async function createMainEngine(signal: AbortSignal, options: PoseEngineOptions = {}): Promise<PoseEngine> {
  const opts = { ...urlEngineOptions(), ...options };
  // The classic MediaPipe loader uses a shared ModuleFactory global during initialization.
  const operation = mainInitialization.then(async () => {
    signal.throwIfAborted();
    const { createLandmarker, detectPose } = await import('./mediapipe.ts');
    const { landmarker, delegate } = await createLandmarker(location.origin, false, opts.delegate, opts.model);
    if (signal.aborted) {
      landmarker.close();
      signal.throwIfAborted();
    }
    return {
      backend: 'main-thread' as const,
      delegate,
      async infer(video: HTMLVideoElement, timestamp: number, shot?: ImageBitmap) {
        const begin = performance.now();
        const frame = detectPose(landmarker, shot ?? video, timestamp, video.videoWidth / video.videoHeight);
        shot?.close();
        return { frame, inferenceMs: performance.now() - begin };
      },
      close: () => landmarker.close(),
    };
  });
  mainInitialization = operation.catch(() => undefined);
  return operation;
}

export async function createPoseEngine(signal: AbortSignal, onStage?: (message: string) => void, options: PoseEngineOptions = {}): Promise<PoseEngine> {
  const opts = { ...urlEngineOptions(), ...options } as Required<PoseEngineOptions>;
  if (typeof Worker !== 'undefined' && typeof OffscreenCanvas !== 'undefined' && typeof createImageBitmap === 'function') {
    try {
      onStage?.('Loading the pose model (background worker).');
      return await createWorkerEngine(signal, opts);
    } catch (error) {
      signal.throwIfAborted();
      onStage?.(`Worker unavailable (${error instanceof Error ? error.message : String(error)}). Loading the pose model on the main thread.`);
    }
  }
  return createMainEngine(signal, opts);
}
