import { createLandmarker, detectPose } from './mediapipe.ts';
import type { WorkerRequest, WorkerResponse } from './protocol.ts';

let landmarker: Awaited<ReturnType<typeof createLandmarker>> | undefined;
const port = self as unknown as {
  addEventListener(type: 'message', listener: (event: MessageEvent<WorkerRequest>) => void): void;
  postMessage(message: WorkerResponse, transfer?: Transferable[]): void;
};

port.addEventListener('message', async ({ data }) => {
  try {
    if (data.type === 'init') {
      landmarker = await createLandmarker(data.origin, true);
      port.postMessage({ type: 'ready' });
      return;
    }
    try {
      if (!landmarker) throw new Error('Pose worker was not initialized.');
      const begin = performance.now();
      const frame = detectPose(landmarker, data.bitmap, data.timestamp, data.aspectRatio);
      const inferenceMs = performance.now() - begin;
      port.postMessage({ type: 'result', result: { frame, inferenceMs } }, [frame.landmarks.buffer]);
    } finally {
      data.bitmap.close();
    }
  } catch (error) {
    port.postMessage({ type: 'error', message: error instanceof Error ? error.message : String(error) });
  }
});
