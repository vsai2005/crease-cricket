export type Handedness = 'left' | 'right';
export type MovementMode = 'compact' | 'full';

export interface MotionOptions {
  handedness: Handedness;
  mode: MovementMode;
  deviceId?: string;
}

export interface PoseFrame {
  /** Monotonic capture timestamp in milliseconds on the performance.now() clock. */
  timestamp: number;
  aspectRatio: number;
  capabilities: { image2D: boolean; estimatedDepth: boolean };
  /** Packed x, y, estimated z, confidence by landmark ID. Empty if no person is detected. */
  landmarks: Float32Array;
  /** Optional metric 3D pose (MediaPipe world landmarks: metres, hip-centred, camera-aligned axes x right, y down,
   * z away), packed x, y, z by landmark ID. Used for the whole-body depth cue (Mirror plan phase 2). */
  world?: Float32Array;
}

export type SwingPhase = 'idle' | 'ready' | 'backlift' | 'downswing' | 'follow-through';

export interface SwingEvent {
  timestamp: number;
  /** Normalized arcade power in [0, 1]. */
  power: number;
  /** Handedness-relative horizontal motion in [-1, 1]. */
  direction: number;
}

export type MotionState = 'requesting' | 'loading' | 'calibrating' | 'ready' | 'tracking-lost' | 'error' | 'stopped';
export type InferenceBackend = 'worker' | 'main-thread';

export interface MotionStatus {
  state: MotionState;
  message: string;
  confidence: number;
  calibration: number;
  backend?: InferenceBackend;
  /** MediaPipe delegate actually in use. */
  delegate?: 'GPU' | 'CPU';
  swingPhase?: SwingPhase;
}

export interface MotionDiagnostics {
  frame: PoseFrame;
  inferenceMs: number;
  frameAgeMs: number;
  droppedFrames: number;
  /** True when the result was too old to use for play (still useful for position guidance). */
  stale?: boolean;
}
