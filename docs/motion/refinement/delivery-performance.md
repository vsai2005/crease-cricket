# CREASE delivery measurements

The earlier overlay combined run-up, release and play after contact. The new production probe records each run-up and delivery separately. Use a local Vite preview with a generated avatar fixture from [the motion checks](README.md). Set CRICKET_E2E_URL to that loopback URL. Run these commands one at a time.

```sh
node tools/cameraPerformance.mjs --match --three
node tools/cameraPerformance.mjs --match --three --unbatched
node tools/cameraPerformance.mjs --match --cpu
```

Only the combination of `?perf=1&probe=1` enables the additional timing collection. It logs counts and intervals to the local console. No images or joint positions are logged. Pausing, hiding the page or beginning a replay discards the interrupted window. Timing uses elapsed wall time. The game stage is the one active when a result arrives, which may differ from the stage at capture. The delivery includes the game's timing allowance. A draw counts a completed scene draw, not verified display presentation.

## Generated player, Performance graphics, headless Chrome on the Mac

The first series was measured after enabling distant player and wicket batching and before adding overlay precompilation and culling during the split step. The second series includes both of those changes. All trials use the same match seed. Each new session resets the seed but the synthetic video is not synchronized with release. The CPU trial requests the CPU backend. The initial series did not log the chosen delegate so its other runs report the requested GPU preference. The second series records the chosen backend.

All timing columns are in milliseconds. Dispatch is the age of the image at inference submission. Model is elapsed time in the inference call. Other time includes the worker round trip outside the model call and scheduling. Age is for trusted results only. Durations are medians of individual measurements and should not be added. Max gap includes the edges of the window. The first probe used the upper middle sample for even counts. The second averages the two middle samples.

| Series | Rendering | Backend | Ball | Run-up poses/s | Delivery poses/s | Draws/s | Max gap | Dispatch | Model | Other | Age | Stale / completed |
|---|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| 1 | Batched | GPU request | 1 | 16.5 | 11.3 | 27.5 | 58 | 54.5 | 69.8 | 13.5 | 140 | 0 / 14 |
| 1 | Batched | GPU request | 2 | 13.9 | 7.3 | 22.4 | 323 | 41.7 | 83.2 | 11.2 | 157.5 | 1 / 13 |
| 1 | Batched | GPU request | 3 | 13.2 | 8.5 | 23.2 | 69 | 55.9 | 80.4 | 7.9 | 154.3 | 0 / 11 |
| 1 | Original | GPU request | 1 | 12.7 | 7.8 | 25.1 | 107 | 54.7 | 97.1 | 14.8 | 161.5 | 1 / 11 |
| 1 | Batched | CPU request | 1 | 9.2 | 7.5 | 29.2 | 65 | 50.2 | 113 | 7.7 | 175.4 | 0 / 9 |
| 2 | Batched | GPU | 1 | 5.5 | 5 | 12.3 | 225 | 138.7 | 97.9 | 47.9 | 243.3 | 5 / 34 |
| 2 | Batched | GPU | 2 | 5.4 | 7.5 | 20.2 | 145 | 73.2 | 77.5 | 20 | 144 | 2 / 15 |
| 2 | Batched | GPU | 3 | 5.6 | 4.2 | 12.2 | 239 | 157.9 | 131.6 | 49.5 | 305.9 | 2 / 13 |
| 2 | Original | GPU | 1 | 5 | 4.4 | 12.8 | 169 | 121.9 | 137.9 | 32.9 | 298.7 | 2 / 11 |
| 2 | Original | GPU | 2 | 7.2 | 3.8 | 6.8 | 492 | 163.9 | 81.6 | 76.3 | 308.7 | 3 / 17 |
| 2 | Original | GPU | 3 | 4.9 | 7.3 | 14.6 | 255 | 98.8 | 73.3 | 25.2 | 196.5 | 1 / 15 |

The CPU run delivered more scene draws than trusted poses. Model processing and image age before inference both warrant attention. The GPU preference remains unchanged. The CPU measurement alone does not justify a universal device policy.

The Mac was under heavy, varying load in the second series. Both configurations exhibited long gaps. The results do not establish a reliable end-to-end speedup. Recheck on an idle system with alternating order and matched video timing. Use the existing phone fallback and manual-play checks alongside the benchmark. Real movement accuracy, motion-to-display delay, thermal stability and physical vibration require separate testing.
