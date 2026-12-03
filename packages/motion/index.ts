import { SwingDetector, type SwingEvent as ShotSwingEvent } from '../cricket-motion/index.ts';
import {
  CALIBRATION_MAX_FRAME_MOVEMENT,
  CALIBRATION_MIN_FRAMES,
  CALIBRATION_MIN_VISIBILITY,
  adaptiveFrameAgeLimit,
  adaptivePoseGapMs,
  adaptiveTrackingTimeoutMs,
  FrameClock,
  readBody,
  StanceCalibration,
  StanceFilter,
  type BodyPoint,
  type BodySample,
} from '../motion-core/index.ts';
import type { MotionDiagnostics, MotionOptions, MotionState, MotionStatus, SwingEvent } from '../motion-sdk/index.ts';
import { createMainEngine, createPoseEngine, type PoseEngine } from '../pose-engine/index.ts';
import type { PoseResult } from '../pose-engine/protocol.ts';

export {
  CALIBRATION_MAX_FRAME_MOVEMENT,
  CALIBRATION_MIN_FRAMES,
  CALIBRATION_MIN_VISIBILITY,
  SwingDetector,
  FrameClock,
  readBody,
  StanceCalibration,
  StanceFilter,
};
export type { BodyPoint, BodySample, MotionDiagnostics, MotionOptions, MotionStatus, SwingEvent, ShotSwingEvent };

const TRACKING_TIMEOUT_MS = 350;
/** During a swing, wrists may be undetectable (motion blur) this long without abandoning the stroke or pausing play. */
const SWING_DROPOUT_MS = 600;
const SWING_TRACKING_TIMEOUT_MS = 900;
const isSwinging = (phase: string) => phase === 'backlift' || phase === 'downswing' || phase === 'follow-through';
const RECOVERY_HOLD_MS = 150;

interface MotionCallbacks {
  onSwing(event: ShotSwingEvent): void;
  onStatus(status: MotionStatus): void;
  onDiagnostic?(diagnostic: MotionDiagnostics): void;
}

interface Session {
  video: HTMLVideoElement;
  options: MotionOptions;
  abort: AbortController;
  stream?: MediaStream;
  engine?: PoseEngine;
  cancelFrame?: () => void;
  watchdog?: ReturnType<typeof setInterval>;
  clock: FrameClock;
  calibration: StanceCalibration;
  filter: StanceFilter;
  detector: SwingDetector;
  lastGood: number;
  lastMediaTime: number;
  lastTrackingCheck: number;
  recoverySince: number | null;
  recovered: boolean;
  confidence: number;
  droppedFrames: number;
  recentAges: number[];
  /** Wall-clock gaps between consecutive pose results (ms): this device's real pose interval. */
  recentIntervals: number[];
  lastArrival: number;
}

export async function listCameraDevices(): Promise<MediaDeviceInfo[]> {
  const devices = await navigator.mediaDevices?.enumerateDevices() ?? [];
  return devices.filter((device) => device.kind === 'videoinput');
}

export function cameraError(error: unknown): string {
  const name = error instanceof Error ? error.name : '';
  switch (name) {
    case 'NotAllowedError': return 'Camera permission was denied. Allow access in your browser and try again.';
    case 'NotFoundError': return 'No camera was found. Connect a camera or choose a different device.';
    case 'OverconstrainedError': return 'The selected camera is unavailable. Choose another camera and try again.';
    case 'NotReadableError': return 'The camera could not be opened. Close other apps using it and try again.';
    default: return `Camera setup failed: ${error instanceof Error ? error.message : String(error)}`;
  }
}

