import type { PoseFrame } from '../motion-sdk/index.ts';

export interface PoseResult {
  frame: PoseFrame;
  /** Model execution only (detectForVideo), measured where it runs. */
  inferenceMs: number;
  /** Stage 6 timing breakdown (worker engine): frame preparation (createImageBitmap + resize) on the main thread and the
   * main-thread round trip (post -> result, includes inferenceMs and worker scheduling). */
  prepareMs?: number;
  roundtripMs?: number;
}

export type PoseDelegate = 'GPU' | 'CPU';
/** MediaPipe Pose Landmarker variants (Apache-2.0). Only 'lite' ships and is precached; others are benchmark options. */
export type PoseModel = 'lite' | 'full' | 'heavy';

export type WorkerRequest = { type: 'init'; origin: string; delegate?: PoseDelegate; model?: PoseModel } | {
  type: 'frame'; bitmap: ImageBitmap; timestamp: number; aspectRatio: number;
};

export type WorkerResponse = { type: 'ready'; delegate?: PoseDelegate } | { type: 'result'; result: PoseResult } | { type: 'error'; message: string };
