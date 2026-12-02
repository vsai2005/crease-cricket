import { FilesetResolver, PoseLandmarker } from '@mediapipe/tasks-vision';
import type { PoseFrame } from '../motion-sdk/index.ts';

export async function createLandmarker(origin: string, useModule: boolean): Promise<PoseLandmarker> {
  const wasm = await FilesetResolver.forVisionTasks(new URL('/wasm', origin).href, useModule);
  return PoseLandmarker.createFromOptions(wasm, {
    baseOptions: {
      modelAssetPath: new URL('/models/pose_landmarker_lite.task', origin).href,
      delegate: 'CPU',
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
  return { timestamp, aspectRatio, landmarks, capabilities: { image2D: true, estimatedDepth: true } };
}
