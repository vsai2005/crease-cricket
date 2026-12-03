import type { MotionState } from '../../../packages/motion-sdk';

export type InputMode = 'manual' | 'camera';

/** Camera play may only progress when tracking is calibrated and live; manual play always may. */
export function canProgress(input: InputMode, state: MotionState): boolean {
  return input === 'manual' || state === 'ready';
}

/** Any camera state other than `ready` (calibrating, loading, requesting, lost, error, stopped) pauses unresolved play. */
export function pausesPlay(state: MotionState): boolean {
  return state !== 'ready';
}
