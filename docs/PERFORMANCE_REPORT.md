# Performance report (Stage 5, Motion V3)

Every value below was actually measured. The device and conditions are stated with each one. There are **no real-GPU or real-human numbers yet**.

## Conditions

- Dev laptop: Windows 11, Intel UHD Graphics (0x9B41), 8 GB RAM.
- Headless Chrome through Playwright, against the production build served over HTTPS (`vite preview`, port 45174).
- Fake camera: `tools/makeavatarvideo.mjs` renders the game's **own procedural batter** to a 640×480, 30 fps Y4M file. No real person appears and the file is not committed. The script covers stance, a 0.4 m sideways step, a 0.5 m camera dolly and a straight drive, and it loops.
- Free-bat practice mode with diagnostics open. Each run took six samples, 2.5 s apart, and the median is reported. Off and on runs alternated, twice each (`tools/v3perf.mjs`).
- Headless rendering is not representative of a real GPU. Inference and processing times are real for this laptop.

## Full-body tracking on vs off (same video, same session)

| Run | Body | Poses/s | Inference median / p95 (ms) | Camera→pose (ms) | Render FPS (capped 30) | Body processing (ms/frame) | JS heap (MB) |
|---|---|---|---|---|---|---|---|
| 1 | off | 6.9 | 90 / 163 | 110 | 29 | – | 34 |
| 2 | balanced | 7.9 | 88 / 150 | 109 | 30 | 0.2 | 33 |
| 3 | off | 7.3 | 96 / 195 | 116 | 29 | – | 33 |
| 4 | balanced | 7.8 | 93 / 242 | 112 | 29 | 0.2 | 33 |

Conclusion: body tracking costs about **0.2 ms per frame**. Pose rate, inference, render rate and memory differ by no more than the run-to-run noise. The batting path gets no extra inference and no extra delay.

## Other measured costs

- Pitch prediction: **0.13 ms median, 0.24 ms p95** per release (2,000 calls, Node, `predictFirstBounce` with 400 steps at most; the first, JIT-cold call took 5 ms). It runs once per delivery, never per frame.
- Engine physics step: unchanged. `tests/simPerf.test.ts` passes.

## Against the Stage 5 targets

| Target | Status |
|---|---|
| Render ≥ 30 FPS (60 preferred) | Headless: 29–30 at the camera-play cap of 30. A real GPU is **unmeasured**. |
| Pose inference ≤ 35 ms | **Not met on this laptop**: about 90 ms median with the GPU delegate, the same as before Stage 5. This is a pre-existing hardware limit, not a regression. |
| Motion-to-display p95 ≤ 115 ms | Software capture→pose median is about 110 ms. True physical motion-to-display latency is **unmeasured**: it needs a high-speed external recording (see `HUMAN_TEST.md`). Software timing is not presented as camera-to-display latency. |
| Calibration ≤ 5 s after model load | **Unmeasured** with a real person. The V2 logic needs 800 ms of stable visibility plus 8 frames for the root reference. |
| Swing F1, shot macro-F1, contact accuracy preserved | Synthetic replay: V3 bat path equals V2 within 1 cm with identical swing labels, for 12 shots × 2 hands (`tests/motionV3Batting.test.ts`). Human figures are **unmeasured**. |

## Stability

No 30-minute automated stability run was done in this stage. The body buffers are bounded: root reference 8 frames, ground fit 90 samples, 5-sample depth median, and per-channel filters with no growth. The heap stayed at 33–35 MB across the runs above. A 30-minute human run remains in `HUMAN_TEST.md`.

## Stages 5.1 / 5.2 (2026-12-04)

Same laptop and headless Chrome against the production HTTPS preview. The fake camera is the **still** avatar clip (`STILL=1 tools/makeavatarvideo.mjs`), so these runs are not like-for-like with the Stage 5 table above, which used the moving clip. The dev server was also running.

| Run | Body | Poses/s | Inference median / p95 (ms) | Camera→pose (ms) | Render FPS (cap 30) | Body (ms/frame) | Heap (MB) |
|---|---|---|---|---|---|---|---|
| 1 | off | 7.3 | 91 / 172 | 111 | 29 | – | 33 |
| 2 | balanced | 8.4 | 97 / 272 | 117 | 28 | 0.3 | 33 |
| 3 | off | 7.7 | 91 / 194 | 112 | 30 | – | 34 |
| 4 | balanced | 7.5 | 102 / 265 | 125 | 28 | 0.2 | 33 |

