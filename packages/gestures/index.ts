import { DEPTH_TRUST, landmark, LM } from '../bat-tracking/index.ts';
import type { Handedness, PoseFrame } from '../motion-sdk/index.ts';

export type GestureState = 'pre-delivery' | 'held' | 'inspection' | 'delivery' | 'in-play' | 'other';
export type Sector = 'front' | 'front-off' | 'off' | 'back-off' | 'behind' | 'back-leg' | 'leg' | 'front-leg';
export interface GestureCommand {
  type: 'stop' | 'ready' | 'inspect';
  t: number;
  confidence: number;
  sector?: Sector;
  bearingDeg?: number;
}
export interface GestureOptions {
  handedness: Handedness;
  /** Duration of a stop or inspect hold, in milliseconds. Defaults to 400 for inspection; the stop hold defaults to
   * STOP_MS (Playability V4: 400 at ~10 poses/s on the reference laptop was rarely held long enough in the first
   * human test). An explicit confirmMs applies to both. */
  confirmMs?: number;
  /** Minimum interval between commands of the same type, in milliseconds. Defaults to 1200. */
  cooldownMs?: number;
  /** Landmark visibility floor. Defaults to 0.6. */
  minConfidence?: number;
}

type CommandType = GestureCommand['type'];
type Point = ReturnType<typeof landmark>;
type Pending = { candidate: CommandType; progress: number; sector?: Sector };
type Hold = {
  type: CommandType;
  since: number;
  duration: number;
  confidence: number;
  arm?: Handedness;
  sector?: Sector;
  emitted: boolean;
};

const SECTORS: readonly Sector[] = ['front', 'front-off', 'off', 'back-off', 'behind', 'back-leg', 'leg', 'front-leg'];
const HAND_GAP_T = 0.45;
const LOWER_MS = 300;
const TAP_WINDOW_MS = 1500;
const TAP_DIP_T = 0.08;
/** Stop gesture: how far the raised wrist must be above the nose, in torso lengths (about the top of the head; the
 * original 0.25 was well above it). */
export const STOP_ABOVE_NOSE = 0.15;
/** A raised hand whose fingers the camera cannot see counts only when it is clearly above the head (a hand touching the
 * head or helmet hides its fingers). */
export const STOP_OCCLUDED_ABOVE_NOSE = 0.3;
/** The raised arm's elbow may be this far below its shoulder (torso lengths): a vertical forearm holding a palm at the
 * top of the head keeps the elbow near shoulder height. */
export const STOP_ELBOW_TOL = 0.1;
/** Stop gesture hold (ms). */
export const STOP_MS = 300;
// Landmark coordinates are stored as float32, so an inclusive motion threshold needs rounding room.
const TAP_ROUNDING_T = 1e-6;
const DEPTH_REACH_T = 0.6;
const DEPTH_VISIBILITY = 0.8;
const STRAIGHT_COS = Math.cos(Math.PI / 6);

function wrapBearing(degrees: number): number {
  return ((degrees % 360) + 360) % 360;
}

/** Zero faces the bowler. Positive bearings turn toward the off side. */
export function sectorFromBearing(bearingDeg: number): Sector {
  return SECTORS[Math.floor((wrapBearing(bearingDeg) + 22.5) / 45) % SECTORS.length];
}

function distance(a: Point, b: Point): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

function depthDelta(from: Point, to: Point, scale: number, estimatedDepth: boolean): number {
  // Subtracting two toBody depths cancels the body origin. Smaller image z is nearer.
  return estimatedDepth && Number.isFinite(from.z) && Number.isFinite(to.z)
    ? (from.z - to.z) * DEPTH_TRUST / scale
    : 0;
}

function armExtended(shoulder: Point, elbow: Point, wrist: Point, scale: number, estimatedDepth: boolean): boolean {
  const upperX = (elbow.x - shoulder.x) / scale;
  const upperY = (elbow.y - shoulder.y) / scale;
  const lowerX = (wrist.x - elbow.x) / scale;
  const lowerY = (wrist.y - elbow.y) / scale;
  const upperDepth = depthDelta(shoulder, elbow, scale, estimatedDepth);
  const lowerDepth = depthDelta(elbow, wrist, scale, estimatedDepth);
  const reachesInDepth = Math.abs(upperDepth + lowerDepth) >= DEPTH_REACH_T;
  if (distance(shoulder, wrist) < 0.7 * scale && !reachesInDepth) return false;

  const upperImageLength = Math.hypot(upperX, upperY);
  const lowerImageLength = Math.hypot(lowerX, lowerY);
  const imageDot = upperX * lowerX + upperY * lowerY;
  if (Math.min(upperImageLength, lowerImageLength) >= 0.05) {
    if (imageDot <= STRAIGHT_COS * upperImageLength * lowerImageLength) return false;
  } else if (!reachesInDepth) {
    return false;
  }

  // Weighted depth can expose a bend hidden by projection and resolve a foreshortened arm.
  return imageDot + upperDepth * lowerDepth > STRAIGHT_COS
    * Math.hypot(upperImageLength, upperDepth) * Math.hypot(lowerImageLength, lowerDepth);
}

