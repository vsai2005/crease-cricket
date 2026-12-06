import { FilesetResolver, PoseLandmarker } from '@mediapipe/tasks-vision';
import type { PoseFrame } from '../motion-sdk/index.ts';
import type { PoseDelegate, PoseModel } from './protocol.ts';

/** Creates the landmarker; with `prefer = 'GPU'` it tries the WebGL delegate first and falls back to CPU if that fails. */
export async function createLandmarker(origin: string, useModule: boolean, prefer: PoseDelegate = 'GPU', model: PoseModel = 'lite'): Promise<{ landmarker: PoseLandmarker; delegate: PoseDelegate }> {
  const wasm = await FilesetResolver.forVisionTasks(new URL('/wasm', origin).href, useModule);
  const order: PoseDelegate[] = prefer === 'GPU' ? ['GPU', 'CPU'] : ['CPU'];
  let lastError: unknown;
  for (const delegate of order) {
    try {
      const landmarker = await build(wasm, origin, delegate, model);
      warmUp(landmarker);
      return { landmarker, delegate };
    } catch (error) {
      lastError = error;
    }
  }
  throw lastError;
}

/**
 * Run one inference on a blank image so GPU shader compilation / XNNPACK setup (several seconds on integrated GPUs) happens
 * while the UI says 'Loading the pose model', not on the first live camera frame. Timestamp 1 ms precedes all real frames.
 */
function warmUp(landmarker: PoseLandmarker): void {
  const canvas = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(256, 256) : Object.assign(document.createElement('canvas'), { width: 256, height: 256 });
  const ctx = canvas.getContext('2d') as OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D | null;
  if (ctx) { ctx.fillStyle = '#808080'; ctx.fillRect(0, 0, 256, 256); }
  landmarker.detectForVideo(canvas as unknown as HTMLCanvasElement, 1);
}

function build(wasm: Awaited<ReturnType<typeof FilesetResolver.forVisionTasks>>, origin: string, delegate: PoseDelegate, model: PoseModel) {
  return PoseLandmarker.createFromOptions(wasm, {
    baseOptions: {
      modelAssetPath: new URL(`/models/pose_landmarker_${model}.task`, origin).href,
      delegate,
    },
    runningMode: 'VIDEO',
    numPoses: 1,
    minPoseDetectionConfidence: 0.5,
    minPosePresenceConfidence: 0.5,
    minTrackingConfidence: 0.5,
    outputSegmentationMasks: false,
  });
}

export function detectPose(landmarker: PoseLandmarker, source: HTMLVideoElement | ImageBitmap,
  timestamp: number, aspectRatio: number): PoseFrame {
  const result = landmarker.detectForVideo(source, timestamp);
  const points = result.landmarks[0] ?? [];
  const landmarks = new Float32Array(points.length * 4);
  for (let id = 0; id < points.length; id++) {
    const { x, y, z, visibility } = points[id];
    const offset = id * 4;
    landmarks[offset] = x;
    landmarks[offset + 1] = y;
    landmarks[offset + 2] = z;
    landmarks[offset + 3] = visibility;
  }
  const wp = result.worldLandmarks?.[0] ?? [];
  const world = wp.length === points.length && wp.length ? new Float32Array(wp.length * 3) : undefined;
  if (world) for (let id = 0; id < wp.length; id++) { world[id * 3] = wp[id].x; world[id * 3 + 1] = wp[id].y; world[id * 3 + 2] = wp[id].z; }
  return { timestamp, aspectRatio, landmarks, ...(world ? { world } : {}), capabilities: { image2D: true, estimatedDepth: true } };
}
