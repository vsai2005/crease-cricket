# Camera batting performance verification

Benchmarks use the generated CREASE avatar in headless Chrome, with no physical camera or phone. The 1280×720 Performance preset targets a 768×432 scene during lean camera play. A phone is optional. Manual play remains available.

## Repeat the checks

Generate the video using the instructions in [the motion refinement notes](README.md). Use a separate loopback port in this worktree. Run the browser checks sequentially. Close the local server before starting the preview on the same port.

```sh
export CRICKET_E2E_URL=http://127.0.0.1:45288
# With Vite running on that port
node tools/iphoneprobe.mjs
node tools/cameraPlay.mjs
SAMPLE_SECONDS=15 node tools/cameraPerformance.mjs
# With the production preview running on that port
node tools/cameraPerformance.mjs --match
```

The development check alternates the new desktop fielding optimization off, on, on, off. It changes one getter inside the benchmark page. Both conditions retain the other improvements. Each window has three seconds of settling time. Camera input loops without synchronization to a particular stroke. Timing is measured at the end of each Stadium.draw call. The browser can still miss a display refresh. Age covers accepted tracking results and excludes display delay. For samples longer than the pipeline history, age percentiles cover the most recent 600 accepted poses.

The production check waits for a completed ball. Its overlay reports up to 240 recent draw intervals, two seconds of trusted tracking throughput and up to 600 trusted sample ages. It is a snapshot and cannot certify an entire match or device class.

## Mac check, 20 December 2026

A production match using the generated player completed a delivery. With the full suite running, the readout at delivery completion showed 16 draws/s and 7 trusted poses/s. After the suite ended, the repeat showed 17 draws/s and 4.5 trusted poses/s. The latter had a 119 ms p95 draw interval and a 318 ms p95 age for trusted poses. Neither reached the proposed minimum of 24 draws and 14 trusted poses per second. Both samples include startup work.

Simulated iPhone and Android profiles passed pairing, reconnection, recalibration and hit signals. In the first handoff trial, a reconnected controller did not move the blade to the expected angle within 30 seconds. The final build requires a recent paired rotation and hand position before reporting phone control. On retest the vertical tip offset went from −0.69 m with the simulated phone to −0.33 m on camera alone and +0.20 m on reconnection, with no page errors. The initial timeout cannot be attributed to one cause given the varying load. A physical phone and a human player remain untested.

### Development free practice

The first run used 15 seconds per window. System load changed sharply, so the second run reversed the order with 12 seconds per window. Run the latter with `SAMPLE_SECONDS=12 node tools/cameraPerformance.mjs --reverse`. Load is the Mac's one-minute load average at the end of the window. Draw time is the median time spent inside the draw function. Hidden is the median number of detached fielder roots.

| Run | Field optimization | Draws/s | Draw time ms | Draw gap p95 ms | Trusted/s | Age p95 ms | Hidden | Load |
|---|---|---:|---:|---:|---:|---:|---:|---:|
| 1 | Off | 20.8 | 16.5 | 95.1 | 12.9 | 206.0 | 0 | 15.9 |
| 1 | On | 5.3 | 21.5 | 438.0 | 1.6 | 377.5 | 4 | 35.5 |
| 1 | On | 19.2 | 15.4 | 112.3 | 10.7 | 224.1 | 4 | 39.2 |
| 1 | Off | 21.6 | 16.1 | 78.4 | 12.7 | 202.0 | 0 | 31.7 |
| 2 | On | 29.0 | 11.8 | 48.8 | 15.1 | 140.6 | 4 | 18.5 |
| 2 | Off | 28.0 | 14.1 | 52.3 | 14.4 | 154.3 | 0 | 15.8 |
| 2 | Off | 17.8 | 20.5 | 123.5 | 10.0 | 211.4 | 0 | 14.5 |
| 2 | On | 24.0 | 11.4 | 52.6 | 18.5 | 123.4 | 4 | 12.5 |

The desktop optimization consistently detached four idle fielders in the measured view. It kept the full desktop materials and preserved active fielders. The first comparison showed a severe stall in one enabled window. In reverse order, both enabled windows had lower median draw time and better accepted age p95 than both disabled windows. Different load, tier choices, avatar phases and short samples prevent attributing a specific speedup to the change. The earlier experiment that replaced the entire desktop renderer configuration with the phone path is not representative of this implementation.

Further checks should include repeated seeded overs under stable load, a thermal run on physical phones, visual inspection of camera cuts and catches, measured motion-to-display timing, subjective swing feel and vibration. No real-player accuracy or hardware vibration result is implied.

## Consecutive production deliveries

A later run with lower system load used `node tools/cameraPerformance.mjs --match --three` and completed three balls in one session. The values are rolling snapshots taken when each result appeared. The windows overlap and include different phases of the delivery.

| Ball | Draws/s | Draw gap p95 ms | Trusted/s | Trusted age p95 ms | Load |
|---|---:|---:|---:|---:|---:|
| 1 | 21 | 111 | 11 | 253 | 11.0 |
| 2 | 27 | 59 | 11.5 | 228 | 10.0 |
| 3 | 29 | 44 | 11 | 189 | 8.4 |

By the third ball draw pacing and age met the initial targets, but all three readings remained below 14 trusted poses/s. Further work should measure the capture, worker and display intervals around release and contact in a controlled match.
