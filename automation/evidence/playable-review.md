# Playable six-ball review

Scope: static source review only. No tests, build or camera session were run by this task; the controller runs `review`. Nothing here is camera-accuracy or human-acceptance evidence.

## Checked

- `AGENTS.md`, `docs/contracts.md` (v1), `docs/HANDOFF.md`.
- `packages/cricket/index.ts` and `config.ts` against the Gameplay contract.
  - Coordinates match: `BATTER_Z=9`, `BOWLER_Z=-11`, `PITCH_LENGTH=20.12`.
  - Six balls per over and a fixed 1/120 s step.
  - `swing()` returns `false` when paused, duplicated, out of range or given an invalid shot.
  - `pause()` and `resume()` keep the unresolved phase.
  - Every outcome goes through `resolve()`. Each call site returns straight after it, so I found no path with two score writes per ball.
  - Snapshot fields match the contract. Extra fields (`outcome`, `releaseTime`, `timingWindow` and so on) are optional, as the contract requires.
- `packages/motion/index.ts` against the Motion contract.
  - Camera permission is requested only in `start()`.
  - Model and WASM are loaded from `/models` and `/wasm` (`packages/pose-engine/mediapipe.ts`). `public/models/pose_landmarker_lite.task` is present.
  - Errors map to specific messages.
  - `release()` stops all tracks on stop, failure, `pagehide`, track `ended`, and permission arriving after abort.
  - `tracking-lost` is emitted by a 350 ms watchdog and when the page is hidden.
  - A fresh stance is required before swings are emitted again.
- `apps/web/src/main.tsx` integration.
  - Keyboard path: Space, Escape and digits 1–6.
  - Pause on `tracking-lost`, `error` and `stopped`. Resume is blocked until the status is `ready`.
  - Auto-bowl, results, and `saveResult`.
- Committed tests, read but not executed:
  - `tests/cricket.test.ts` covers six legal deliveries, determinism across frame schedules, the Rapier path, duplicate or stale swings, and pause with a buffered stroke.
  - `tests/motion.test.ts` covers timestamp rejection, calibration, swing detection, permission denial, track release and tracking loss. These are mock-based.
  - `tests/e2e/game.spec.ts` covers a keyboard over to the results screen, mobile setup, and a camera permission denial through a stubbed `getUserMedia`.

## Findings

1. **Missing referenced report.** `docs/HANDOFF.md` tells readers to read `docs/TEST_REPORT.md` for actual validation, but that file is not in the repository. There is no committed test report, so validation claims can't be checked from the docs. The controller's logs are the only evidence.
2. **Swing timestamp ignored (`apps/web/src/main.tsx`, `connect()`).** `onSwing` calls `engine.current.swing(...)` at callback time and discards `e.timestamp`. The camera frame age, inference latency and the 350 ms watchdog all add delay that the game does not correct for. Timing quality in camera mode will therefore lag the true swing. Only a live webcam can show how large the lag is, and that has not been measured.
3. **Camera shot mapping is coarse (`main.tsx`).** Direction maps to only `cover`, `pull` or `straight`. `sweep`, `defend` and `loft` are reachable only from the keyboard. This is consistent with the "Motion assisted" label, but the blueprint expectation for shot variety by camera is unverified.
4. **Pause gaps.**
   - `onStatus` pauses the game only for `tracking-lost`, `error` and `stopped`. A `calibrating` status mid-over does not pause it, though that state is only reachable through `calibrate()` or reconnect.
   - Closing Settings does not resume a game paused by opening it. The user must press Resume, which is safe but easy to miss.
5. **Visible-state telemetry in render (`main.tsx`).** `telemetry.current.snapshot()` is called twice on every render, on top of the 80 ms `setSnap` cadence. This is a minor performance cost, not a correctness issue.
6. **Model load errors lose their cause (`packages/motion/index.ts`).** The `catch` around `createPoseEngine` drops the underlying error, so a missing WASM file and a corrupt model give the same message. The message does point the user at the local files.
7. **E2E scoring assertion is weak.** `tests/e2e/game.spec.ts` only checks that the score is greater than 0 and that six balls were recorded. It injects keydown events timed from `data-time` and `data-contact`. That is keyboard evidence only, not motion evidence.

I found no contract violation in `CricketGame` or `MotionController`.

## Remaining

- **Gate 2 (live webcam acceptance) is pending and was not attempted.** A human with a real camera must check:
  - calibration;
  - swing detection with both handednesses and both modes;
  - latency, which relates to finding 2;
  - tracking-lost, pause and resume;
  - that camera tracks stop on exit.

  No camera measurement exists in this repository.
- The controller still needs to run `npm run lint`, `npm test` and `npm run build`, plus the serialized Playwright run. I did not run them and make no claim about their results.
- Decide whether to address finding 1 (add or correct `docs/TEST_REPORT.md`) and finding 2 (use `e.timestamp` for latency compensation). Both are outside this task's permitted files.
