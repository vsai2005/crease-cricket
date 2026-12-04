# Motion V3: full-body tracking (Stage 5)

Motion V3 adds full-body movement on top of Motion SDK V2 with an ordinary webcam or phone camera. It uses no extra model, no cloud inference, and no new dependency. Everything runs in the browser that opens the game.

Status: implemented and tested on synthetic data and real MediaPipe inference of a rendered avatar. **Not yet accepted by a human tester** (see `docs/HUMAN_TEST.md`).

## Pipeline

One pose-inference result per camera frame feeds every stage. Stages 1–3 and 11–14 already existed in V2 and are unchanged.

| # | Stage | Where |
|---|-------|-------|
| 1 | Camera capture (latest frame only; stale frames dropped) | `packages/motion/free.ts` |
| 2 | Pose inference: MediaPipe Pose Landmarker **lite**, numPoses 1, worker + GPU delegate where available | `packages/pose-engine` |
| 3 | Landmark filtering (One Euro for the bat; slow channels for the body) | `bat-tracking`, `body-tracking/track.ts` |
| 4 | Player identity gate | `body-tracking/identity.ts` |
| 5 | Body-relative motion (bat grip and direction, V2) | `bat-tracking/index.ts` |
| 6 | Root position | `body-tracking/root.ts` (see `ROOT_TRACKING.md`) |
| 7 | Head pose, torso and hip orientation | `body-tracking/retarget.ts` |
| 8 | Full-body retargeting onto the rig | `apps/web/src/poses.ts` `poseBatterBody`, `rig.ts` (see `FULL_BODY_RETARGETING.md`) |
| 9 | Foot contact | `body-tracking/feet.ts` (see `FOOT_LOCKING.md`) |
| 10 | Ground alignment and foot locking | `feet.ts`, root ground fit |
| 11 | Virtual bat (V2, plus root offset) | `bat-tracking` `batToWorld` |
| 12 | Gestures (V2/Stage 4, unchanged) | `packages/gestures` |
| 13 | Character rendering | `apps/web/src/stadium.ts` |
| 14 | Authoritative physics (V2) | `packages/cricket` |

`FreeTracker.push` (`bat-tracking/pipeline.ts`) runs, in order: unmirror → identity gate → body tracker (root, feet, orientation, wrists) → V2 bat pose → `pose.root`. The body stages take 0.2 ms per frame (measured). They do not delay the bat, and they add no confirmation delay to batting.

## The one coupling: `BatPose.root`

The V2 grip is measured relative to the **shoulder midpoint**. V3 measures how far that point has moved from the reference, in world metres: `toWorld(state).bat`. That offset is stored on the bat pose from the same camera frame, and `batToWorld` adds it **once**, after the arm reach clamp. Rendering and physics both call `batToWorld` on the same pose, so the visible bat, the hands, the collider, the contact point and the bat trajectory all share one transform. The body never moves the bat: if a limb cannot reach, the limb gives.

Measured correction: in V2 the body scale is frozen during swings and deliveries, so a 0.5 m step toward the camera inflated the grip by 7 cm sideways and 13 cm downward. In body mode the frozen scale is multiplied by the ratio of the root estimator's filtered scale, which crouching, turning and leaning don't affect. Residual: about 5 cm vertical from camera tilt, because the horizon is not learned while frozen.

## Coordinate conventions

- **Camera frame** (body tracking): x = camera right (raw, un-mirrored image +x), y = up, z = away from the camera. Metres, relative to the reference set at calibration.
- **Body frame** (V2 bat): u = off side, v = up, d = toward the camera, in torso lengths.
- **Game world**: metres; ball travels +z toward the striker, whose stumps are at z = 10.06; a right-hander's off side is +x. The camera stands at the bowler's end, so **world x = −camera x, world z = +camera z**. This holds for both batting hands.
- **Character frame**: the rig faces local +Z, and the batter root faces the bowler (rotation π). Body turns: 0 = facing the bowler, negative = toward the character's right. Camera yaw ψ maps directly to the character turn.

## Modes and settings

- **Body tracking**: `Bat only` (**default**, `off` = exact V2 behaviour) or `Full body (beta)` (`balanced`). Set it in Settings or with the URL parameter `?body=off|balanced`. The choice is stored in `localStorage` (`crease.bodyMode`).
  - **Why it is off by default:** on real MediaPipe inference of a perfectly still (rendered) body, sideways bat drift was 0 cm and vertical 0.9 cm. Depth, however, re-settled twice in 16 s, by up to about 13 cm, because torso-length depth noise is about ±5 % of the distance. That exceeds the 1–2 cm stationary bar, so Full body stays opt-in until the human test confirms it feels right. An `enhanced` level with extra models was **not** added: no measurement justified the extra inference (see Model selection).
- Compact framing (legs out of view): root, torso and head still track, and the feet fall back to the bat-driven stance.
- Easy/Natural, sensitivity, handedness, Compact/Full and free-bat practice are unchanged.

## Model selection

The existing MediaPipe Pose Landmarker **lite** model is kept; its 33 landmarks already include the ears, eyes, nose, wrists, index and pinky fingers, heels and toes.

