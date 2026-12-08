# Test report (direct Claude Code development, 2026-12-03)

Only measured results. Nothing below validates live-camera accuracy.

## Automated
- `npx tsc --noEmit`: clean. `npm run lint`: clean. `npx vitest run`: 74 pass (animation-timing, camera-state gating, asset budgets incl. real kit materials, motion synthetic suite, offline).
- `python -m unittest tests.test_assets tests.test_automation`: pass (62 automation tests earlier in session).
- `npm run build`: passes. Playwright e2e (3): six-ball manual over + reset, mobile setup/settings, camera permission failure — pass.
- Root cause fixed for the 12 failed `hud-pause-on-calibrating` attempts: baseline `tsc` error failed the build check every time, independent of the agent's change.

## Visual (actual rendered screenshots, test-results/shots)
- Skinned batter/bowler/fielder with real kit shells (shirt, trousers, shoes, gloves, pads, helmet / cap), IK-posed. Six batting shots and bowling action reviewed at contact and follow-through. Left-handed stance reviewed.
- Stadium now renders the GLB's textured PBR grass, pitch, creases, rope.

## Performance (Intel UHD 0x9B41, Chrome, dev server, 1440x900; noisy — other processes running)
- Draw calls 121, triangles 242k per frame (was 379k before fielder LOD). 96 textures, JS heap ~128 MB.
- FPS 28–35 (avg ~32); frame p95 50 ms → **p95 does not meet the 30 FPS target**; average only barely does. poseAll 3.9 ms (was 11.3), renderer CPU submit ~13 ms.
- Pose inference latency, camera-to-display latency, swing F1, shot macro-F1, direction accuracy, false-trigger rate and the 30-min soak are **unmeasured** (need a human and camera).

