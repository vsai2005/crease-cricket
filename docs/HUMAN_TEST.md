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

---

# Stages 5.1 + 5.2 acceptance: bowling and batting refinement — NOT YET RUN

Setup is as for Stage 5: `npm run mobile` on the laptop, then open `https://<laptop-ip>:45174` on the MacBook Air or phone. Use Camera · air batting. Settings → **Time between balls = Normal**. For the comparison in step 22, the previous build is tag `stage5.1-baseline`.

| # | Do | Note (pass / fail + what you saw) |
|---|----|------|
| 1 | Start **Easy** mode (Control mode Easy). Quick match, Club | |
| 2 | Watch the bowler before the ball: they stand at the top of the mark | Enough time to get ready? |
| 3 | Watch the run-up | Readable? Too long / short? Any sliding or jumping? |
| 4 | Watch the bowling action | Does it look connected to the run-up? |
| 5 | Watch the release | Does the ball leave the hand, not appear from nowhere? |
| 6 | Judge the incoming ball | Enough time to react? (Easy uses a slower pace band) |
| 7 | Pitch marker (Settings → Ball pitch marker = Auto) | One ring at the bounce; gone after the bounce |
| 8–12 | Straight drive, cover drive, pull, defensive block, scoop | Contact when the visible bat meets the ball? Direction follows the bat? |
| 13 | Partial swing (start a drive, stop half-way) | A miss unless the bat is in the line |
| 14 | Stop a swing mid-way in the ball's line | Should block |
| 15 | Hold the bat still in the line | Should block softly, without a fast swing |
| 16 | Try to edge it (bat angled, ball near the edge) | Edge sound; ball deflects |
| 17 | Different speeds: Practice, Club, Pro | Each readable and fair for its level? |
| 18 | Spin: Settings is not needed. Spin appears in Practice / Club bowlers' variations; the physics diagnostics (`?physdiag=1`) show the bowler type | Slower, turning |
| 19 | Stop the bowler (hand up, or **H**) during the run-up | Bowler stops; no ball counted; ready again with **G** |
| 20 | Repeat 8–16 in **Natural** mode | Normal pace; no assistance |
| 21 | Repeat a few with **Full body (beta)** on | Batting still works while you step |
| 22 | Compare with the previous version (tag `stage5.1-baseline`) | Better / same / worse, and why |

When a ball you expected to hit is not hit, read the result line. If it says **TRACKING LOST DURING THE BALL**, the camera lost your hands; that is not a timing miss. Report specific defects with the mode, speed, shot and what you saw. Nothing here is marked accepted until a person completes it.

---

# Stages 5.3 + 6 acceptance: motion accuracy, full-body stability and latency — NOT YET RUN

Every Stage 6 number so far comes from a **rendered avatar** on the dev laptop. This test is the first real-person, real-camera, real-device check. The setup is as before: `npm run mobile` on the laptop, then `https://<laptop-ip>:45174` on the MacBook Air (then a phone). Open **Diagnostics** (the "Diag" button) and keep it open for steps 2–4 and 30: its **Pipeline** row shows camera fps, poses/s, inference p50/p95, sample age and the largest gap.

| # | Do | Record |
|---|----|--------|
| 1 | Open the game on the MacBook Air | – |
| 2 | Enable the camera | Seconds until "Loading the pose model" ends (initialisation) |
| 3 | Stand in view | Seconds from model loaded to "Ready" (calibration; target ≤ 5 s) |
| 4 | Stand naturally for 30 s (Full body (beta) **on**) | Does the batter drift or shuffle? Diagnostics: poses/s, inference p50/p95, sample age |
| 5 | Hold the bat still | Does the bat shake? |
| 6 | Move the bat slowly | Smooth? |
| 7 | Fast swing | Does the bat keep up? |
| 8 | Stop a swing midway | Stops where you stop? |
| 9–14 | Defensive block, straight drive, cover drive, pull, scoop (Quick match, Easy) | Contact when the visible bat meets the ball? |
| 15–18 | Step forward, back, sideways, diagonally (Full body on) | The batter follows (forward and back follow with about half a second of delay and ignore steps under about 15 cm) |
| 19 | Crouch | Lowers; no forward or back jump |
| 20 | Rotate the torso | Turns; no forward or back jump |
| 21–22 | Tilt and turn the head | Head follows; nothing else moves |
| 23 | Sideways batting stance | The front foot is planted and stable; the hidden back foot holds a natural stance |
| 24 | Stop-bowler gesture | Bowler stops |
| 25 | Pitch marker (Easy) | One ring, gone after the bounce |
| 26 | Different speeds (Practice, Club, Pro) | Playable? |
| 27 | Compare Bat only with Full body (beta) | Which feels better? |
| 28 | Compare with the baseline build (`git checkout stage6-baseline`, then build) or with `?pipeline=legacy&aa=1&rscale=0.7` (the old capture loop and render settings) | More responsive? |
| 29 | Repeat 4–14 on a phone | Poses/s on the phone |
| 30 | Play for 30 minutes | Poses/s and heap at the start and the end; any slowdown |

**Optional, with your approval:** measure true motion-to-display latency. Film yourself and the screen together with a phone at 120 or 240 fps. Make sharp movements (clap, bat flick, step), count the frames from your movement to the on-screen response, and repeat 10 times each for slow and fast movement. The frame interval (8.3 ms at 120 fps) is the measurement resolution. The diagnostics show *software* timing only.
