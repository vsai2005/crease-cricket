# Camera batting follow-up · 21 December 2026

## Recognition

The detector uses sustained forward hand travel to identify slow blocks in assisted play. These labels still require actual bat contact. A low finish helps separate late cuts from cuts. A marginal high finish needs a second sample to count as a loft. Finishing a stroke clears the path history, and resetting the tracker clears the previous session's timing and noise estimate.

Each replay covers both hands, 12 strokes, four sampling rates, three noise levels and three seeds. The baseline used commit `0aed7e3` and the same input parameters for each comparison. The variation flag reproduces the third set. All sets were available during development and measure regression performance on generated data.

| Set | Correct before | Correct after | Missed after | Wrong after |
|---|---:|---:|---:|---:|
| Standard | 827 | 852 | 9 | 3 |
| Alternate rates | 793 | 833 | 27 | 4 |
| Varied amplitude and duration | 785 | 840 | 13 | 11 |
| Total | 2,405 | 2,525 | 49 | 18 |

No duplicate labels or false shots in 36 simulated idle minutes. A noisy 30 Hz defensive replay with seed 83 and noise 0.018 still misses a block after tracking breaks. The reset protects against accidental hits across a gap. Four saved pose sequences from a rendered straight drive produced one straight label each, including the dim scene previously labelled as loft. Shot labels alone do not measure ball contact or input lag.

The original 72 swings passed. The movement replay produced no shots during 24 simulated steps. The 18 measurements with visible hands had maximum absolute errors per axis of 2 cm for the body and 3 cm for the grip. Six cases had no measurement and are excluded from the error calculation.

## Reproduction

Run from the worktree root with Node 24.

```sh
run_replay() {
  node --experimental-transform-types --import ./tools/ts-resolve.mjs "$@"
}
run_replay tools/motionStress.ts
run_replay tools/motionStress.ts --holdout
run_replay tools/motionStress.ts --variation
run_replay tools/motionBaseline.ts
run_replay tools/cameraReplay.ts
run_replay tools/movementReplay.ts
```

## Performance

Body mapping is shared across display frames until a new measurement arrives. The preview batches skeleton strokes and normal joint markers and skips unchanged inputs outside the lab. Frame expiry, bat expiry and size changes still invalidate the preview.

Use the [generated avatar fixture](README.md) and a loopback Vite preview for the match. The sustained free practice sampler uses the development server because the measurement counters are available there. Each window has a three-second warm-up. Use the same browser session throughout to catch tracking interruptions. These checks do not measure device temperature.

```sh
CRICKET_E2E_URL=http://127.0.0.1:45288 node tools/cameraPerformance.mjs --match --three
CRICKET_E2E_URL=http://127.0.0.1:45293 SUSTAIN_WINDOWS=4 SAMPLE_SECONDS=15 node tools/cameraPerformance.mjs
```

### Production match on the Mac

Headless Chrome with GPU pose inference used a generated player and Performance graphics. The table covers only the three delivery windows in each run. Rates are total counts divided by total observed time. Draws measure scene draws, not display presentation.

| Run | Seconds | Draws/s | Trusted poses/s | Stale results | Worst draw gap |
|---|---:|---:|---:|---:|---:|
| Before | 4.501 | 21.6 | 8.0 | 5 of 41 | 215 ms |
| After | 3.971 | 23.4 | 9.3 | 1 of 38 | 94 ms |

Individual delivery rates after the changes were 7.4, 8.2 and 12.6 trusted poses/s. All were below 14. Median pose model inference ranged from 66 to 113 ms across those deliveries. The system load was lower in the second run and the generated clip was not synchronized with ball release. A reliable speedup cannot be inferred from these short samples. The [earlier series](delivery-performance.md) also showed substantial variation.

## Browser and regression checks

The build and lint passed. Vitest reported 1,111 passing and 9 skipped tests. The first browser check for foot movement reported zero after returning control to the game's animation loop between planting and lifting. The test now drives the step synchronously in one browser callback. Two subsequent runs measured 5 cm travel and 3.5 cm lift with less than 1 mm movement at the planted foot. The test checks the rendered rig with generated coordinates.

The emulated iPhone 13 and Pixel 5 checked game hosting, pairing, reload, calibration and impact signals. A generated camera session switched from the simulated phone to camera-only control and back without page errors. Real vibration, player tracking accuracy, swing feel, sensor timing and thermal stability remain unverified.

### Short practice stability check

The same development session stayed on the minimal adaptive tier with GPU inference for all four 15-second samples. Tracking continued throughout the samples but the frame intervals varied considerably under changing system load.

| Window | Draws/s | Trusted poses/s | Draw gaps over 100 ms | 95th percentile pose age |
|---|---:|---:|---:|---:|
| 1 | 21.4 | 13.9 | 11 | 190 ms |
| 2 | 23.6 | 17.7 | 1 | 148 ms |
| 3 | 17.1 | 11.1 | 22 | 240 ms |
| 4 | 23.3 | 17.4 | 2 | 127 ms |

The browser test only requires tracking and drawing to continue in every window. Those checks passed. The 36 long draw gaps warrant further profiling under controlled load.
