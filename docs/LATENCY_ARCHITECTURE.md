# Latency architecture (Stage 6)

## Time reference
Everything uses one monotonic clock: the main thread's `performance.now()` in milliseconds.

| Timestamp | Source | Notes |
|---|---|---|
| Frame capture | `requestVideoFrameCallback` `metadata.captureTime` when the browser provides it and it is not in the future; otherwise the callback's `now` (presentation time) | Not every browser or camera provides a sensor capture time, so an estimate is used and documented as such |
| Frame identity | `metadata.mediaTime` | Frames are identified by media time, never by render time. A media time is processed at most once (`LatestFrameGate`). |
| Inference | measured in the worker around `detectForVideo` (`inferenceMs`) | Only durations cross the thread boundary. The capture timestamp from the main thread is passed through unchanged, so the worker's different time origin never mixes into timestamps. |
| Frame preparation, round trip | main thread (`prepareMs`, `roundtripMs`) | `createImageBitmap` plus resize, then post → result |
| Sample age | `performance.now() - captureTimestamp` when the result arrives | Includes waiting, preparation, transfer, inference and the reply |
| Physics | `batSample(..., lagSeconds = age / 1000)` → engine time `now - lag` | Latency rewind up to 0.6 s; samples older than 0.5 s are untrusted |
| Render | `requestAnimationFrame` | The bat is drawn from the latest pose, extrapolated by at most 50 ms (presentation only) |

Non-monotonic or duplicate samples are rejected: by `FrameClock` before inference, by `LatestFrameGate` on media time, and by the engine on sample time.

## Capture → inference loop
Earlier (V2, `?pipeline=legacy`), each inference waited for the **next** frame callback after it finished. That left up to one frame interval idle per inference. Results older than max(200 ms, 1.5 × median age) were **discarded after inference had completed**, which turned slow inferences into gaps twice as long.

Stage 6 (default):
- The frame callback stays armed and only records the newest frame in `LatestFrameGate`.
- At most one inference is in flight. The pending slot holds only the newest frame, so older pending frames are replaced and there is no backlog. A frame is never processed twice.
- When an inference finishes and a newer frame has already arrived, the next inference starts immediately.
- A finished pose is used if it is at most `POST_INFERENCE_MAX_AGE_MS` = 450 ms old, inside the physics' 500 ms compensation limit.
- Counters are exposed as `FreeMotionController.stats` and read by `tools/pipeprobe.mjs`: frames seen, processed, dropped before and after inference, results, gaps, ages, and per-stage times.

Simulated with a virtual camera at 33 ms per frame and 90 ms per inference (`tests/stage6Pipeline.test.ts`): the gate processes 11.1 frames/s against 10.1 for the legacy loop, idles 0 ms after an inference against 9 ms, and every processed frame is under 34 ms old when taken.

## Critical versus non-critical work
Critical work (bat pose, collider, contact) runs on every pose, before or independent of anything cosmetic. In `FreeTracker.push`:
1. identity gate
2. body tracker (root, feet, orientation: 0.2–0.3 ms per frame, measured)
3. V2 bat pose
4. root offset

Contact samples go to the engine from `onBat` the moment a pose arrives. Rendering never gates them, and the renderer reads the latest pose at its own rate. No stage waits on a cosmetic computation.

## Presentation versus physics
The physics evaluates contact at matched capture times, so presentation choices cannot create or remove hits. Displaying the bat later than the hands is a presentation error only. It is measured separately in `MOTION_OPTIMIZATION.md`.

## Measurement honesty
- **Software timing**, from capture time to result, is reported as *sample age*. It is **not** motion-to-display latency: it leaves out camera exposure and transfer before `captureTime`, and display scan-out after rendering.
- **True motion-to-display latency needs an external high-frame-rate recording** of a physical movement and the screen together (`HUMAN_TEST.md`). It has **not** been measured.
