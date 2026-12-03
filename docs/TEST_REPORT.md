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

## Known limitations
- Procedural IK animation: fingers do not wrap the bat; Run is a single ping-pong jog; throw uses one pickup+overarm motion.
- Grille is simple runtime bars; kit still skin-tight/low-poly looking.
- Colab not used; see docs/GPU_BUDGET.md.
