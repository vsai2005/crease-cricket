# Motion benchmark suite (Stages 5.3 / 6)

Every benchmark is reproducible from the repository. Each row states its **input category**: synthetic, rendered-avatar camera (real inference on a non-human image), or live camera (none yet).

## Inputs
| Fixture | How to make it | Category |
|---|---|---|
| Still stance clip | `STILL=1 node tools/makeavatarvideo.mjs <out.y4m>` (dev server on :45173) | rendered-avatar camera |
| Moving clip (stance, 0.4 m sideways step, 0.5 m dolly, straight drive) | `node tools/makeavatarvideo.mjs <out.y4m>` | rendered-avatar camera |
| Pinhole 3D person: steps, crouch, lean, turn, head, feet, occlusion | `packages/body-tracking/synthetic3d.ts` | synthetic |
| Body-relative bat swings (12 shots, both hands) | `packages/bat-tracking/synthetic.ts` | synthetic |
| Arc swings against a 30 m/s ball, 240 Hz ground truth | the fast-swing study (`MOTION_OPTIMIZATION.md` §5) | synthetic |

The clips contain no real person and are never committed: about 110–150 MB, regenerate them when needed. The development fixtures (tuning) were the still and moving clips plus the synthetic tests. No separate held-out evaluation clip exists yet: the human test is the first independent evaluation.

## Tools
| Tool | Measures |
|---|---|
| `tools/posebench.mjs` + `tools/bench/posebench.html` | Inference **without the game**: init time, camera fps, poses/s, inference p50/p95/p99, frame prep, round trip, sample age, gaps. Query: `model`, `delegate`, `input`, `load=1` (synthetic GPU load), `secs` |
| `tools/pipeprobe.mjs` | The same, **in game** (camera free-bat play), from `FreeMotionController.stats`: camera fps, processed/s, poses/s, dropped before and after inference, render fps, heap. Query: any game knob |
| `tools/v3trace.mjs` | Per-pose root, feet, depth-gate state and bat root, for stability analysis |
| `tools/soak.mjs` | Sustained run: one line per minute of pose rate, inference, age, gaps, render fps and heap |
| `tests/rootStability53.test.ts`, `stage6Pipeline.test.ts`, `batFilter.test.ts`, `batting52.test.ts` and others | Deterministic regression tests |

Recorded for every run: Chrome (Playwright `channel: 'chrome'`, headed with the window off-screen unless noted), `@mediapipe/tasks-vision` 0.10.35, `pose_landmarker_lite` float16, and the device (ASUS laptop, Intel UHD Graphics 0x9B41, 8 GB RAM, Windows 11).

## Results
- Inference and models: `MODEL_BENCHMARKS.md`.
- Pipeline and render contention: `MOTION_OPTIMIZATION.md`.
- Root stability: `ROOT_TRACKING.md`.
- Feet: `FOOT_LOCKING.md`.
- Sustained run: `PERFORMANCE_REPORT.md`.
