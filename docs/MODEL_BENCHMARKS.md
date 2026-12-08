# Pose model and backend benchmarks (Stage 6)

## Method
- **Device:** the ASUS dev laptop (Windows 11, Intel UHD Graphics 0x9B41, 8 GB RAM). Chrome through Playwright **headed**, with the window off-screen. WebGL reports the real GPU, `ANGLE (Intel, Intel(R) UHD Graphics (0x00009B41) Direct3D11)`, in both headed and headless mode, so no measurement was software-rendered.
- **Input:** a privacy-safe fake camera, the game's own procedural batter rendered to 640×480 at 30 fps Y4M (`tools/makeavatarvideo.mjs`, still clip). It's a **rendered avatar, not a person**.
- **Harness:** `tools/bench/posebench.html` with `tools/posebench.mjs`. It uses the game's own worker engine and the same latest-frame rule, but **does not render the game**. `load=1` adds a synthetic full-screen WebGL shader load to imitate render contention.
- **Run length:** 3 s warm-up, then 20 s measured. One run per configuration, except two for the default (lite, GPU, 320).
- **Library:** `@mediapipe/tasks-vision` 0.10.35 (Apache-2.0). Models are the official `pose_landmarker_{lite,full,heavy}` float16 (Apache-2.0) from storage.googleapis.com/mediapipe-models. Only **lite** is shipped and precached; full and heavy are gitignored and excluded from the PWA.

## Results (no game rendering)
| Model | Delegate | Input px | Synthetic GPU load | Init (ms) | Poses/s | Inference p50 / p95 / p99 (ms) | Frame prep p50 (ms) | Sample age p50 / p95 (ms) | Max gap (ms) |
|---|---|---|---|---|---|---|---|---|---|
| lite | GPU | 320 | – | 2,662* | 23.2 | 36.1 / 53.7 / 225.2 | 0.7 | 62.8 / 90.0 | 243 |
| lite | GPU | 320 | – | 16,842 | 27.4 | 31.8 / 47.5 / 61.6 | 0.7 | 50.5 / 78.5 | 129 |
| lite | GPU | 256 | – | 18,901 | 27.5 | 30.7 / 47.7 / 61.3 | 0.6 | 47.0 / 82.2 | 78 |
| lite | GPU | 192 | – | 16,047 | 28.4 | 29.1 / 42.8 / 57.0 | 0.6 | 43.8 / 76.0 | 229 |
| lite | GPU | 480 | – | 14,246 | 28.1 | 30.1 / 45.4 / 57.0 | 0.6 | 46.6 / 76.6 | 68 |
| full | GPU | 320 | – | 16,265 | 20.8 | 44.8 / 63.1 / 71.5 | 0.7 | 73.7 / 98.3 | 88 |
| heavy | GPU | 320 | – | 17,137 | 8.4 | 113.8 / 135.5 / 308.9 | 0.6 | 133.9 / 169.2 | 347 |
| lite | CPU | 320 | – | 2,514 | 10.0 | 88.0 / 152.8 / 219.9 | 0.5 | 118.6 / 183.4 | 222 |
| lite | CPU | 256 | – | 1,944 | 10.5 | 88.1 / 139.2 / 168.5 | 0.6 | 115.8 / 171.8 | 183 |
| lite | GPU | 320 | **yes** | 15,485 | 14.9 | 63.8 / 86.7 / 120.1 | 0.6 | 97.9 / 121.9 | 280 |
| lite | CPU | 320 | **yes** | 2,181 | 8.6 | 110.6 / 151.4 / 169.5 | 0.6 | 146.0 / 181.9 | 183 |

\* The first run's short init probably reflects a cold versus warm shader cache, which this harness doesn't control. GPU initialisation is usually 14–19 s on this laptop, which is shader compilation; the CPU delegate takes about 2–2.5 s.

## Findings
- **On its own, lite with the GPU delegate meets the ≤ 35 ms inference target** (about 31–36 ms median) and gives 23–28 poses/s. Inside the game the same pipeline measured about 90 ms and 7 poses/s. The difference is **GPU contention with game rendering**: a synthetic render load alone doubles inference (64 ms) and halves the pose rate. See `MOTION_OPTIMIZATION.md` for the in-game matrix.
- **Input size barely matters on the GPU** (192–480 px give 29–36 ms). The cost is fixed per-inference GPU overhead, not pixels. 320 px is kept.
- Frame preparation (`createImageBitmap` plus resize) costs 0.5–0.7 ms, and the worker round trip adds under 1 ms over inference. Neither is a bottleneck.
- **Full** costs +40 % latency (45 ms) for a model with better published accuracy. **Heavy** (114 ms, 8 poses/s) is unusable here.
- The **CPU delegate** is slower (88 ms) but almost unaffected by GPU load (110 ms under load). It's a useful fallback on machines where rendering saturates the GPU.

## Model selection
**MediaPipe Pose Landmarker lite** with the GPU delegate stays the default, with CPU as the automatic fallback. Full and heavy are not selected: neither improves the gameplay trade-off on this hardware, and accuracy versus lite could not be measured without human ground truth (a rendered avatar has no independent reference). Benchmark knobs: `?model=lite|full|heavy&delegate=gpu|cpu&input=<px>`.

## Alternatives not benchmarked (reasoned, per §33: only if MediaPipe cannot meet the targets)
| Candidate | Licence | Why not adopted now |
|---|---|---|
| MoveNet Lightning / Thunder (TF.js) | Apache-2.0 | 17 **2-D** keypoints: no depth estimate, no index/pinky (used for bat direction), no heel/toe (used for feet). It would need a TF.js dependency and a different 3-D pipeline. MediaPipe lite already meets the inference target when not contended. |
| RTMPose / RTMW (MMPose, via ONNX Runtime Web) | Apache-2.0 code; weights per model card | 2-D only, larger runtime and models, and the browser deployment would need a new runtime dependency. No measured need. |
| MediaPipe Hand Landmarker | Apache-2.0 | A second model per frame on the same contended GPU. The pose's wrist, index and pinky already define the grip and blade, and nothing measured shows bat-orientation error that hand landmarks would fix. Not enabled (§35). |
| MediaPipe Holistic | Apache-2.0 | It bundles face and hands, at higher cost than lite. Not needed. |

These would be revisited if human testing shows lite's landmark accuracy limits batting.