export class GestureRecognizer {
  private handedness: Handedness;
  private readonly confirmMs: number;
  private readonly stopMs: number;
  private readonly cooldownMs: number;
  private readonly minConfidence: number;
  private readonly lastCommand = { stop: -Infinity, ready: -Infinity, inspect: -Infinity };
  private lastInspectSector: Sector | undefined;
  private scale = 0;
  private timestamp = 0;
  private hold: Hold | null = null;
  private awaitingLower = false;
  private tapExtreme: number | undefined;
  private tapExtremeAt = 0;
  private tapStartedAt = Infinity;
  private tapDipped = false;
  private tapCount = 0;
  private tapConfidence = 1;

  constructor(opts: GestureOptions) {
    this.handedness = opts.handedness;
    this.confirmMs = opts.confirmMs ?? 400;
    this.stopMs = opts.confirmMs ?? STOP_MS;
    this.cooldownMs = opts.cooldownMs ?? 1200;
    this.minConfidence = opts.minConfidence ?? 0.6;
  }

  /** Current candidate and confirmation progress for UI feedback. */
  get pending(): Pending | null {
    const hold = this.hold;
    if (hold && !hold.emitted) {
      const progress = hold.duration === 0 ? 1 : Math.min(1, (this.timestamp - hold.since) / hold.duration);
      return hold.sector ? { candidate: hold.type, progress, sector: hold.sector } : { candidate: hold.type, progress };
    }
    return this.tapCount === 1 ? { candidate: 'ready', progress: 0.5 } : null;
  }

  reset(): void {
    this.clearCandidates();
    this.scale = 0;
    this.awaitingLower = false;
    this.lastCommand.stop = this.lastCommand.ready = this.lastCommand.inspect = -Infinity;
    this.lastInspectSector = undefined;
  }

  setHandedness(h: Handedness): void {
    if (h === this.handedness) return;
    this.handedness = h;
    this.reset();
  }

