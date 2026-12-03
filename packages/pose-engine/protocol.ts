import type { PoseFrame } from '../motion-sdk/index.ts';

export interface PoseResult {
  frame: PoseFrame;
  inferenceMs: number;
}

export type PoseDelegate = 'GPU' | 'CPU';

export type WorkerRequest = { type: 'init'; origin: string; delegate?: PoseDelegate } | {
  type: 'frame'; bitmap: ImageBitmap; timestamp: number; aspectRatio: number;
};

export type WorkerResponse = { type: 'ready'; delegate?: PoseDelegate } | { type: 'result'; result: PoseResult } | { type: 'error'; message: string };