## Update 2026-12-03 (session 2)
- Skinned meshes merged per character: 57 -> 8. Scene render (tools/perf3.mjs, 20 renders, gl.finish) 8-9 ms/frame with shadows (was ~17 ms). Gameplay FPS overlay showed 41-58 in screenshots. Formal p95 over a full over not yet re-measured.
- New: wicket celebration (bowler/catching fielder), run pose between wickets, visible ball in bowler's hand until release, helmet grille, cream pads, orange gloves. All reviewed in rendered screenshots (tools/shoot6.mjs). Lobby/setup/play/pause reviewed at 1440x900 and 844x390 landscape (tools/shoot7.mjs).
- Checks: tsc clean, eslint clean, vitest 74/74, vite build ok, Playwright e2e 3/3 (CRICKET_E2E_URL=http://127.0.0.1:45173).
- Held tasks: gameplay-edge-cases worktree contained no code changes (analysis only; invalid/stale/duplicate strokes already tested). Stale/duplicate/out-of-order frames and tracking-lost recovery already covered in tests/motion.test.ts. HUD accessibility: added aria-live status regions and dialog roles.

## Update 2026-12-03 (session 3: catch / throw / dismissal / grip)
- Screenshots reviewed from several angles: tools/shoot8.mjs (catch 0/1, throw k=.15/.45/.62/.9, fielder run, dismissal blend .5/1 front+back), tools/shootgrip.mjs (grip at stance, cover and pull contact).
- tools/playchase.mjs plays a real over with timed swings: observed chase > throw+ball > return > idle and a dismissal; all fielders back within 0.1 m of home; zero page errors.
- tsc, eslint, vitest 74/74, Playwright e2e 3/3 green. Scene render 10.4 ms/frame (perf3, noisy; was 8.3 before finger poses).
- Grip limitation: fingers use one shared curl axis/angle set (no per-finger fitting); verified visually for stance, cover and pull only, other shots not individually inspected at contact.
- Throw/chase are cosmetic (positions not authoritative); outfielder cannot run to far boundary ball in time so may throw late; the batter run lasts 1.5 s per leg but the result window is 1.1 s.
- Dismissal free-hand-to-helmet is not clearly visible from behind.

## Update 2026-12-03 (session 4: final corrections)
- Grip montage (tools/shootgrip.mjs, 6 shots x 2 phases x 3 angles) reviewed: both gloves stay on the handle, bat attached; some follow-through frames show hands partly hidden by the body from one angle.
- Dismissal reviewed through the actual gameplay camera (tools/shootdis.mjs): raised glove and turned head readable but small because the camera is wide.
- tools/playchase.mjs over: chase>return for boundaries, chase>throw+ball>return for a stopped ball (throw began 0 ms after result); no cancelled throws; fielders home; zero page errors.
- tsc, eslint, vitest 74/74, Playwright 3/3, vite build ok. Scene render 10.6 ms/frame (noisy).
- Remaining: batter run speed is now ~18 m/s for a single run (fits the window, not realistic); human webcam gate unrun.

## Update 2026-12-04 (camera stance / calibration on this laptop)
- Root causes found (each blocked calibration on slow devices): fixed 200 ms stale-frame limit (all frames dropped); fixed 170 ms pose-gap in StanceCalibration, StanceFilter and SwingDetector (reset every frame at <6 poses/s); tracking watchdog measured from capture time (declared lost between every pose, wiping calibration); per-frame stillness limit 0.04 shoulder-widths was below MediaPipe landmark jitter (never completed even at 30 fps).
- Fixes: device-adaptive limits (median-based, capped), watchdog on arrival time, stillness 0.15 (anchor drift still catches walking), time-based completion (8 poses over 1.5 s), guide states stance problems (hands apart/high).
- Speed: MediaPipe GPU delegate in the worker with warm-up during loading, 320 px input. Measured on this laptop (Intel UHD 0x9B41, Chrome, photo-of-player fake camera): CPU worker ~152 ms/pose ~6 poses/s -> GPU worker 60-90 ms/pose, 9-12 poses/s, capture-to-pose 74-115 ms.
- Tests: vitest 99/99 incl. stance at 30/10/4 fps with jitter, MotionController reaching ready at 120/250/400 ms pose intervals (2.2-3.6 s), swing detection at 25/8/5 poses/s. Playwright 3/3. Shot type is unreliable below ~8 poses/s (5 poses/s: detected 97 %, correct type 18 %).
- Not verified: a real person completing calibration and playing; real swing accuracy.

## Update 2026-12-04 (Motion SDK V2: free position, live bat, kinematic contact)
- Root causes of the old behaviour: shoulder-width normalisation (breaks side-on), stance calibration + return-to-stance arming (fixed position), backlift-only swing trigger, bat driven by canned shot clips, ball launched from the classifier's shot profile, two-feature threshold classifier.
- V2 (packages/bat-tracking, packages/motion/free.ts, packages/cricket/livebat.ts): torso-length scale + gravity-vertical body axes, One Euro filtering, continuous bat pose from hand centre + forearm/hand axis (orientation ESTIMATED, no physical bat), auto calibration (~0.8 s of visibility), kinematic swept bat collider with capture-time rewind and 200 ms grace, bounded response, Easy/Natural modes, free-bat practice, skeleton/bat overlay.
- Automated (vitest 137/137, Playwright 3/3, tsc, eslint): position/distance invariance, yaw 0/35/75, both hands, mirrored feed, interrupted swing, still-bat block, cross-line drive, miss, no tunnelling at 35 m/s / 30 Hz, 120 ms latency compensation, untrusted/duplicate samples, label cannot strike in Natural, bounded Easy assist, edges, 5-min false-trigger runs with REAL measured jitter (0 swings), loss/recovery without recalibration.
- Synthetic shot macro-F1 (generator and classifier written together; NOT real-human accuracy): five swing shots + scoop 0.911; hook/reverse-sweep/cut/late-cut/flick 0.736; defend label recall 0 (forward push is depth; blocks still work physically).
- Browser, still photo of the player as camera: false swings 16 -> 0 after jitter hardening; ready ~2 s after model load; match mode bowls and resolves (W) against the live bat; 0 page errors.
- Performance on this laptop during camera play (prod build, GPU worker): before render budget 3.7-4.9 poses/s, ~160 ms inference; with budget (30 fps cap, 0.7 resolution) 6.8-8.5 poses/s, ~108 ms inference, camera->pose ~125 ms, motion->display ~158 ms, game 30 FPS. Targets (35 ms pose, <=115 ms motion->display) NOT met; CPU delegate is worse (1.8 poses/s).
- Not done / not verified: MediaPipe Hand Landmarker (not evaluated: pose already GPU-bound), optional practice-swing sensitivity calibration (manual slider only), real-human accuracy, 30-min stability.

## Known limitations
- Procedural IK animation: fingers do not wrap the bat; Run is a single ping-pong jog; throw uses one pickup+overarm motion.
- Grille is simple runtime bars; kit still skin-tight/low-poly looking.
- Colab not used; see docs/GPU_BUDGET.md.

## Stage 5: Motion V3 full-body tracking and ball pitch marker (2026-12-04)

Only measured results. Synthetic and rendered-avatar results are **not** human accuracy.

### Stage 4 status found at the start
- The Stage 4 code was present and committed, and its tests passed: 384 unit tests and 3 e2e tests at `stage5-baseline`.
- Several Stage 4 documents named in the Stage 5 brief do not exist: `PHYSICS_V2.md`, `BAT_CONTACT.md`, `FIELDING_AI.md`, `CRICKET_RULES.md`, `DYNAMIC_CAMERA.md` and `NATURAL_GESTURES.md`. They were not reconstructed here.
- The Stage 4 human gate (V2 human acceptance) is still open.

### Automated (final run)
- `tsc --noEmit` and `npm run lint` are clean. `npx vitest run`: 24 files, 461 tests pass (after the review follow-up below). New in this stage:
  - `pitchIndicator` (19, written by Codex from a contract)
  - `rootTracking` (16)
  - `retarget` (12)
  - `motionV3Batting` (15)
  - `bodyFeetIdentity` (15, written by Codex from a contract)
- `npm run build` passes. Playwright e2e passes 3 of 3.
- The Codex-written contract suites found 6 real defects, all fixed:
  - the prediction was dropped when the indicator was off
  - the predictor mutated the ball when it was passed as its own scratch
  - feet released from landmark noise while standing still
  - planted feet drifted 8.5 cm during a crouch
  - the ground level ratcheted downward
  - the identity window widened until it accepted a different person
- My own regression tests found 3 more, all fixed:
  - learning the horizon shifted the reference height (22 cm bat drop on a step)
  - the frozen scale inflated the grip on a step
  - the slew limit allowed a 22 cm root jump after a tracking gap

### Pitch marker
- Error between predicted and actual first bounce was **0 m** over 238 pitched simulated deliveries: yorker 30, full 54, good 119, short 28, bouncer 7, across 5 bowlers. Full tosses (2) showed no marker.
- Browser check (`tools/shootmarker.mjs`, dev server): the ring was seen after release on 4 of 4 deliveries and never at the result. No page errors. The first version of the ring sat below the pitch surface and was invisible; it was raised to 3.2 cm and re-checked in a screenshot.

### Body pipeline on real MediaPipe inference (rendered avatar, `tools/v3trace.mjs`)
- Raw torso-depth noise was 7 cm per frame at the median (p90 35 cm). After a median of 3 and filtering, root depth changes by 1 cm per frame at the median.
- MediaPipe placed an ankle at knee height with visibility 0.9. A plausibility gate (an ankle must be at least 0.35 m below the hip) now rejects that.
- Front foot: tracked in 51 of 91 poses, planted in 14. Back foot, side-on: tracked in 25 of 91, never planted, so it falls back to the bat-driven stance.

### Independent review follow-up (real inference, still and moving avatar clips)
- Still clip: 0 identity rejections. The bat root moved 0 cm sideways and 0.9 cm vertically. In depth it first spread 28 cm, then 25 cm (shoulder and pelvis channels released independently), then 13.6 cm after the lean-vector restructure and the sticky deadband. The cause of the remaining depth noise is torso-length depth noise of about ±5 %. Because of this, **Full body tracking is now opt-in (beta); the default is Bat only (V2)**.
- Hips flickering at the frame edge (synthetic test) cost 52 of 79 bat frames through the identity gate. Fixed by comparing scale like-for-like; body on now equals body off.
- New tests:
  - stumping through the tracked body: out of the crease gives stumped, in ground does not
  - turning only the head gives no gesture
  - hips flickering costs no bat frames
- Full suite: 461 tests pass.

### Performance
See `docs/PERFORMANCE_REPORT.md`. Body tracking costs 0.2 ms per frame, with no measurable change to pose rate, inference, FPS or heap.

### Not done / not measured
- Human acceptance (`docs/HUMAN_TEST.md`, Stage 5 section).
- Real-GPU frame times. True motion-to-display latency. Calibration time with a person. A 30-minute stability run.
- No automated 30-minute stability run was performed in this stage.

## Stages 5.1 / 5.2: bowling and batting refinement (2026-12-04)
- Final run:
  - `tsc` and lint clean
  - vitest 29 files, **506 tests** pass (Stage 5 ended at 461)
  - build passes; Playwright e2e 3 of 3
- New tests:
  - `bowling51` (17, Codex): found 2 engine issues, plus 1 contract correction for the fixed step
  - `batting52` (21 including the stress run, Codex): found 2 physics defects, plus 2 contract corrections
  - `batFilter` (2)
  - `batLost` (4): tracking loss vs slow inference, stall cap, counting window
  - `stopWindow` (1): no gesture from 12 shots × 2 hands × 3 body angles × 2 sizes in the longer stop window
- Existing rewind tests were changed to an integer sample index, because their floating-point loop boundary flipped at later absolute times. Their expectations are unchanged.
- Measured before → after:
  - release 0.72 s → 3.56 s (club) after start
  - stop-bowler window 0.47 s → 3.3 s
  - minimum gap between balls 2.6 s → about 5–6 s (walk back + Normal settle)
  - Easy camera Club median 118 → 100 km/h
  - bat-tip swing lag 17.5 → 9.0 cm at 7 poses/s; real still-body tip spread unchanged (2.80 → 2.81 cm)
  - tracking-gap phantom hit (450 ms) → none
  - graze bat-frame energy gain ×1.40 → ×1.00
- Ball physics after release is bit-identical to `stage5.1-baseline` (run-up rounded to whole steps; 1e-14 m).
- Not done: human acceptance; frame-by-frame contact stepping in the Motion Lab; real-GPU and true end-to-end latency figures.

### Independent review follow-up (Stages 5.1 / 5.2)
- The walk-back is now a single timer in `main.tsx`; the stadium renders it. It no longer restarts after a replay or a pause. A browser probe with replays (`SWING=1 DIFF=club tools/shootbowl.mjs`) measured a largest live bowler step of 0.77 m; replay cuts are excluded.
- The end-of-over 15.9 m background snap was fixed.
- The 0.3 s gap cap was replaced, because it would have rejected 3–18 % of real intervals (see `BAT_CONTACT.md`).
- Bat filter beta settled at 3 / 2.5 after a real-inference stationary check.

## Stages 5.3 / 6 (2026-12-04)
- **Final run:**
  - `tsc` and lint clean
  - vitest 31 files, **537 tests** pass (Stage 5.2 ended at 506)
  - build passes (precache still 43 assets; benchmark models excluded)
  - Playwright e2e 3 of 3
- **New tests:** `rootStability53` (11) and `stage6Pipeline` (20, by Codex from a contract; 1 contract correction, a gentle forward-defensive push emits no swing event in Full + Natural, which predates this work and does not affect contact).
- **Input categories:**
  - every timing and root-stability result came from the rendered-avatar fake camera with real MediaPipe inference on the dev laptop
  - the fast-swing study and the unit tests are synthetic
  - **no human or MacBook Air or phone data exists**
- **Measured results:**
  - in-game pose rate about 7 → about 19/s (cool) and 5.4 → 9.9/s (hot, same-state A/B)
  - inference about 77 → 42 ms (cool) and 85 → 72 ms (hot)
  - sample age −20 % (cool) and +20 ms (hot)
  - render 30 fps
  - 30-minute soak: no leak
  - root depth: still-body spread 17.4 cm → 0.000 m in some runs and 0.165 m in others
  - the full-body p95 regression was not reproduced
- **Rejected experiments:** listed in `MOTION_OPTIMIZATION.md` §7 and `ROOT_TRACKING.md`.
- **Not done:** human acceptance, real-device (MacBook Air, phone) measurements, true motion-to-display latency (external film), Firefox and Safari testing (only Chrome/Chromium was tested).