  /** Feed one pose frame at a time in timestamp order. */
  update(frame: PoseFrame, state: GestureState): GestureCommand | null {
    this.timestamp = frame.timestamp;
    const beforeDelivery = state === 'pre-delivery';
    if (!beforeDelivery && state !== 'held' && state !== 'inspection') {
      this.awaitingLower = false;
      return this.clearCandidates();
    }
    if (frame.landmarks.length < 33 * 4) return this.clearCandidates();

    const leftShoulder = landmark(frame, LM.lShoulder);
    const rightShoulder = landmark(frame, LM.rShoulder);
    const leftWrist = landmark(frame, LM.lWrist);
    const rightWrist = landmark(frame, LM.rWrist);
    const commonConfidence = Math.min(leftShoulder.v, rightShoulder.v, leftWrist.v, rightWrist.v);
    if (commonConfidence < this.minConfidence) return this.clearCandidates();

    const leftHip = landmark(frame, LM.lHip);
    const rightHip = landmark(frame, LM.rHip);
    const hipConfidence = Math.min(leftHip.v, rightHip.v);
    const hipsY = (leftHip.y + rightHip.y) / 2;
    let scaleConfidence = commonConfidence;
    if (hipConfidence >= this.minConfidence) {
      const torso = Math.hypot((leftShoulder.x + rightShoulder.x - leftHip.x - rightHip.x) / 2,
        (leftShoulder.y + rightShoulder.y) / 2 - hipsY);
      if (torso > 0) {
        this.scale = torso;
        scaleConfidence = Math.min(commonConfidence, hipConfidence);
      }
    }

    const handGap = distance(leftWrist, rightWrist);
    const gripThreshold = HAND_GAP_T * this.scale;
    if (this.scale > 0 && hipConfidence >= this.minConfidence
      && handGap < gripThreshold
      && leftWrist.y > hipsY && rightWrist.y > hipsY) {
      const ready = this.trackTap(((leftWrist.y + rightWrist.y) / 2 - hipsY) / this.scale,
        Math.min(commonConfidence, hipConfidence));
      if (ready) return ready;
    } else {
      this.resetTap();
    }

    if (!beforeDelivery && this.awaitingLower && leftWrist.y >= leftShoulder.y && rightWrist.y >= rightShoulder.y) {
      return this.confirm('ready', LOWER_MS, commonConfidence);
    }
    if (handGap <= gripThreshold || this.scale === 0) {
      this.hold = null;
      return null;
    }

    const nose = landmark(frame, LM.nose);
    if (nose.v < this.minConfidence) return this.clearCandidates();
    const leftElbow = landmark(frame, LM.lElbow);
    const rightElbow = landmark(frame, LM.rElbow);
    const leftArmConfidence = Math.min(leftShoulder.v, leftElbow.v, leftWrist.v);
    const rightArmConfidence = Math.min(rightShoulder.v, rightElbow.v, rightWrist.v);
    const headConfidence = Math.min(scaleConfidence, nose.v);
    const leftDown = leftWrist.y > leftShoulder.y;
    const rightDown = rightWrist.y > rightShoulder.y;

    if (beforeDelivery) {
      // Stop: one hand raised to the top of the head or above, palm up (Playability V4: the wrist had to be a quarter
      // torso above the nose with the elbow above the shoulder; the first human test never triggered it). The other
      // hand is down and the hands are apart, so the batting grip never qualifies.
      const elbowTol = STOP_ELBOW_TOL * this.scale;
      if (rightDown && nose.y - leftWrist.y >= STOP_ABOVE_NOSE * this.scale
        && leftElbow.y < leftShoulder.y + elbowTol && leftArmConfidence >= this.minConfidence) {
        return this.checkPalm(frame, 'left', leftWrist, Math.min(headConfidence, leftArmConfidence), nose.y - leftWrist.y);
      }
      if (leftDown && nose.y - rightWrist.y >= STOP_ABOVE_NOSE * this.scale
        && rightElbow.y < rightShoulder.y + elbowTol && rightArmConfidence >= this.minConfidence) {
        return this.checkPalm(frame, 'right', rightWrist, Math.min(headConfidence, rightArmConfidence), nose.y - rightWrist.y);
      }
    }

    // Both elbows must be visible to tell a single pointing arm from two extended arms.
    const inspectConfidence = Math.min(headConfidence, leftArmConfidence, rightArmConfidence);
    if (inspectConfidence >= this.minConfidence) {
      const leftExtended = armExtended(leftShoulder, leftElbow, leftWrist, this.scale,
        frame.capabilities.estimatedDepth && leftArmConfidence >= DEPTH_VISIBILITY);
      const rightExtended = armExtended(rightShoulder, rightElbow, rightWrist, this.scale,
        frame.capabilities.estimatedDepth && rightArmConfidence >= DEPTH_VISIBILITY);
      if (leftExtended && !rightExtended && rightDown && leftWrist.y >= nose.y) {
        return this.checkPoint(frame, 'left', leftShoulder, leftWrist, leftArmConfidence, inspectConfidence);
      }
      if (rightExtended && !leftExtended && leftDown && rightWrist.y >= nose.y) {
        return this.checkPoint(frame, 'right', rightShoulder, rightWrist, rightArmConfidence, inspectConfidence);
      }
    }
    this.hold = null;
    return null;
  }

  private clearCandidates(): null {
    this.hold = null;
    this.resetTap();
    return null;
  }

  private resetTap(): void {
    this.tapExtreme = undefined;
    this.tapStartedAt = Infinity;
    this.tapDipped = false;
    this.tapCount = 0;
    this.tapConfidence = 1;
  }

