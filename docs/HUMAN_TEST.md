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

---

# Stage 5 acceptance: full-body movement (Motion V3) and ball pitch marker — NOT YET RUN

Automated tests only cover synthetic 3D people and a rendered avatar. **Stage 5 is not accepted until a person completes these checks** on the dev laptop and on the MacBook Air.

## Setup
1. On the laptop: `npm run mobile` (build + HTTPS preview on port 45174). On the MacBook Air (same Wi-Fi): open `https://<laptop-ip>:45174` and accept the local certificate warning once. Inference runs on the device that opens the page.
2. Quick match or Practice → Control mode **Camera · air batting**. Under **Settings**, set **Body tracking = Full body (beta)**. The default is Bat only. Then enable the camera. Stand 2.5–3.5 m from the camera, with your whole body in view (Full framing) if you can.
3. Free-bat practice opens the **Motion Lab** (skeleton, joint confidence, root and feet map, bat collider). Use it for checks 1–12, then a Quick match for 13–20.

## Checks (pass/fail + notes)
| # | Do | Pass when |
|---|----|-----------|
| 1 | Stand naturally for 30 s | the batter stands still; feet show planted; root map dot stays put |
| 2 | Step forward ~40 cm | batter and bat move toward the bowler by about that amount |
| 3 | Step back | batter and bat move back |
| 4 | Step left, then right | the batter moves the same way you see yourself on screen |
| 5 | Tilt your head to each side | the batter's head tilts; body and gameplay camera do not move |
| 6 | Turn your head left/right | head turns; body does not; no field-inspection command fires |
| 7 | Bend forward | batter leans; root does not jump forward or back |
| 8 | Crouch | batter crouches; bat lowers with your hands; no forward/back jump |
| 9 | Rotate your torso (hips still) | shoulders twist relative to hips |
| 10 | Natural footwork (front-foot stride, back-foot step) | feet follow; planted feet do not slide; no foot through the turf |
| 11 | Move the bat freely | visible bat, hands and collider (toggle it) stay aligned |
| 12 | Raise one hand / point | the batter raises or points that hand, and the other hand keeps the bat |
| 13 | Straight drives (10) | contact when the visible bat meets the ball |
| 14 | Defensive blocks (10) | contact; ball dies near the batter |
| 15 | Scoop shots (5) | upward contact possible |
| 16 | Stop the bowler (hand up during run-up) | the bowler stops; footwork never triggers it |
| 17 | Field inspection gestures | the views work; head turns alone do not trigger them |
| 18 | Bat while stepping forward or sideways at delivery | contact follows the moved bat |
| 19 | Watch for the yellow ring on the pitch after release (Easy mode) | one ring at the bounce point; no line or path |
| 20 | Watch the bounce | the ring disappears when the ball pitches; none appears for a full toss |
| 21 | Another person walks behind you | you keep control; if they take over, the game asks **Confirm (C)** |
| 22 | Walk out of view and back | play pauses, then resumes without full recalibration |

## Measurements to record
- Calibration time from model load to ready (target ≤ 5 s).
- Perceived responsiveness compared with `?body=off` (V2): better, same or worse.
- Optional, with approval: film the screen and yourself with a high-frame-rate phone camera (120/240 fps). Count the frames from a sharp physical movement (hand clap, step) to the virtual bat, head or body responding. That gives the true motion-to-display latency. The diagnostics panel only shows software timing.
- Jitter (does the batter shake while you stand still?), foot sliding, and recovery after occlusion.
- A 30-minute session: FPS stays at least 30, no memory growth (diagnostics), no stale or frozen batter.

Record the results in `docs/TEST_REPORT.md`, with the device, browser, lighting and distance. Do not mark Stage 5 accepted from synthetic results.
