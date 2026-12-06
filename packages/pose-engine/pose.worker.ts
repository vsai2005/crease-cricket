import { createLandmarker, detectPose } from './mediapipe.ts';
import type { WorkerRequest, WorkerResponse } from './protocol.ts';

let landmarker: Awaited<ReturnType<typeof createLandmarker>>['landmarker'] | undefined;
const port = self as unknown as {
  addEventListener(type: 'message', listener: (event: MessageEvent<WorkerRequest>) => void): void;
  postMessage(message: WorkerResponse, transfer?: Transferable[]): void;
};

port.addEventListener('message', async ({ data }) => {
  try {
    if (data.type === 'init') {
      const created = await createLandmarker(data.origin, true, data.delegate, data.model);
      landmarker = created.landmarker;
      port.postMessage({ type: 'ready', delegate: created.delegate });
      return;
    }
    try {
      if (!landmarker) throw new Error('Pose worker was not initialized.');
      const begin = performance.now();
      const frame = detectPose(landmarker, data.bitmap, data.timestamp, data.aspectRatio);
      const inferenceMs = performance.now() - begin;
      port.postMessage({ type: 'result', result: { frame, inferenceMs } }, frame.world ? [frame.landmarks.buffer, frame.world.buffer] : [frame.landmarks.buffer]);
    } finally {
      data.bitmap.close();
    }
  } catch (error) {
    port.postMessage({ type: 'error', message: error instanceof Error ? error.message : String(error) });
  }
});
