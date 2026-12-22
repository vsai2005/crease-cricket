/**
 * FreeMotionController: camera + pose engine driving the Motion SDK V2 pipeline (packages/bat-tracking).
 * No stance, no front-facing calibration: ready as soon as the player and their hands are reliably visible.
 * Emits a continuous bat pose every pose result; swing events are informational (feedback / Easy assistance).
 */
import { CameraQuality } from './quality.ts';
import { FreeTracker } from '../bat-tracking/pipeline.ts';
import type { BatPose, CalibrationHint, ControlMode } from '../bat-tracking/index.ts';
import type { NaturalSwingEvent } from '../bat-tracking/swing.ts';
import type { Strike, StrikeStage } from '../bat-tracking/strike.ts';
import { adaptiveFrameAgeLimit, adaptiveTrackingTimeoutMs, FrameClock, LatestFrameGate } from '../motion-core/index.ts';
import type { Handedness, MotionDiagnostics, MotionState, MotionStatus, MovementMode } from '../motion-sdk/index.ts';
import { createMainEngine, createPoseEngine, type PoseEngine } from '../pose-engine/index.ts';
import type { BodyMode, BodyState, WorldBody } from '../body-tracking/index.ts';
import { cameraError, modelErrorCause } from './index.ts';
import { cameraModeLabel, fullViewConstraints, type CameraRange } from './cameraMode.ts';

export interface FreeMotionOptions {
  handedness: Handedness;
  mode: MovementMode;
  control: ControlMode;
  sensitivity?: number;
  deviceId?: string;
  /** Set if the camera delivers a mirrored (selfie) image. Browser getUserMedia frames are normally not mirrored. */
  mirrored?: boolean;
  /** Motion V3 full-body tracking ('off' = Motion V2 behaviour). */
  body?: BodyMode;
}
export interface FreeStatus extends MotionStatus { hint?: CalibrationHint }
export interface FreeMotionCallbacks {
  onStatus(status: FreeStatus): void;
  /** Every trusted or untrusted bat pose, with its capture age (ms) for latency compensation. */
  onBat?(pose: BatPose, captureAgeMs: number, body: WorldBody | null): void;
  /** A frame was processed but produced no usable bat (tracking lost / another body): breaks contact sweeps. */
  onBatLost?(captureAgeMs: number): void;
  onSwing?(event: NaturalSwingEvent): void;
  /** The strike of a swing, reported before the follow-through (bat-tracking/strike.ts). */
  onStrike?(strike: Strike): void;
  onPlayerFrame?(frame: MotionDiagnostics['frame']): void;
  onDiagnostic?(diagnostic: MotionDiagnostics): void;
  /** Opt-in timing for one completed inference. No joint positions or images. */
  onTiming?(cost:{dispatchAge:number; inference:number; age:number; trusted:boolean; stale:boolean}):void;
}

type PendingFrame = { time: number; media: number; ready?: ImageBitmap; shot?: Promise<ImageBitmap | null>; captureDelay?: number };
const TRACKING_TIMEOUT_MS = 450;
const SWING_TIMEOUT_MS = 900;
const WATCH_MS = 100;
/** Stage 6: a finished pose is used if it is at most this old (ms). The physics compensates up to 500 ms; the V2 rule
 * (discard results older than max(200 ms, 1.5 x median age)) threw away completed slow inferences and doubled gaps. */
export const POST_INFERENCE_MAX_AGE_MS = 450;
/**
 * Device-relative staleness: a finished pose is used only if it is not much older than this device's typical delay
 * (1.6 x the median of recent ages), never under 250 ms and never over POST_INFERENCE_MAX_AGE_MS. Measured on the
 * Intel UHD laptop (rendered avatar): ages p50 118 ms, p95 186 ms, yet results up to 450 ms were used, each rewinding
 * the game that far (a contact registered long after the ball was seen to pass). Slow devices with a steady 300-450 ms
 * delay keep their poses (the limit follows their median).
 */
