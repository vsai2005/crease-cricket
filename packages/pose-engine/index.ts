import type { InferenceBackend } from '../motion-sdk/index.ts';
import type { PoseResult, WorkerRequest, WorkerResponse } from './protocol.ts';

export interface PoseEngine {
  readonly backend: InferenceBackend;
  infer(video: HTMLVideoElement, timestamp: number): Promise<PoseResult>;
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

async function createWorkerEngine(signal: AbortSignal): Promise<PoseEngine> {
  const worker = new Worker(new URL('./pose.worker.ts', import.meta.url), { type: 'module' });
  const lifetime = new AbortController();
  const close = () => {
    lifetime.abort();
    worker.terminate();
  };
  signal.addEventListener('abort', close, { once: true, signal: lifetime.signal });
  try {
    const ready = await waitForWorker(worker, { type: 'init', origin: location.origin }, lifetime.signal, 25000);
    if (ready.type !== 'ready') throw new Error('Unexpected pose worker initialization response.');
  } catch (error) {
    close();
    throw error;
  }
  return {
    backend: 'worker',
    async infer(video, timestamp) {
      const bitmap = await createImageBitmap(video);
      try {
        const response = await waitForWorker(worker, {
          type: 'frame', bitmap, timestamp, aspectRatio: bitmap.width / bitmap.height,
        }, lifetime.signal, 2500, [bitmap]);
        if (response.type !== 'result') throw new Error('Unexpected pose worker frame response.');
        return response.result;
      } finally {
        bitmap.close();
      }
    },
    close,
  };
}

let mainInitialization: Promise<unknown> = Promise.resolve();

export async function createMainEngine(signal: AbortSignal): Promise<PoseEngine> {
  // The classic MediaPipe loader uses a shared ModuleFactory global during initialization.
  const operation = mainInitialization.then(async () => {
    signal.throwIfAborted();
    const { createLandmarker, detectPose } = await import('./mediapipe.ts');
    const landmarker = await createLandmarker(location.origin, false);
    if (signal.aborted) {
      landmarker.close();
      signal.throwIfAborted();
    }
    return {
      backend: 'main-thread' as const,
      async infer(video: HTMLVideoElement, timestamp: number) {
        const begin = performance.now();
        const frame = detectPose(landmarker, video, timestamp, video.videoWidth / video.videoHeight);
        return { frame, inferenceMs: performance.now() - begin };
      },
      close: () => landmarker.close(),
    };
  });
  mainInitialization = operation.catch(() => undefined);
  return operation;
}

export async function createPoseEngine(signal: AbortSignal): Promise<PoseEngine> {
  if (typeof Worker !== 'undefined' && typeof OffscreenCanvas !== 'undefined' && typeof createImageBitmap === 'function') {
    try {
      return await createWorkerEngine(signal);
    } catch {
      signal.throwIfAborted();
    }
  }
  return createMainEngine(signal);
}
