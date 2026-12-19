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

/**
 * Resume automatically only when the pause came from tracking (not the player's pause button), the camera is tracking
 * again, and the innings is still paused.
 */
export function shouldAutoResume(input: InputMode, pausedByTracking: boolean, state: MotionState, phase: string): boolean {
  return input === 'camera' && pausedByTracking && state === 'ready' && phase === 'paused';
}

export function cameraSetupReady(ready: boolean, timingTest: boolean, pairing: boolean) {
  return ready && !timingTest && !pairing;
}
