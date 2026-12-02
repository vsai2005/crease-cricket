# Local camera motion

`packages/motion` implements the game-facing `MotionController`. The pose engine runs one MediaPipe Pose Landmarker Lite model on the device. The camera requests video after the player starts it. Every track is stopped when the controller stops, the page exits, or camera setup or inference fails. Camera images and landmark frames remain in memory. The Motion Lab shows local debug values at `/apps/motion-lab/`.

The pose engine emits packed landmarks in a `Float32Array` with one monotonic timestamp per frame. A module worker runs the CPU delegate when the browser supports transferable image bitmaps and offscreen canvases. A browser-thread CPU path handles startup or runtime worker failure. The capture loop allows one inference at a time and requests the next available frame when the previous one returns. It rejects duplicate, future and stale timestamps. The browser-thread fallback can affect rendering responsiveness.

The generic motion core checks landmark confidence and calibrates a steady, two-handed stance. Compact mode uses the shoulders and wrists. Full mode also requires the hips and ankles in view. It normalizes movement by the calibrated body scale and smooths the wrist path. The separate cricket detector requires a backlift followed by a fast downswing, suppresses follow-through duplicates, and emits dimensionless power and direction. A confidence gap interrupts a pending swing. The controller reports prolonged tracking loss to the game and requires a fresh return to the calibrated stance before reporting readiness. Gameplay resumes only after the player confirms in the game UI.

## Model and WASM provenance

Google MediaPipe Pose Landmarker Lite, float16 bundle version 1 and generation `1682624738331272`. The pinned Google artifact is 5,777,746 bytes. The official model card identifies the license as Apache 2.0. [Model documentation](https://developers.google.com/edge/mediapipe/solutions/vision/pose_landmarker) · [Pinned model download](https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task) · [Model card and license](https://huggingface.co/litert-community/MediaPipe-PoseLandmarker-Lite)

Google's `@mediapipe/tasks-vision` npm package supplies the unmodified browser WASM and loader files in `public/wasm`. The installed package and local runtime files must use the same version. The project pins version 0.10.35 after a browser test observed a usage-metrics request from version 1.2.3. The older version has the module worker API and does not contain the usage logger endpoint. Apache 2.0 license text is included in `public/wasm/LICENSE`. [Upstream package](https://registry.npmjs.org/@mediapipe/tasks-vision/-/tasks-vision-0.10.35.tgz) · [Upstream license](https://github.com/google-ai-edge/mediapipe/blob/master/LICENSE) · [Google MediaPipe privacy notice](https://developers.google.com/edge/mediapipe/solutions/privacy)

| Local artifact | Bytes | SHA-256 |
| --- | ---: | --- |
| `models/pose_landmarker_lite.task` | 5,777,746 | `59929e1d1ee95287735ddd833b19cf4ac46d29bc7afddbbf6753c459690d574a` |
| `wasm/vision_wasm_internal.js` | 322,044 | `e7fd9858e8e8f221d9b96eddc11f8e077f263e0b7bbd79d3cbe882b134274f8c` |
| `wasm/vision_wasm_internal.wasm` | 11,153,617 | `6a5c64584c2ab61c763b6e204afbdbc7ce1caf7f5216187322bca8df94f646bc` |
| `wasm/vision_wasm_module_internal.js` | 322,082 | `1f1d6215324a1fe62f6742d49a3db911170987ca18ad8c1b75f1a1c82acf2b44` |
| `wasm/vision_wasm_module_internal.wasm` | 11,153,641 | `617b8e0248dbd27e9d7ece4218004eae4cefb499196d1bb4fa0e3fef21708756` |
| `wasm/vision_wasm_nosimd_internal.js` | 321,847 | `438d1fe8ff7f4d946025bc211c291543c037d8a3785ed4eee60f1f521b236296` |
| `wasm/vision_wasm_nosimd_internal.wasm` | 10,481,398 | `8a3092d34c79d3f57e6ba8592105e8a90f6b07c27891ffecd14cca428bfd3e31` |

## Verification

- `npm test -- tests/motion.test.ts` exercises synthetic stance and swing paths, stale timestamps, low confidence, interruption and cooldown. Controller tests exercise camera permission denial, a late permission grant after stopping, tracking loss and recovery, and track disconnect cleanup.
- `node apps/motion-lab/smoke.mjs` uses Chrome's synthetic camera test pattern and the locally served Vite lab. It exercises the actual MediaPipe worker and then the browser-thread fallback. It checks the model and WASM responses, tracking-loss state, absence of swing events, track release and same-origin network traffic. `MOTION_SMOKE_URL` can point to a different local dev or preview port. `MOTION_CHROME_PATH` can point to an installed Chrome executable if Playwright's bundled Chromium is unavailable.
- **The human live-camera gate is pending.** The automated checks establish code paths and state transitions. Physical swing recognition, calibration across body types and devices, playable timing, false triggers and end-to-end camera latency require a human six-ball test. The lab's inference and frame-age counters measure browser milestones. They do not measure physical bat speed or camera-to-display latency.

On December 2, 2026, all 14 focused Vitest tests passed and TypeScript compiled with no errors. Both Chrome smoke scenarios passed against a fresh Vite production preview built with version 0.10.35. Each loaded its matching WASM loader, WebAssembly binary, and Lite model with HTTP 200. Each processed the synthetic input, reported tracking loss without emitting a swing, ended all test camera tracks, and made no off-origin requests during the check.
