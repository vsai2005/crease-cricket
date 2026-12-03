# Human webcam acceptance test (Gate 2/3) — NOT YET RUN

Nothing in this repository has been validated with a real person at a real camera. Synthetic trajectories only prove the code paths. Do not mark this gate complete until someone completes the steps below and the results are recorded with `python -m automation record-live-camera`.

## Setup (5 min)
1. `npm run dev`, open the printed URL in Chrome. Close other heavy apps (8 GB laptop).
2. Choose **Quick match** (or **Practice mode**), set Control mode = **Camera · air batting**, pick batting hand and movement mode, **Set up camera**, **Enable camera**, allow the permission prompt.
3. Stand 2–3 m from the screen, shoulders, hips and hands in frame (ankles too in full-body mode). Hold still until calibration reaches 100% (target < 15 s). Press **Face the first ball**.

## Checks (record pass/fail and notes for each)
| # | Check | Pass criterion |
|---|-------|----------------|
| 1 | Calibration time | < 15 s, no manual retry |
| 2 | Idle 5 min (talk, scratch head, stretch) | fewer than 1 false swing |
| 3 | 10 deliberate swings per shot (straight, cover, pull, sweep, defend, loft), same person, both handedness | recognised shot matches intent ≥ 90 %; direction correct ≥ 95 % |
| 4 | Step out of frame mid-delivery | game pauses; no ball/timer progress; HUD says tracking paused |
| 5 | Step back in | stays paused until **Resume**; recalibrates when asked |
| 6 | Cover the camera / unplug it | explicit recoverable message, no crash |
| 7 | Switch tab and return | camera stopped, explicit reconnect |
| 8 | Latency feel | swing → bat on screen feels immediate (target ≤ 115 ms camera-to-display) |
| 9 | Play a full over, then retry | six balls, results screen, retry resets cleanly |
| 10 | 30-minute continuous session | stays ≥ 30 FPS, no thermal throttling, no memory growth |

Camera frames never leave the device; stop all tracks on exit (verify the camera light turns off after **End session**).
