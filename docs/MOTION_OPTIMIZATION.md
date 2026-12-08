# Motion optimisation (Stage 6)

All numbers were measured on the ASUS dev laptop (Windows 11, Intel UHD Graphics 0x9B41, 8 GB RAM) in Chrome through Playwright, **headed** unless marked otherwise. The input is the privacy-safe fake camera (the game's own rendered batter, 640×480 at 30 fps). Nothing here is from a real person or the MacBook Air. See "Input categories" at the end.

## 1. The original problem, verified
| Reported (Stage 5.2) | Re-measured at `stage6-baseline` | Input category |
|---|---|---|
| ~7 reliable poses/s | 5.7–7.2 poses/s in game (legacy loop) | rendered avatar via fake camera, real inference |
| ~90 ms inference | 72–82 ms p50 in game | same |
| ~140 ms between poses | gap p95 209–486 ms; 3.6–11 % of gaps over 300 ms; max 510–643 ms | same |
| p95 265–272 ms with full body vs 172–194 ms off | **not reproduced** (see section 4) | same |
| ~10 % fast-swing hit/miss disagreement | 10.4 % at 7 Hz (section 5) | **simulation** |
| 13 cm root-depth instability | 17.4 cm (fixed in Stage 5.3; `ROOT_TRACKING.md`) | rendered avatar, real inference |
| ~60 ms visual bat delay | display shows a pose 80–250 ms old, extrapolated by at most 50 ms (section 6) | analysis and simulation |

## 2. Where the time goes (profiling)
Per-stage timing (`tools/bench/posebench`, `tools/pipeprobe`; worker engine timings `prepareMs`, `roundtripMs`, `inferenceMs`):

| Stage | Cost | Bottleneck? |
|---|---|---|
| Camera frame availability | 28–30 fps from the fake camera; in game the frame callback ran at ~22 fps under main-thread load | minor |
| Frame preparation (`createImageBitmap` + resize to 320 px) | 0.5–0.7 ms | no |
| Transfer to the worker and reply | < 1 ms over inference | no |
| Pose inference, lite GPU, **game not running** | 31–36 ms p50, 43–54 ms p95 | no |
| Pose inference, lite GPU, **in game** | 72–82 ms p50 | **yes: GPU contention with the 3D render** |
| Same, with a synthetic full-screen WebGL load, no game | 64 ms p50 | confirms the contention |
| Waiting for the next camera frame after each inference (legacy loop) | up to one frame interval idle per inference | yes |
| Finished results discarded as "stale" after inference (legacy: older than max(200 ms, 1.5 × median)) | 7–15 per 20 s; each one doubles a gap | **yes** |
| Bat pipeline per pose / body tracking per pose | 0.02–0.06 ms / 0.2–0.3 ms | no |
| Collision sweep per bat sample | 0.86 ms p50 / 1.39 ms p95 | no |
| Engine step | 0.05 ms p50 / 0.66 ms p95 | no |

**Main bottleneck:** game rendering and pose inference share one integrated GPU. The model is fast enough by itself and already meets the ≤ 35 ms target when not contended. The pipeline lost more time by waiting for frames and by discarding finished results.

## 3. Changes and their measured effect (in game, same clip, headed)
| Configuration | Poses/s | Inference p50 / p95 (ms) | Sample age p50 (ms) | Gaps > 300 ms | Discarded after inference | Render fps |
|---|---|---|---|---|---|---|
| Stage 5.2 baseline (legacy loop, MSAA on, 0.7 scale) | 5.7 / 7.2 | 73–82 / 140–265 | 94–111 | 3.6–11 % | 7–15 | 23–27 |
| + latest-frame loop (`LatestFrameGate`) | 10.0–10.9 | 70–73 / 162–164 | 122–137 | 0–2 % | 0 | 24–27 |
| + MSAA off, 0.5 render scale (no shadow change) | 13.7–15.2 | 52–58 / 105 | 95–109 | 0 % | 0 | 29 |
| **Final Stage 6 configuration** (latest-frame loop, MSAA off, 0.5 camera-play scale; 6 headed runs) | **18.2–19.7** | **41.9–44.0 / 67–83** | **72.8–80.2** | ≤ 0.2 % | 0 | **29–30** |

Improvement against the baseline: about **+170 %** pose rate (≈7 → ≈19/s), inference **−45 %** (≈77 → ≈42 ms), sample age **−20 %** (≈100 → ≈78 ms), long gaps nearly gone, and render fps up from 23–27 to 30.

Uncertainty: the runs vary between repeats. For example, the latest-frame plus render-reduction combination measured 13.7–15.2 poses/s in one batch, and the final configuration 18.2–19.7 in a later, quieter batch. No run was thermally controlled. Ranges are reported rather than single values.

## 4. The "full-body p95 regression"
Same clip, same build and same render configuration, with warm-up before each run, 25 s per run:
- **Headed, order off/on/on/off/off/on:** p95 with full body off was 82.8, 68.8 and 75.0 ms; with it on, 74.6, 67.4 and 74.9 ms. p99 off was 227.7, 242.8 and 119.2 ms; on, 106.0, 100.0 and 106.0 ms. **No consistent effect.**
- **Headless, one pair:** off 69.8 ms, on 90.1 ms. One unrepeated outlier.

Conclusion: the Stage 5.2 difference (172–194 vs 265–272 ms) is not reproducible under controlled, alternated runs. It is consistent with run-to-run variation, since those runs were neither alternated nor warmed up. Body processing itself costs 0.2–0.3 ms per frame. Remaining uncertainty: the single headless pair, and no thermal control.

## 5. Fast-swing accuracy versus pose rate (simulation)
Method: 500 random arc swings per row, swept against a straight 30 m/s ball. Ground truth is the same swing sampled at 240 Hz. The test swing is sampled at the given rate with random phase and 6 mm landmark noise. *Simulation only.*

| Pose rate | Fast swing (10–16 rad/s): agreement / false hit / false miss | Medium swing (4–8 rad/s) | Block (< 1 rad/s) |
|---|---|---|---|
| 7 Hz | 89.6 % / 30 / 22 | 98.4 % | 99.8 % |
| 10 Hz | 94.2 % / 13 / 16 | 99.6 % | 100 % |
| 15 Hz | 98.8 % / 5 / 1 | 99.8 % | 100 % |
| 20 Hz | 99.0 % / 4 / 1 | 99.6 % | 100 % |
| 30 Hz | 99.8 % / 0 / 1 | 99.8 % | 99.8 % |
| 60 Hz | 100 % | 100 % | 100 % |

At the measured in-game rate of about 19 poses/s, the expected fast-swing disagreement is about 1 % (between the 15 and 20 Hz rows). That meets the < 5 % target and the 2 % stretch target **in simulation**. The minimum reliable rate for fast swings is about 15 Hz. Medium swings and blocks are already reliable at 7 Hz.

## 6. Visual bat delay
The displayed bat is the latest pose, extrapolated by at most 50 ms. At display time that pose is 80–250 ms old, so the bat trails the hands. **Presentation prediction was tested and rejected.** At 7 Hz, extrapolating 80–160 ms with velocity, damped on deceleration, made mid-swing tip error slightly **worse** (100.6 → 104.6 cm mean) and increased overshoot after a stop (p95 10 → 29 cm). At 15–30 Hz it improved error by at most about 1 cm. The visual delay is reduced instead by the lower sample age and higher pose rate above. The physics was never affected, because contact uses each pose at its capture time.

## 7. Rejected experiments (measured)
| Experiment | Result | Decision |
|---|---|---|
| CPU delegate in game | 3.2 poses/s, 255 ms (the CPU is busy with the game) | rejected (kept as fallback only) |
| Freshness rule (start only on frames ≤ 20 ms old) | −15 ms sample age, −30 % pose rate | rejected |
| Shadows off | no measurable gain | rejected |
| 20 fps render cap | similar pose rate, visibly choppier | rejected |
| Full model | +40 % inference (45 ms) | not selected |
| Heavy model | 114 ms, 8 poses/s | not selected |
| Presentation prediction 80–160 ms | no error reduction at 7 Hz, more overshoot | rejected (section 6) |
| Three-sample bat interpolation (Stage 5.2) | +2.5 points hit/miss, 3× timing error | rejected |

## 8. Visual-quality change
MSAA is **off by default** (`?aa=1` restores it): edges are more jagged. The renderer is created before the player chooses a control mode, so it cannot be switched per mode. Camera play renders at 0.5× pixel ratio (0.7× before). Both changes are documented here because they reduce visual quality in exchange for pose rate.

## 9. Configuration knobs (internal, for Stage 7)
| Setting | Knob |
|---|---|
| Pose model | `?model=lite\|full\|heavy` |
| Inference backend | `?delegate=gpu\|cpu` |
| Model input width | `?input=<px>` |
| Capture loop | `?pipeline=legacy`; `?fresh=1` |
| Render | `?aa=1`, `?rscale=<factor>`, `?rshadow=0`, `?rfps=<10–60>` |
| Body detail | `?body=off\|balanced` (Settings) |

Recommended for the dev laptop: the defaults (lite, GPU, 320 px, latest-frame loop, MSAA off, 0.5 camera-play scale). **The MacBook Air and phones are not measured.** Record their numbers with `tools/pipeprobe.mjs`, or with the diagnostics "Pipeline" row during the human test.

## Input categories
- **Synthetic:** landmark generators and the pinhole 3D person (unit tests, the fast-swing study).
- **Rendered-avatar camera:** the game's own batter rendered to Y4M and fed through Chrome's fake camera. This is real MediaPipe inference on a non-human image, used for every timing and root-stability number here.
- **Human gameplay:** none yet.