function cleanCausePart(value: string): string {
  return value
    .replace(/["'(\[{<]?(?:blob:)?[a-z][a-z0-9+.-]*:\/\/\S*/gi, '')
    .replace(/\S*[\\/]\S*/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Short, player-safe cause: error name and message, no URLs or file paths, max 120 characters. */
export function modelErrorCause(error: unknown): string {
  const name = cleanCausePart(error instanceof Error ? error.name : '');
  const message = cleanCausePart(error instanceof Error ? error.message : typeof error === 'string' ? error : '');
  return [name, message].filter(Boolean).join(': ').slice(0, 120).trim();
}

export class MotionController {
  private session?: Session;
  private state: MotionState = 'stopped';
  private lastStatusTime = -Infinity;

  constructor(private readonly callbacks: MotionCallbacks) {}

  get calibrationQuality(): number {
    return this.session?.calibration.quality ?? 0;
  }

  async start(video: HTMLVideoElement, options: MotionOptions): Promise<void> {
    this.release();
    const session: Session = {
      video, options: { ...options }, abort: new AbortController(), clock: new FrameClock(),
      calibration: new StanceCalibration(), filter: new StanceFilter(), detector: new SwingDetector(options.handedness, options.mode),
      lastGood: -Infinity, lastMediaTime: -Infinity, lastTrackingCheck: -Infinity, recoverySince: null,
      recovered: false, confidence: 0, droppedFrames: 0, recentAges: [], recentIntervals: [], lastArrival: -Infinity,
    };
    this.session = session;
    this.report('requesting', 'Waiting for camera permission.', true);
    if (!navigator.mediaDevices?.getUserMedia) {
      this.fail(session, 'Camera access requires a secure browser page such as HTTPS or localhost.');
      return;
    }
    const signal = session.abort.signal;
    window.addEventListener('pagehide', () => this.stop(), { signal });
    document.addEventListener('visibilitychange', () => {
      if (!session.engine || document.visibilityState !== 'hidden') return;
      this.loseTracking(session, 'Camera tracking paused while this page was hidden.');
    }, { signal });

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: {
          width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 30 },
          ...(options.deviceId ? { deviceId: { exact: options.deviceId } } : { facingMode: { ideal: 'user' } }),
        },
      });
      if (signal.aborted) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      session.stream = stream;
      for (const track of stream.getVideoTracks()) {
        track.addEventListener('ended', () => this.fail(session, 'The camera disconnected. Reconnect it and start again.'), { signal });
      }
      video.muted = true;
      video.playsInline = true;
      video.srcObject = stream;
      await video.play();
    } catch (error) {
      this.fail(session, cameraError(error));
      return;
    }
    if (signal.aborted) return;

    this.report('loading', 'Loading the local pose model.', true);
    try {
      const began = performance.now();
      let stage = 'Loading the local pose model.';
      const tick = setInterval(() => this.report('loading', `${stage} ${Math.round((performance.now() - began) / 1000)} s`, true), 1000);
      let engine: PoseEngine;
      try {
        engine = await createPoseEngine(signal, (message) => { stage = message; this.report('loading', message, true); });
      } finally {
        clearInterval(tick);
      }
      if (signal.aborted) {
        engine.close();
        return;
      }
      session.engine = engine;
    } catch (error) {
      const cause = modelErrorCause(error);
      this.fail(session, `The local pose model could not load. Reload the page and check that the local model and WASM files are available.${cause ? ` Cause: ${cause}` : ''}`);
      return;
    }
    this.calibrate();
    session.watchdog = setInterval(() => this.watchTracking(session), 100);
    this.scheduleFrame(session);
  }

  calibrate(): void {
    const session = this.session;
    if (!session?.engine) return;
    session.calibration.reset();
    session.filter.reset();
    session.detector.interrupt();
    session.recovered = false;
    session.recoverySince = null;
    session.lastTrackingCheck = performance.now();
    session.lastGood = -Infinity;
    this.report('calibrating', this.calibrationMessage(session), true);
  }

  stop(): void {
    this.release();
    this.report('stopped', 'Camera off.', true);
  }

  private release(): void {
    const session = this.session;
    this.session = undefined;
    if (!session) return;
    session.abort.abort();
    session.cancelFrame?.();
    clearInterval(session.watchdog);
    session.stream?.getTracks().forEach((track) => track.stop());
    if (session.stream && session.video.srcObject === session.stream) {
      session.video.pause();
      session.video.srcObject = null;
    }
    session.engine?.close();
  }

  private fail(session: Session, message: string): void {
    if (this.session !== session) return;
    this.release();
    this.report('error', message, true);
  }

  private report(state: MotionState, message: string, force = false): void {
    const now = performance.now();
    if (!force && state === this.state && now - this.lastStatusTime < 125) return;
    this.state = state;
    this.lastStatusTime = now;
    const session = this.session;
    this.callbacks.onStatus({ state, message, confidence: session?.confidence ?? 0,
      calibration: session?.calibration.progress ?? 0, backend: session?.engine?.backend, delegate: session?.engine?.delegate, swingPhase: session?.detector.phase });
  }

  private calibrationMessage(session: Session): string {
    return session.options.mode === 'full'
      ? 'Keep your shoulders, hands, hips and ankles in frame. Hold both hands together in your batting stance.'
      : 'Keep your shoulders and hands in frame. Hold both hands together in your batting stance.';
  }

  private scheduleFrame(session: Session): void {
    if (session.abort.signal.aborted) return;
    const { video } = session;
    const processFrame = (time: number, mediaTime: number) => {
      session.cancelFrame = undefined;
      void this.processFrame(session, time, mediaTime).finally(() => this.scheduleFrame(session));
    };
    if (typeof video.requestVideoFrameCallback === 'function') {
      const id = video.requestVideoFrameCallback((now, metadata) => {
        const time = metadata.captureTime;
        processFrame(time !== undefined && time > 0 && time <= now ? time : now, metadata.mediaTime);
      });
      session.cancelFrame = () => video.cancelVideoFrameCallback(id);
    } else {
      const id = requestAnimationFrame((now) => processFrame(now, video.currentTime));
      session.cancelFrame = () => cancelAnimationFrame(id);
    }
  }

  private async processFrame(session: Session, time: number, mediaTime: number): Promise<void> {
    const { video, engine, abort } = session;
    if (!engine || abort.signal.aborted || document.visibilityState === 'hidden' || video.readyState < 2
      || !Number.isFinite(mediaTime) || mediaTime <= session.lastMediaTime) return;
    session.lastMediaTime = mediaTime;
    if (!session.clock.accept(time, performance.now(), adaptiveFrameAgeLimit(session.recentAges))) {
      session.droppedFrames++;
      return;
    }
    let result: PoseResult;
    try {
      result = await engine.infer(video, time);
    } catch (error) {
      const cause = error instanceof Error ? error.message : String(error);
      if (abort.signal.aborted) return;
      if (engine.backend === 'main-thread') {
        this.fail(session, 'Camera pose inference stopped. Restart camera tracking to try again.');
        return;
      }
      engine.close();
      session.engine = undefined;
      this.loseTracking(session, `Camera tracking interrupted (${cause}). Switching to browser-thread inference.`);
      try {
        const fallback = await createMainEngine(abort.signal);
        if (abort.signal.aborted) fallback.close();
        else session.engine = fallback;
      } catch {
        this.fail(session, 'Camera pose inference stopped. Restart camera tracking to try again.');
      }
      return;
    }
    if (abort.signal.aborted || document.visibilityState !== 'visible') return;
    const frameAgeMs = performance.now() - result.frame.timestamp;
    if (result.frame.timestamp !== time) {
      session.droppedFrames++;
      return;
    }
    session.recentAges.push(frameAgeMs);
    if (session.recentAges.length > 30) session.recentAges.shift();
    const arrival = performance.now();
    if (Number.isFinite(session.lastArrival)) {
      session.recentIntervals.push(arrival - session.lastArrival);
      if (session.recentIntervals.length > 30) session.recentIntervals.shift();
    }
    session.lastArrival = arrival;
    if (frameAgeMs > adaptiveFrameAgeLimit(session.recentAges)) {
      session.droppedFrames++;
      // Too old for play, but still tells the position guide where the player is.
      this.callbacks.onDiagnostic?.({ frame: result.frame, inferenceMs: result.inferenceMs, frameAgeMs, droppedFrames: session.droppedFrames, stale: true });
      return;
    }
    this.consumePose(session, result, frameAgeMs);
  }

  private consumePose(session: Session, result: PoseResult, frameAgeMs: number): void {
    const { frame } = result;
    const { confidence, sample } = readBody(frame, session.options.mode);
    const { calibration, detector, filter } = session;
    session.confidence = confidence;
    this.callbacks.onDiagnostic?.({ frame, inferenceMs: result.inferenceMs, frameAgeMs, droppedFrames: session.droppedFrames });
    if (this.session !== session) return;

    // Fast swings blur the wrists for a few frames; tolerate that mid-swing instead of abandoning the stroke.
    const gapMs = Math.max(adaptivePoseGapMs(session.recentAges), adaptivePoseGapMs(session.recentIntervals),
      isSwinging(detector.phase) ? SWING_DROPOUT_MS : 0);
    filter.maxGapMs = gapMs;
    detector.maxGapMs = gapMs;
    if (!sample) {
      // A single missing pose is not a reset; only a gap longer than gapMs (checked on the next good pose) or the
      // watchdog timeout is.
      if (!calibration.stance) calibration.reset();
      this.watchTracking(session);
      return;
    }
    if (frame.timestamp - session.lastGood > gapMs) {
      filter.reset();
      detector.interrupt();
      session.recoverySince = null;
      if (!calibration.stance) calibration.reset();
    }
    session.lastGood = frame.timestamp;
    // Measure from when the pose ARRIVED, not when it was captured: on slow devices capture-to-result delay plus the pose
    // interval exceeded the 350 ms timeout between every pose, so tracking was declared lost (wiping calibration) each frame.
    session.lastTrackingCheck = performance.now();
    if (!calibration.stance) {
      calibration.push(sample, gapMs);
      if (!calibration.stance) {
        this.report('calibrating', this.calibrationMessage(session));
        return;
      }
    }
    const motionSample = filter.push(sample, calibration.stance);
    const swing = detector.push(motionSample);
    if (!session.recovered) {
      const nearStance = Math.hypot(motionSample.x, motionSample.y) < 0.21 && motionSample.gripSpan < 0.75;
      session.recoverySince = nearStance ? (session.recoverySince ?? frame.timestamp) : null;
      if (session.recoverySince === null || frame.timestamp - session.recoverySince < RECOVERY_HOLD_MS) {
        this.report(this.state, 'Return both hands to your calibrated batting stance.');
        return;
      }
      session.recovered = true;
    }
    this.report('ready', 'Tracking ready. Lift both hands, then swing down.');
    if (swing && this.session === session) this.callbacks.onSwing(swing);
  }

  private watchTracking(session: Session): void {
    if (!session.engine || session.abort.signal.aborted) return;
    const timeout = Math.max(adaptiveTrackingTimeoutMs(session.recentAges, TRACKING_TIMEOUT_MS), adaptiveTrackingTimeoutMs(session.recentIntervals, TRACKING_TIMEOUT_MS),
      isSwinging(session.detector.phase) ? SWING_TRACKING_TIMEOUT_MS : 0);
    if (performance.now() - session.lastTrackingCheck < timeout) return;
    this.loseTracking(session, 'Tracking lost. Move back into frame and return to your batting stance.');
  }

  private loseTracking(session: Session, message: string): void {
    session.recovered = false;
    session.recoverySince = null;
    session.lastGood = -Infinity;
    session.confidence = 0;
    session.filter.reset();
    session.detector.interrupt();
    if (!session.calibration.stance) session.calibration.reset();
    this.report('tracking-lost', message);
  }
}
