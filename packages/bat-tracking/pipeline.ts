import type { Handedness, MovementMode, PoseFrame } from '../motion-sdk/index.ts';
import { AutoCalibration, BatTracker, bodyFrame, ScaleTracker, type BatPose, type BodyFrame, type ControlMode } from './index.ts';
import { SwingIntent, type NaturalSwingEvent } from './swing.ts';

/** Undo a mirrored (selfie) camera feed so off/leg side stay correct. Browsers' getUserMedia frames are not mirrored. */
export function unmirror(frame: PoseFrame): PoseFrame {
  const l = new Float32Array(frame.landmarks);
  for (let i = 0; i < l.length; i += 4) l[i] = 1 - l[i];
  // Left/right landmark IDs swap in a mirror image.
  const swap = (a: number, b: number) => { for (let k = 0; k < 4; k++) { const t = l[a * 4 + k]; l[a * 4 + k] = l[b * 4 + k]; l[b * 4 + k] = t; } };
  for (const [a, b] of [[11, 12], [13, 14], [15, 16], [17, 18], [19, 20], [21, 22], [23, 24], [25, 26], [27, 28], [29, 30], [31, 32], [1, 4], [2, 5], [3, 6], [7, 8], [9, 10]]) swap(a, b);
  return { ...frame, landmarks: l };
}

export interface TrackerOptions { hand: Handedness; movement: MovementMode; control: ControlMode; mirrored?: boolean; sensitivity?: number }
export interface TrackerOutput { body: BodyFrame | null; pose: BatPose | null; event: NaturalSwingEvent | null }

/** All V2 stages in order: normalise -> bat pose -> auto calibration -> swing intent. Deterministic for replay. */
export class FreeTracker {
  readonly scale = new ScaleTracker();
  readonly bat = new BatTracker();
  readonly calibration = new AutoCalibration();
  readonly intent: SwingIntent;
  /** Set while a delivery is live: freezes baseline/scale learning so sensitivity cannot drift mid-ball. */
  frozen = false;
  constructor(public options: TrackerOptions) {
    this.intent = new SwingIntent(options.movement, options.control);
    this.intent.sensitivity = options.sensitivity ?? 1;
  }
  reset() { this.scale.reset(); this.bat.reset(); this.calibration.reset(); this.intent.reset(); }

  push(raw: PoseFrame): TrackerOutput {
    const frame = this.options.mirrored ? unmirror(raw) : raw;
    const swinging = this.intent.swinging;
    const scale = this.scale.update(frame, swinging || this.frozen);
    const body = bodyFrame(frame, this.options.hand, scale);
    const pose = body ? this.bat.update(frame, body) : null;
    this.calibration.push(body, pose, { swinging, frozen: this.frozen });
    const event = pose && this.calibration.ready ? this.intent.push(pose) : null;
    return { body, pose, event };
  }
}
