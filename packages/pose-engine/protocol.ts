import type { PoseFrame } from '../motion-sdk/index.ts';

export interface PoseResult {
  frame: PoseFrame;
  inferenceMs: number;
}

export type WorkerRequest = { type: 'init'; origin: string } | {
  type: 'frame'; bitmap: ImageBitmap; timestamp: number; aspectRatio: number;
};

export type WorkerResponse = { type: 'ready' } | { type: 'result'; result: PoseResult } | { type: 'error'; message: string };