- Head: ears and eyes are enough for yaw, pitch and roll, so the Face Landmarker was not added.
- Hands: the wrist, index and pinky landmarks drive the grip and a free hand. The Hand Landmarker (21 points per hand) was not added: per-finger tracking is not claimed, and the fingers keep the grip curl.
- Holistic and Heavy were not benchmarked or enabled. Inference already takes about 90 ms per pose on the dev laptop's Intel UHD GPU (see `PERFORMANCE_REPORT.md`), so adding models would cut the bat's update rate. The spec forbids that.

## Calibration

The sequence: enable the camera → detect the player → V2 auto-calibration (shoulders and a hand visible for 800 ms) → **root reference** = mean of the first 8 accepted frames → ground fit learned online → play. There is no T-pose, required stance or practice swing. The play area can be re-centred from the Motion Lab. Calibration time on real hardware is **unmeasured** (human test).

## Filtering parameters

| Channel | One Euro (min cutoff, beta) | Deadband | Max rate |
|---|---|---|---|
| Bat grip / direction | 1.6, **3** / 1.2, **2.5** (Stage 5.2; was 0.5 / 0.4) | – | – |
| Root pelvis x, y | 1.0, 0.8 | 12 mm | 3 / 2 m/s |
| Root pelvis z (depth) | Stage 5.3 **evidence-gated** (`DepthGate`): moves only on a 15 cm change in the 0.5 s median that lasts 300 ms, with a matching torso shape and no swing; see `ROOT_TRACKING.md` | – | 2.5 m/s |
| Lean vector (shoulders − pelvis; bat = pelvis + lean) x, y / z | 1.4, 0.8 / 0.8, 0.5 (z from median-of-5 relative z × 0.6) | 15 mm / sticky 6 cm | 4 / 3 m/s |
| Hip / shoulder yaw | 1.2, 0.5 / 1.6, 0.6 | 2° | 400 / 500 °/s |
| Lean | 1.2, 0.5 | 1.5° | 250 °/s |
| Head yaw / pitch / roll | 1.4, 0.6 | 2° | 500 / 300 / 300 °/s |
| Foot position (for speed) | 2.0, 0.4 | – | – |

A **sticky** deadband holds its output until the filtered input leaves the band. It then follows the input fully, with no lasting lag offset, and settles again only once the input stops changing. The slew time step is capped at 50 ms, so after a tracking gap the output catches up at the normal rate instead of jumping. Batting responsiveness is unchanged: the bat filters are V2's.

## Confidence and tracking states

- Landmark visibility of 0.5 or more is reliable (V2's `MIN_VISIBILITY`); ankles need 0.55. A bat sample is trusted at 0.6 or more (V2's `TRUST_MIN`). **Untrusted samples can never create contact**, and that is tested with the root placing the bat in the ball's line.
- `JointTrack` gives every channel one of four states: **tracked**; **estimated** (hidden for less than 250 ms, last value held); **unavailable** (less than 1000 ms, confidence falling); **lost**. There is no forward prediction: a held value is the last reliable one.
- Identity: a frame whose shoulder midpoint jumps more than 0.35 + 5·dt torso lengths (dt capped at 0.2 s), or whose torso scale changes more than 12 % + 80 %·dt, is rejected. Scale is compared only like-for-like: hip-based with hip-based, nose-based with nose-based. Hips flickering at the frame edge used to cost 52 of 79 bat frames; a test now checks that body on equals body off. Measured on real inference of a one-person video: 0 rejected frames in 115 + 94 poses. A rejected frame cannot move the bat. If another body stays in view for 900 ms while the player is absent, the game asks for **Confirm (C)**. There is no face recognition, and nothing is stored beyond the session.
- Tracking loss pauses play through the existing V2 status and watchdog. Short gaps do not ask for recalibration.

## Limitations (honest list)

- Monocular depth is an estimate. Its metric scale depends on the assumed torso length (0.5 m) and field of view (50° vertical). Another camera or body size scales the movement but keeps its direction.
- MediaPipe's relative z is noisy. It is down-weighted and bounded for leans, ankle depth and wrists.
- When a batter stands side-on, the back foot is often hidden behind the front leg (measured: tracked in 25 of 91 poses on the avatar video).
- The pelvis height carries a few cm of bias from camera tilt until the ground fit has learned the horizon, which needs some forward or backward movement.
- Running between wickets stays automatic. Physical movement only applies near the crease, within `PLAY_SPACE` (x ±1.0 m, z −1.3…+0.45 m, crouch ≤ 0.55 m).
- The camera cannot detect furniture or other obstacles. The edge warning only reports the camera's field of view.
- No real-human accuracy, latency or stability figure exists yet. All results so far are synthetic or from a rendered avatar.

## Stage 5.3 / 6 updates
- Root depth is evidence-gated: still-body spread 17.4 cm → 0.000 m on real inference. See `ROOT_TRACKING.md`.
- Feet need 12 cm of real movement to release, and visibility ≥ 0.7 to be (re)acquired. See `FOOT_LOCKING.md`.
- Capture uses a latest-frame loop, and camera play renders without MSAA at 0.5 scale: about 19 poses/s in game on the dev laptop (was about 7). See `MOTION_OPTIMIZATION.md`.
- The full-body inference p95 difference was not reproduced in controlled runs.
- Full body remains **opt-in (beta)** until human acceptance.
