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

/** Tracking uses sensor coordinates. The front-camera preview and skeleton are mirrored. */
export function framingHint(edge: string | null, portrait: boolean): string | null {
  if (!edge) return null;
  if (edge === 'near') return 'You are close to the camera. Step back a little.';
  if (edge === 'far') return 'You are far from the camera. Step closer.';
  if (edge === 'left' || edge === 'right') {
    // Moving toward sensor-left returns a player at preview-right to the centre.
    return portrait
      ? `Move a little ${edge}. Landscape mode gives you more swing room.`
      : `Move a little ${edge} to stay in view.`;
  }
  return edge === 'top' ? 'Step back to keep your head and hands in view.' : 'Step back to keep your hands and feet in view.';
}
