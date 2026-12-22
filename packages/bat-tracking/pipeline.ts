import type { Handedness, MovementMode, PoseFrame } from '../motion-sdk/index.ts';
import { BodyTracker, toWorld, type BodyMode, type BodyState, type WorldBody } from '../body-tracking/index.ts';
import { AutoCalibration, BatTracker, bodyFrame, ScaleTracker, type BatPose, type BodyFrame, type ControlMode } from './index.ts';
import { SwingIntent, type NaturalSwingEvent } from './swing.ts';
import { StrikeSense, type Strike } from './strike.ts';

/** Undo a mirrored (selfie) camera feed so off/leg side stay correct. Browsers' getUserMedia frames are not mirrored. */
export function unmirror(frame: PoseFrame): PoseFrame {
  const l = new Float32Array(frame.landmarks);
  for (let i = 0; i < l.length; i += 4) l[i] = 1 - l[i];
  // Hip-relative 3D coordinates are centred at zero, image positions at 0.5.
  const world = frame.world && new Float32Array(frame.world);
  if (world) for (let i=0;i<world.length;i+=3) world[i]=-world[i];
  // Left/right landmark IDs swap in a mirror image.
  const swap = (a: number, b: number) => {
    for (let k=0;k<4;k++) {
      const i=a*4+k,j=b*4+k;
      [l[i],l[j]]=[l[j],l[i]];
    }
    if (world) for(let k=0;k<3;k++){
      const i=a*3+k,j=b*3+k;
      [world[i],world[j]]=[world[j],world[i]];
    }
  };
  for (const [a, b] of [[11, 12], [13, 14], [15, 16], [17, 18], [19, 20], [21, 22], [23, 24], [25, 26], [27, 28], [29, 30], [31, 32], [1, 4], [2, 5], [3, 6], [7, 8], [9, 10]]) swap(a, b);
  return { ...frame, landmarks: l, world };
}

export interface TrackerOptions {
  hand: Handedness; movement: MovementMode; control: ControlMode; mirrored?: boolean; sensitivity?: number;
  /** Motion V3 full-body tracking ('off' = exact V2 behaviour). */
  body?: BodyMode;
}
export interface TrackerOutput {
  body: BodyFrame | null; pose: BatPose | null; event: NaturalSwingEvent | null;
  /** The strike of a swing, long before `event` names the whole of it. */
  strike: Strike | null;
  /** Motion V3 full-body state (null when body tracking is off). */
  full: BodyState | null;
}

/** All V2 stages in order: normalise -> bat pose -> auto calibration -> swing intent. Deterministic for replay. */
export class FreeTracker {
  readonly scale = new ScaleTracker();
  readonly bat = new BatTracker();
  readonly calibration = new AutoCalibration();
  readonly intent: SwingIntent;
  readonly strike = new StrikeSense();
  readonly fullBody = new BodyTracker();
  private mappedState: BodyState | null = null;
  private mappedWorld: WorldBody | null = null;
  // BodyTracker publishes a new state per measurement. Share its mapping
  // between contact, the bat callback and intervening display frames.
  get bodyWorld(): WorldBody | null {
    const state = this.options.body === 'balanced' ? this.fullBody.last : null;
    if (state !== this.mappedState) {
      this.mappedState = state;
      this.mappedWorld = toWorld(state);
    }
    return this.mappedWorld;
  }
  /** Set while a delivery is live: freezes baseline/scale learning so sensitivity cannot drift mid-ball. */
  frozen = false;
  /** Body mode: root-estimator scale when the body scale was last learned (see push). */
  private rootScaleRef: number | null = null;
  constructor(public options: TrackerOptions) {
    this.intent = new SwingIntent(options.movement, options.control);
    this.intent.sensitivity = this.strike.sensitivity = options.sensitivity ?? 1;
  }
  reset() { this.scale.reset(); this.bat.reset(); this.calibration.reset(); this.intent.forget(); this.strike.forget(); this.fullBody.reset(); this.rootScaleRef = null; }

  push(raw: PoseFrame): TrackerOutput {
    const frame = this.options.mirrored ? unmirror(raw) : raw;
    let full: BodyState | null = null;
    if (this.options.body === 'balanced') {
      this.fullBody.frozen = this.frozen;
      // Depth holds during a RECOGNISED swing: a swing changes torso image length without any translation (measured on
      // real inference: 0.26-0.39 m false steps). Raw tip speed was rejected as the trigger: camera or body movement
      // also moves the hands in the image and the hold then blocked real steps. A stride is picked up after the swing.
      const batBusy = this.intent.swinging;
      full = this.fullBody.update(frame, batBusy);
      // Not the active player (another person / a jump no one can make): this frame cannot move the bat.
      if (!full.identity.accept) {
        this.bat.clearFingerOffsets();
        // A single noisy scale estimate must not erase a stroke in progress.
        if (full.identity.state === 'confirm') { this.intent.reset(); this.strike.reset(); }
        return { body: null, pose: null, event: null, strike: null, full };
      }
    }
    const swinging = this.intent.swinging;
    const hold = swinging || this.frozen;
    let scale = this.scale.update(frame, hold);
    // Body mode: the body scale is frozen during swings and live deliveries (so a crouch or lean cannot change it), but
    // then a real step toward / away from the camera would inflate / shrink the body-relative grip (measured: ~12 cm
    // of bat drop for a 0.5 m step). The root estimator's scale is crouch-, turn- and lean-corrected, so its ratio
    // since the freeze corrects only the distance change.
    if (full?.root && scale !== null) {
      if (!hold || this.rootScaleRef === null) this.rootScaleRef = full.root.stableScale;
      else scale *= Math.min(1.4, Math.max(0.7, full.root.stableScale / this.rootScaleRef));
    }
    const body = bodyFrame(frame, this.options.hand, scale);
    // Never connect two visible poses across a frame with neither hand.
    // Keep the scale and calibration so the player can resume immediately.
    if (!body) {
      this.bat.reset();
      this.intent.reset();
      this.strike.reset();
    }
    const pose = body ? this.bat.update(frame, body) : null;
    if (full) full.released=this.bat.released;
    if (pose && full) { const w = this.bodyWorld; if (w) pose.root = { ...w.bat }; }
    this.calibration.push(body, pose, { swinging, frozen: this.frozen });
    // Full-body retargeting can recognize coherent image motion. Keep the tracked pose and its
    // timestamp for contact, while preventing that motion from arming a swing label.
    if (full?.repositioning) this.intent.reset();
    const event = pose && this.calibration.ready && !full?.repositioning ? this.intent.push(pose) : null;
    const strike = pose && this.calibration.ready && !full?.repositioning ? this.strike.push(pose, this.calibration.neutral) : null;
    return { body, pose, event, strike, full };
  }
}