  private trackTap(y: number, confidence: number): GestureCommand | null {
    if (this.timestamp - this.tapStartedAt > TAP_WINDOW_MS) this.resetTap();
    if (!this.tapDipped) {
      if (this.tapExtreme === undefined || y <= this.tapExtreme
        || (this.tapCount === 0 && this.timestamp - this.tapExtremeAt > TAP_WINDOW_MS)) {
        this.tapExtreme = y;
        this.tapExtremeAt = this.timestamp;
        if (this.tapCount === 0) this.tapConfidence = confidence;
      }
      if (y - this.tapExtreme >= TAP_DIP_T - TAP_ROUNDING_T) {
        if (this.tapCount === 0) this.tapStartedAt = this.tapExtremeAt;
        this.tapDipped = true;
        this.tapExtreme = y;
      }
      this.tapConfidence = Math.min(this.tapConfidence, confidence);
      return null;
    }

    this.tapConfidence = Math.min(this.tapConfidence, confidence);
    this.tapExtreme = Math.max(this.tapExtreme ?? y, y);
    if (this.tapExtreme - y < TAP_DIP_T - TAP_ROUNDING_T) return null;
    this.tapDipped = false;
    this.tapExtreme = y;
    if (++this.tapCount < 2) return null;

    const command = this.canEmit('ready') ? this.emit('ready', this.tapConfidence) : null;
    if (!command) this.resetTap();
    // The upstroke finishes at the starting point for a potential next dip.
    this.tapExtreme = y;
    this.tapExtremeAt = this.timestamp;
    this.tapConfidence = confidence;
    return command;
  }

  private checkPalm(frame: PoseFrame, arm: Handedness, wrist: Point, confidence: number, aboveNose: number): GestureCommand | null {
    const index = landmark(frame, arm === 'left' ? LM.lIndex : LM.rIndex);
    const pinky = landmark(frame, arm === 'left' ? LM.lPinky : LM.rPinky);
    const fingerConfidence = Math.min(index.v, pinky.v);
    // Occluded fingers fall back to the raised arm with a 20% confidence penalty, but only for a hand clearly above the
    // head: one touching the head or helmet hides its fingers too.
    if (fingerConfidence < this.minConfidence) {
      if (aboveNose < STOP_OCCLUDED_ABOVE_NOSE * this.scale) return this.clearCandidates();
      return this.confirm('stop', this.stopMs, confidence * 0.8, arm);
    }
    if (index.y >= wrist.y || pinky.y >= wrist.y) return this.clearCandidates();
    return this.confirm('stop', this.stopMs, Math.min(confidence, fingerConfidence), arm);
  }

  private checkPoint(frame: PoseFrame, arm: Handedness, shoulder: Point, wrist: Point,
    armConfidence: number, confidence: number): GestureCommand | null {
    // The shoulder-to-wrist delta in toBody's raw, unmirrored coordinates.
    const u = (wrist.x - shoulder.x) / this.scale * (this.handedness === 'right' ? -1 : 1);
    const d = depthDelta(shoulder, wrist, this.scale, frame.capabilities.estimatedDepth);
    if (Math.abs(u) < 0.45 && (Math.abs(d) < DEPTH_REACH_T || armConfidence < DEPTH_VISIBILITY)) {
      return this.clearCandidates();
    }

    const bearingDeg = Math.atan2(u, d) * 180 / Math.PI;
    const previous = this.hold?.arm === arm ? this.hold.sector : undefined;
    let sector = sectorFromBearing(bearingDeg);
    if (previous && previous !== sector) {
      const fromCenter = wrapBearing(bearingDeg - SECTORS.indexOf(previous) * 45 + 180) - 180;
      if (Math.abs(fromCenter) < 22.5 + 20) sector = previous;
    }
    return this.confirm('inspect', this.confirmMs, confidence, arm, sector, bearingDeg);
  }

  private confirm(type: CommandType, duration: number, confidence: number, arm?: Handedness,
    sector?: Sector, bearingDeg?: number): GestureCommand | null {
    let hold = this.hold;
    if (!hold || hold.emitted || hold.type !== type || hold.arm !== arm || hold.sector !== sector) {
      hold = { type, since: this.timestamp, duration, confidence, arm, sector, emitted: false };
      this.hold = hold;
    } else {
      hold.confidence = Math.min(hold.confidence, confidence);
    }

    if (this.timestamp - hold.since < duration || !this.canEmit(type, sector)) return null;
    hold.emitted = true;
    return this.emit(type, hold.confidence, sector, bearingDeg);
  }

  private canEmit(type: CommandType, sector?: Sector): boolean {
    return this.timestamp - this.lastCommand[type] >= this.cooldownMs
      || (type === 'inspect' && sector !== this.lastInspectSector);
  }

  private emit(type: CommandType, confidence: number, sector?: Sector, bearingDeg?: number): GestureCommand {
    this.lastCommand[type] = this.timestamp;
    if (type === 'stop') this.awaitingLower = true;
    if (type === 'ready') {
      this.awaitingLower = false;
      this.clearCandidates();
    }
    if (sector) {
      this.lastInspectSector = sector;
      return { type, t: this.timestamp, confidence, sector, bearingDeg };
    }
    return { type, t: this.timestamp, confidence };
  }
}