Medians match Stage 5. In both runs with body tracking on, the inference p95 was higher, but the body processing itself takes only 0.2–0.3 ms. This is recorded as observed and not explained; it needs a repeat on a quiet machine.

Batting path (Node, `performance.now`):
- Bat pipeline per pose: 0.024 ms median / 0.087 p95 (body off); 0.061 / 0.159 (body on). The Stage 5.2 filter change has no cost.
- Collision sweep per bat sample: 0.86 ms median / 1.39 ms p95.
- Engine step (1/60 s, live): 0.045 ms median / 0.66 ms p95.
- Pitch prediction: unchanged (0.13 ms per release).

Camera-mode render scale is 0.7. A screenshot confirmed the pitch marker is visible in camera play on desktop and on a 863×360 landscape phone (`tools/shootmarkercam.mjs`).

The 35 ms inference target and true motion-to-display latency remain Stage 6 items. Nothing here claims they were met.

## Stages 5.3 / 6 (2026-12-04)

Details are in `MOTION_OPTIMIZATION.md`. Everything was measured on the dev laptop with the rendered-avatar fake camera and real MediaPipe inference. Nothing is from a person, the MacBook Air or a phone.

### Before and after
| Configuration | Poses/s | Inference p50 / p95 (ms) | Sample age p50 (ms) | Gaps > 300 ms | Render fps | Notes |
|---|---|---|---|---|---|---|
| Stage 5.2 baseline (legacy loop, MSAA, 0.7 scale), cool machine | 5.7–7.2 | 73–82 / 140–265 | 94–111 | 3.6–11 % | 23–27 | finished poses discarded: 7–15 per 20 s |
| Stage 6 final, cool machine (6 runs) | 18.2–19.7 | 41.9–44.0 / 67–83 | 72.8–80.2 | ≤ 0.2 % | 29–30 | – |
| Stage 5.2 settings, **hot machine, back-to-back A/B** (3 runs) | 5.1–5.6 | 84–86 / 268–299 | 118–125 | 8.3–13 % | 23–25 | – |
| Stage 6 final, **hot machine, back-to-back A/B** (3 runs) | 9.7–10.0 | 72–73 / 117–252 | 140–146 | 1.8–2.6 % | 21–23 | sample age **20 ms worse** than legacy in this state |
| Inference only, no game (lite GPU) | 23–28 | 31–36 / 43–54 | 44–63 | 0 % | – | the model meets ≤ 35 ms on its own |

The same-state A/B is the fair comparison:
- **Pose rate +80 % hot (+170 % cool).**
- **Inference −15 % hot (−45 % cool).**
- Long gaps and discarded poses largely removed.
- **Sample age is a trade-off:** it improved about 20 % when cool but worsened by about 20 ms when hot. The latest-frame loop starts on a frame that waited during the previous inference. The `?fresh=1` knob trades about 30 % of the pose rate for about 15 ms less age.

Absolute numbers vary about 2× with machine state, which is not thermally controlled: the same build measured about 19 and about 10 poses/s an hour apart.

### Sustained run (`tools/soak.mjs`, 30 minutes, camera free-bat play, headed, hot machine)
- **No page errors.**
- **Heap stable:** 57 → 59 MB (range 50–79 MB, no growth trend).
- **Render 26–28 fps.**
- **Gradual decline, consistent with heat:** poses 8.9 → 8.3/s (−7 %) and inference p50 85 → 93 ms (+10 %), first 5 minutes vs last 5.
- **94 finished poses discarded over 30 minutes** for exceeding the 450 ms age limit. Gaps over 300 ms averaged 16 per minute.

This is an automated run, **not** a 30-minute human session.

### Targets
| Target | Status |
|---|---|
| Inference ≤ 35 ms | Met **without the game** (31–36 ms); **not met in game** (42 ms cool, 72 ms hot) |
| ≥ 30 reliable poses/s | **Not met** (about 19 cool, about 10 hot). The camera supplies about 30 fps, and the GPU is shared with rendering |
| Render ≥ 30 fps | 29–30 cool; 21–28 hot |
| Motion-to-display p95 ≤ 115 ms | **Unmeasured** (needs the external film); software sample age p95 is 123–146 ms cool and 216–231 ms hot |
| Fast-swing disagreement < 5 % (simulation) | About 1 % at 19 Hz and about 5 % at 10 Hz, from the simulation table. Depends on the achieved rate |
| Stationary root ≤ 2 cm | See `ROOT_TRACKING.md`, Stage 6 revalidation |
| Calibration ≤ 5 s | **Unmeasured** with a person |