export function postInferenceAgeLimit(recentAgesMs: readonly number[]): number {
  const v = recentAgesMs.filter(Number.isFinite);
  if (v.length < 8) return POST_INFERENCE_MAX_AGE_MS;
  const s = [...v].sort((a, b) => a - b), median = s[s.length >> 1];
  return Math.min(POST_INFERENCE_MAX_AGE_MS, Math.max(250, median * 1.6));
}
/** `?pipeline=legacy` restores the V2 capture loop (wait for the next frame after each inference; adaptive 200 ms
 * post-inference discard) for A/B measurement. */
const LEGACY_PIPELINE = (() => { try { return new URLSearchParams(location.search).get('pipeline') === 'legacy'; } catch { return false; } })();
/** `?fresh=1` (measurement): after an inference, start immediately only if the pending frame is <= FRESH_MS old;
 * otherwise wait for the next camera frame (at most one frame interval). Trades a little rate for sample age. */
const FRESH_ONLY = (() => { try { return new URLSearchParams(location.search).get('fresh') === '1'; } catch { return false; } })();
const FRESH_MS = 20;

/** Capture / inference counters (Stage 6 diagnostics; never used for gameplay decisions). */
export interface PipelineStats {
  captureMs: number[]; dispatchAgeMs: number[]; captureSkipped: number;
  framesSeen: number; processed: number; droppedBefore: number; droppedAfter: number; results: number;
  /** Recent completed-pose gaps (ms), sample ages (ms) and per-stage timings (ms). */
  gaps: number[]; ages: number[]; infer: number[]; prepare: number[]; roundtrip: number[];
  /** Image-to-timestamp skew at inference dispatch (ms): the video's current frame vs the stamped frame (media time),
   * and the newest frame callback seen vs the stamped frame's time. > 0 means the image read is newer than its stamp. */
  skewMedia: number[]; skewCallback: number[];
  /** Camera mode actually delivered, e.g. "640x360 30 fps (16:9, full view)" (Mirror plan phase 1). */
  camera?: string;
  legacy: boolean;
}

export class FreeMotionController {
  readonly quality = new CameraQuality();
  readonly tracker: FreeTracker;
  private state: MotionState = 'stopped';
  private video?: HTMLVideoElement;
  private stream?: MediaStream;
  private engine?: PoseEngine;
  get delegate() { return this.engine?.delegate; }
  private abort?: AbortController;
  private clock = new FrameClock();
  private cancelFrame?: () => void;
  private watchdog?: ReturnType<typeof setInterval>;
  private lastMediaTime = -Infinity;
  private lastGood = -Infinity;
  /** Tracking counts as lost only after at least this long (ms). A stroke that is only recognised, not mirrored, can wait. */
  patienceMs = 0;
  private watchedAt = 0;
  private ages: number[] = [];
  private intervals: number[] = [];
  private lastArrival = -Infinity;
  private dropped = 0;
  private confidence = 0;
  /** Frames waiting for inference, with their pixels captured at the callback (`shot`) so image and timestamp match. */
  private gate = new LatestFrameGate<PendingFrame>();
  private static release(f: { shot?: Promise<ImageBitmap | null> } | null) { void f?.shot?.then(b => b?.close()); }
  private lastResultAt = 0;
  private newestSeen: { time: number; media: number } | null = null;
  readonly stats: PipelineStats = { captureMs: [], dispatchAgeMs: [], captureSkipped: 0, framesSeen: 0, processed: 0, droppedBefore: 0, droppedAfter: 0, results: 0, gaps: [], ages: [], infer: [], prepare: [], roundtrip: [], skewMedia: [], skewCallback: [], legacy: LEGACY_PIPELINE };

  constructor(private readonly callbacks: FreeMotionCallbacks, options: FreeMotionOptions) {
    this.tracker = new FreeTracker({ hand: options.handedness, movement: options.mode, control: options.control, mirrored: options.mirrored, sensitivity: options.sensitivity, body: options.body ?? 'off' });
  }

  /** Freeze baseline learning while a delivery is live, so sensitivity cannot drift mid-ball. */
  setFrozen(frozen: boolean) { this.tracker.frozen = frozen; }
  setSensitivity(value: number) { this.tracker.intent.sensitivity = this.tracker.strike.sensitivity = value; }
  /** Visible bat pose for render time `tMs` (short ease toward the latest pose; no extrapolation). */
  sampleBat(tMs: number) { return this.tracker.bat.sampleAt(tMs); }
  get neutral() { return this.tracker.calibration.neutral; }
  /** Motion V3: latest full-body state (null when body tracking is off). */
  get body(): BodyState | null { return this.tracker.options.body === 'balanced' ? this.tracker.fullBody.last : null; }
  /** Motion V3: latest body mapped to game-world offsets (the same mapping the bat and engine use). */
  get bodyWorld(): WorldBody | null { return this.tracker.bodyWorld; }
  /** The player confirms that the body now in view is them (after another person took the camera). */
  confirmPlayer() { this.tracker.fullBody.identity.confirm(); }
  /** Re-centre the play space on the player's current position. */
  recenter() { this.tracker.fullBody.root.recenter(); }

  async start(video: HTMLVideoElement, options: Pick<FreeMotionOptions, 'deviceId'> = {}): Promise<void> {
    this.release();
    const abort = new AbortController();
    this.abort = abort; this.video = video;
    this.report('requesting', 'Allow the camera to begin.');
    if (!navigator.mediaDevices?.getUserMedia) { this.fail('Camera access requires a secure page (HTTPS or localhost).'); return; }
    const signal = abort.signal;
    window.addEventListener('pagehide', () => this.stop(), { signal });
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') this.stop(); }, { signal });
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: {
        width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 60 }, // Playability V4: 60 where the webcam can (less blur); no minimum
        ...(options.deviceId ? { deviceId: { exact: options.deviceId } } : { facingMode: { ideal: 'user' } }) } });
      if (signal.aborted) { stream.getTracks().forEach(t => t.stop()); return; }
      this.stream = stream;
      await useFullView(stream);
      const vt = stream.getVideoTracks()[0];
      try { this.stats.camera = vt?.getSettings ? cameraModeLabel(vt.getSettings(), vt.getCapabilities?.() as CameraRange | undefined) : undefined; } catch { this.stats.camera = undefined; }
      if (signal.aborted) return;
      for (const track of stream.getVideoTracks()) track.addEventListener('ended', () => this.fail('The camera disconnected. Reconnect it and start again.'), { signal });
      video.muted = true; video.playsInline = true; video.srcObject = stream; await video.play();
    } catch (error) { if (!signal.aborted) this.fail(cameraError(error)); return; }
    if (signal.aborted) return;
    const began = performance.now();
    let stage = 'Loading the pose model.';
    this.report('loading', stage);
    const tick = setInterval(() => this.report('loading', `${stage} ${Math.round((performance.now() - began) / 1000)} s`), 1000);
    try {
      signal.addEventListener('abort', () => clearInterval(tick), { once: true });
      const engine = await createPoseEngine(signal, (m) => { if (signal.aborted) return; stage = m; this.report('loading', m); });
      if (signal.aborted) { engine.close(); return; }
      this.engine = engine;
    } catch (error) {
      clearInterval(tick);
      if (signal.aborted) return;
      const cause = modelErrorCause(error);
      this.fail(`The local pose model could not load.${cause ? ` Cause: ${cause}` : ''}`);
      return;
    }
    clearInterval(tick);
    this.tracker.reset();
    this.lastGood = performance.now();
    this.report('calibrating', 'Stand comfortably with your hands visible.');
    this.watchedAt = performance.now();
    this.watchdog = setInterval(() => this.watch(), WATCH_MS);
    this.schedule();
  }

  stop() { this.release(); this.report('stopped', 'Camera off.'); }

  private release() {
    this.abort?.abort(); this.abort = undefined;
    this.cancelFrame?.(); this.cancelFrame = undefined;
    clearInterval(this.watchdog);
    this.stream?.getTracks().forEach(t => t.stop());
    if (this.video && this.stream && this.video.srcObject === this.stream) { this.video.pause(); this.video.srcObject = null; }
    this.video = undefined; this.stream = undefined;
    this.engine?.close(); this.engine = undefined;
    this.lastMediaTime = -Infinity; this.clock = new FrameClock(); this.ages = []; this.intervals = []; this.lastArrival = -Infinity;
    FreeMotionController.release(this.gate.reset());
  }

  private fail(message: string) { this.release(); this.report('error', message); }

  private report(state: MotionState, message: string) {
    this.state = state;
    const c = this.tracker.calibration;
    this.callbacks.onStatus({ state, message, confidence: this.confidence, calibration: c.ready ? 1 : c.progress,
      backend: this.engine?.backend, delegate: this.engine?.delegate, hint: c.hint });
  }

  private lose(message: string) {
    this.tracker.intent.reset();
    this.confidence = 0;
    if (this.state !== 'tracking-lost') this.report('tracking-lost', message);
  }

  private watch() {
    if (!this.engine || this.state === 'error' || this.state === 'stopped') return;
    // While the page itself stood still no pose could arrive: that time does not count against the player.
    const now = performance.now(), stood = now - this.watchedAt - WATCH_MS;
    this.watchedAt = now;
    if (stood > WATCH_MS) this.lastGood = Math.min(now, this.lastGood + stood);
    const timeout = Math.max(this.patienceMs, adaptiveTrackingTimeoutMs(this.ages, TRACKING_TIMEOUT_MS), adaptiveTrackingTimeoutMs(this.intervals, TRACKING_TIMEOUT_MS),
      this.tracker.intent.swinging ? SWING_TIMEOUT_MS : 0);
    if (now - this.lastGood > timeout) {
      const hint = this.tracker.calibration.hint;
      this.lose(hint === 'hands' ? 'Keep your hands visible.' : 'Step back into view.');
    }
  }

  private schedule() {
    if (!LEGACY_PIPELINE) { this.watchFrames(); return; }
    const video = this.video, signal = this.abort?.signal;
    if (!video || !signal || signal.aborted) return;
    const run = (time: number, mediaTime: number) => { this.cancelFrame = undefined; this.stats.framesSeen++; void this.frame(time, mediaTime).finally(() => this.schedule()); };
    if (typeof video.requestVideoFrameCallback === 'function') {
      const id = video.requestVideoFrameCallback((now, meta) => { const c = meta.captureTime; run(c !== undefined && c > 0 && c <= now ? c : now, meta.mediaTime); });
      this.cancelFrame = () => video.cancelVideoFrameCallback(id);
    } else {
      const id = requestAnimationFrame((now) => run(now, video.currentTime));
      this.cancelFrame = () => cancelAnimationFrame(id);
    }
  }

  /**
   * Stage 6 latest-frame loop: the frame callback stays armed and only records the newest camera frame; at most one
   * inference runs; when it finishes and a newer frame has already arrived, the next inference starts immediately
   * (no wait for the following frame). A frame is never processed twice (media time is the identity).
   */
  private watchFrames() {
    const video = this.video, signal = this.abort?.signal;
    if (!video || !signal || signal.aborted) return;
    let offeredMedia = -Infinity;
    let captures = 0; // Per session. Bound async bitmap work as well as the inference queue.
    const seen = (time: number, mediaTime: number) => {
      if (signal.aborted) return;
      // A display can refresh several times per camera frame. Discard repeats
      // before allocating a resized bitmap, including on the RAF fallback.
      if (!Number.isFinite(mediaTime) || mediaTime <= offeredMedia || document.visibilityState !== 'visible') {
        arm();
        return;
      }
      this.stats.framesSeen++;
      this.newestSeen = { time, media: mediaTime };
      // Capture the pixels now (they belong to this callback's timestamp), then queue; release anything dropped.
      const engine = this.engine, video = this.video;
      if (captures >= 2) { this.stats.captureSkipped++; arm(); return; }
      offeredMedia = mediaTime;
      // A callback delayed past the hard limit cannot produce a usable pose.
      if (performance.now()-time > POST_INFERENCE_MAX_AGE_MS) {
        this.stats.droppedBefore++; this.dropped++; arm(); return;
      }
      const pending: PendingFrame = {time,media:mediaTime};
      if (engine?.capture && video && video.readyState >= 2) {
        const begin = performance.now();
        captures++;
        pending.shot = engine.capture(video).then(bitmap=>{
          pending.ready=bitmap;
          return bitmap;
        },()=>null).finally(() => {
          captures--;
          if (!signal.aborted) {
            this.stats.captureMs.push(performance.now()-begin);
            if (this.stats.captureMs.length>600) this.stats.captureMs.shift();
          }
        });
      }
      if(pending.shot && video) pending.captureDelay=(video.currentTime-mediaTime)*1000;
      FreeMotionController.release(this.gate.offer(pending));
      this.pump();
      arm();
    };
    const arm = () => {
      if (signal.aborted) return;
      if (typeof video.requestVideoFrameCallback === 'function') {
        const id = video.requestVideoFrameCallback((now, meta) => { const c = meta.captureTime; seen(c !== undefined && c > 0 && c <= now ? c : now, meta.mediaTime); });
        this.cancelFrame = () => video.cancelVideoFrameCallback(id);
      } else {
        const id = requestAnimationFrame(now => seen(now, video.currentTime));
        this.cancelFrame = () => cancelAnimationFrame(id);
      }
    };
    arm();
  }

  private pump(fromCompletion = false) {
    if (FRESH_ONLY && fromCompletion) {
      const pendingAge = this.gate.peekAge(performance.now());
      if (pendingAge !== null && pendingAge > FRESH_MS) return; // the next frame callback will pump
    }
    const f = this.gate.take();
    if (!f) return;
    const session = this.abort;
    let released=false;
    const release=()=>{
      if(released || this.abort!==session)return;
      released=true;
      this.gate.done();
      this.pump(true);
    };
    void this.frame(f.time,f.media,f.shot,f.captureDelay,f.ready,release).finally(release);
  }

  private async frame(time: number, mediaTime: number, shotPromise?: Promise<ImageBitmap | null>, captureDelay?: number, ready?:ImageBitmap, release?:()=>void) {
    const engine = this.engine, video = this.video, signal = this.abort?.signal;
    const skip = () => { FreeMotionController.release({ shot: shotPromise }); };
    if (!engine || !video || !signal || signal.aborted || document.visibilityState === 'hidden' || video.readyState < 2
      || !Number.isFinite(mediaTime) || mediaTime <= this.lastMediaTime) { skip(); return; }
    this.lastMediaTime = mediaTime;
    if (!this.clock.accept(time, performance.now(), adaptiveFrameAgeLimit(this.ages))) { skip(); this.dropped++; this.stats.droppedBefore++; return; }
    this.stats.processed++;
    const shot = ready ?? (shotPromise ? await shotPromise : null);
    const dispatchAge = performance.now()-time;
    if (signal.aborted || document.visibilityState !== 'visible' || engine !== this.engine) { shot?.close(); return; }
    // If two copies complete out of order, yield the worker to the newer
    // pixels with their own timestamp. Never wait for an unfinished copy.
    const newer=this.gate.peek();
    if(shot && newer?.ready && newer.time>time && !FRESH_ONLY){
      shot.close(); this.stats.droppedBefore++; this.dropped++; return;
    }
    // A failed copy must not silently substitute newer pixels under the old timestamp.
    if ((shotPromise && !shot) || dispatchAge > POST_INFERENCE_MAX_AGE_MS) {
      shot?.close(); this.stats.droppedBefore++; this.dropped++; return;
    }
    this.stats.dispatchAgeMs.push(dispatchAge);
    if (this.stats.dispatchAgeMs.length>600) this.stats.dispatchAgeMs.shift();
    { const push = (a: number[], v: number) => { if (Number.isFinite(v)) { a.push(v); if (a.length > 600) a.shift(); } };
      // Diagnostic only: video.currentTime minus the frame's mediaTime. On a live camera stream the two clocks differ by
      // a constant offset (~-70 ms measured both before and after the Playability V4 capture fix), so this does NOT
      // measure pixel-to-timestamp skew; with a captured shot the pixels are this callback's frame by construction.
      push(this.stats.skewMedia, shot ? (captureDelay ?? NaN) : (video.currentTime - mediaTime) * 1000);
      push(this.stats.skewCallback, this.newestSeen ? this.newestSeen.time - time : NaN); }
    let result;
    try { result = await engine.infer(video, time, shot ?? undefined); }
    catch (error) {
      if (signal.aborted) return;
      if (engine.backend === 'main-thread') { this.fail('Camera pose inference stopped. Restart the camera to try again.'); return; }
      engine.close(); this.engine = undefined;
      this.lose(`Camera tracking interrupted (${error instanceof Error ? error.message : String(error)}). Switching engines.`);
      try { const e = await createMainEngine(signal); if (signal.aborted) e.close(); else this.engine = e; }
      catch { this.fail('Camera pose inference stopped. Restart the camera to try again.'); }
      return;
    }
    if (signal.aborted || document.visibilityState !== 'visible' || result.frame.timestamp !== time) return;
    const now = performance.now(), age = now - result.frame.timestamp;
    this.ages.push(age); if (this.ages.length > 30) this.ages.shift();
    if (Number.isFinite(this.lastArrival)) { this.intervals.push(now - this.lastArrival); if (this.intervals.length > 30) this.intervals.shift(); }
    this.lastArrival = now;
    const stale = LEGACY_PIPELINE ? age > adaptiveFrameAgeLimit(this.ages) : age > postInferenceAgeLimit(this.ages);
    // Start a queued worker inference before running the game callbacks.
    // The current result stays synchronous and the next result must await
    // its own worker response. Main-thread inference cannot overlap here.
    if(engine.backend==='worker' && this.gate.peek()?.ready)release?.();
    this.callbacks.onDiagnostic?.({ frame: result.frame, inferenceMs: result.inferenceMs, frameAgeMs: age, droppedFrames: this.dropped, stale });
    const push = (a: number[], v: number | undefined) => { if (v !== undefined && Number.isFinite(v)) { a.push(v); if (a.length > 600) a.shift(); } };
    push(this.stats.infer, result.inferenceMs); push(this.stats.prepare, result.prepareMs); push(this.stats.roundtrip, result.roundtripMs);
    if (stale) {
      this.callbacks.onTiming?.({dispatchAge,inference:result.inferenceMs,age,trusted:false,stale:true});
      this.dropped++; this.stats.droppedAfter++; return;
    }
    this.stats.results++; push(this.stats.ages, age);
    if (this.lastResultAt > 0) push(this.stats.gaps, now - this.lastResultAt);
    this.lastResultAt = now;
    const out = this.tracker.push(result.frame);
    this.quality.record(result.frame, now, out.pose);
    this.callbacks.onTiming?.({dispatchAge,inference:result.inferenceMs,age,trusted:!!out.pose?.trusted,stale:false});
    if (!out.full || out.full.identity.accept) this.callbacks.onPlayerFrame?.(result.frame);
    if (!out.pose) this.callbacks.onBatLost?.(age);
    if (out.full?.identity.state === 'confirm') {
      this.confidence = 0;
      this.report('tracking-lost', 'Someone else is in view. Press Confirm (C) if that is you, or step back into your spot.');
      return;
    }
    this.confidence = out.pose?.confidence ?? 0;
    if (out.pose) this.callbacks.onBat?.(out.pose, age, out.full ? this.bodyWorld : null);
    if (out.pose?.trusted) this.lastGood = now;
    const c = this.tracker.calibration;
    if (!c.ready) { this.report('calibrating', c.hint === 'hands' ? 'Keep your hands visible.' : c.hint === 'step-in' ? 'Stand comfortably in view.' : 'Hold on…'); return; }
    if (out.pose?.trusted && this.state !== 'ready') this.report('ready', 'Ready to play. Swing naturally.');
    if (out.strike) this.callbacks.onStrike?.(out.strike);
    if (out.event) this.callbacks.onSwing?.(out.event);
  }
  /** What the hands are doing now: a lifted or fast hand may be the start of a stroke. */
  get strikeStage(): StrikeStage { const s = this.tracker.strike.stage; return s === 'still' && this.tracker.intent.swinging ? 'up' : s; }
}

/** Re-apply the sensor's native aspect when the browser cropped it (see cameraMode.ts). Best effort: a camera that
 * refuses keeps the first mode. */
async function useFullView(stream: MediaStream) {
  const track = stream.getVideoTracks()[0];
  if (!track?.getCapabilities || !track.getSettings || !track.applyConstraints) return;
  try {
    const c = fullViewConstraints(track.getCapabilities() as CameraRange, track.getSettings());
    if (c) await track.applyConstraints({ ...c, frameRate: { ideal: 60 } });
  } catch { /* keep the first mode */ }
}
