# Resume context

Development is now direct Claude Code work, not the multi-agent queue. The queue is paused, the watchdog is not started by Start-Cricket.bat, and the dashboard/supervisor only dispatch agents when `CREASE_ENABLE_AGENTS=1`. Automation code, DB, logs and worktrees (automation/runs/) are preserved.

Read AGENTS.md, docs/BLUEPRINT.md, docs/CHECKLIST.md (live status), docs/TEST_REPORT.md (measured results), docs/HUMAN_TEST.md (pending human gate).

Rebuild characters: `blender --background --python-expr ...build_all.run_all(['animations','lod'])` (see tools/cricket/build_all.py). Runtime animation is procedural IK in apps/web/src/rig.ts and poses.ts; GLB clips in batter/bowler/fielder.glb are no longer used at runtime. Dev-only inspection: `window.__arena.debug` plus tools/shoot*.mjs and tools/perf*.mjs against `npm run dev` on port 45173.

Zero additional spending; no Colab sessions used. OS autostart stays disabled.

## Session 2 state (2026-12-03)
All independently executable prototype items are done (see docs/CHECKLIST.md): perf merge, celebration/run/ball-in-hand, kit details, sky/floodlights, a11y roles, Quick match/Practice naming. Only human webcam acceptance (docs/HUMAN_TEST.md) remains, plus optional premium Blender/Colab work, crowd detail, catch/throw animations and a real-GPU p95 frame-time measurement.
Run e2e against a running dev server: `CRICKET_E2E_URL=http://127.0.0.1:45173 npx playwright test`. Debug views: tools/shoot6.mjs (window.__arena.debug incl. outcome/runT), tools/shoot7.mjs (desktop + landscape mobile).

Session 3: catch/throw/dismissal/finger-grip added (apps/web/src/poses.ts poseCatch/poseThrow/poseDismissed/poseFielderRun; rig.grip; stadium.ts updateFielding). Probes: tools/shoot8.mjs, shootgrip.mjs, playchase.mjs, playover.mjs (need `npx vite --host 127.0.0.1 --port 45173`).

Motion SDK V2 (2026-12-04): camera play uses packages/motion/free.ts (FreeMotionController) -> packages/bat-tracking (body frame, BatTracker, AutoCalibration, SwingIntent, batToWorld) -> engine batControl 'live' (packages/cricket/livebat.ts) and stadium setLiveBat/poseBatterLive. Legacy MotionController (stance pipeline) is kept for its tests only. URL knobs: ?delegate=cpu|gpu, ?budget=0, ?diag=0. Probes: tools/v2probe.mjs, tools/v2perf.mjs (need a y4m fake camera; never commit personal images).

## Stage 5 (Motion V3 + pitch indicator): implementation complete 2026-12-04, human gate open
Baseline tag `stage5-baseline`. Codex (gpt-6.2-sol, high, `-s workspace-write`) was used at the user's request for contract-written tests and two doc drafts. Every Codex diff was reviewed and stayed confined to its files.
Read docs/MOTION_V3.md first, then ROOT_TRACKING, FULL_BODY_RETARGETING, FOOT_LOCKING, PITCH_INDICATOR and PERFORMANCE_REPORT.
Body tracking: setting or `?body=off|balanced` (**default off**; Full body is beta because real-inference depth re-settles by up to 13 cm on a still body); FreeTracker option `body`. Dev globals: `window.__motion`, `window.__arena`.
Probes:
- `tools/makeavatarvideo.mjs <out.y4m>`: privacy-safe fake camera; never commit the video
- `tools/v3perf.mjs <y4m>` with `BODY=off|balanced`, against the HTTPS preview on :45174
- `tools/v3trace.mjs <y4m>`, against the dev server on :45173
- `tools/shootmarker.mjs`, against the dev server on :45173
Environment gotcha: OneDrive can turn synced files into cloud reparse points. Playwright then reports "No tests found" for `tests/e2e/game.spec.ts`. Fix: copy the file out and back in (identical bytes).
Next: the human test (HUMAN_TEST.md, Stage 5 section). Then tune the thresholds from real recordings: foot speed, depth noise, identity jump.

## Stages 5.1 / 5.2 (2026-12-04): implemented, human gate open
Baseline tag `stage5.1-baseline`. Read `docs/BOWLING_REFINEMENT.md`, `BATTING_REFINEMENT.md` and `BAT_CONTACT.md`.
Key knobs:
- `RUN_UPS` and `bowlingTimeline` (`packages/cricket/bowling.ts`)
- engine options `readablePace` and `runup`
- `BALL_GAP` (`main.tsx`)
- `MAX_SWEEP_GAP` (engine)
- bat filter beta in `BatTracker`
Probes:
- `tools/shootbowl.mjs` (bowler timeline, jumps)
- `tools/shootmarkercam.mjs <y4m>` (marker in camera play, desktop + phone)
Next:
- the human test
- tune the run-up, settle time and readable pace from real play
- Stage 5.3: root-depth stabilisation
- Stage 6: pose rate and latency, which bound fast-swing accuracy (about 1 in 10 outcomes differ from ground truth at 7 poses/s)

## Stages 5.3 / 6 (2026-12-04): implemented, human gate open
Tags: `stage6-baseline` (before). Commits: `98cc6c6` (5.3), `4bbf79f` (6), plus the documentation commit.
Read `MOTION_OPTIMIZATION.md`, `MODEL_BENCHMARKS.md`, `LATENCY_ARCHITECTURE.md`, `ROOT_TRACKING.md` (Stage 5.3 section) and `MOTION_BENCHMARKS.md`.
Key code:
- `LatestFrameGate` (`packages/motion-core`)
- `FreeMotionController.watchFrames` and `stats` (`packages/motion/free.ts`)
- `DepthGate` (`packages/body-tracking/track.ts`)
- Stadium render knobs (`renderKnobs`)
- pose-engine options (`urlEngineOptions`)
Benchmark-only models: `public/models/pose_landmarker_{full,heavy}.task`. They are gitignored and excluded from the PWA. Re-download them from storage.googleapis.com/mediapipe-models if needed.
Measuring:
1. Generate the avatar clips: `tools/makeavatarvideo.mjs`, with `STILL=1` for the still clip.
2. Start the dev server: `npx vite --host 127.0.0.1 --port 45173`.
3. Run `HEADED=1 node tools/pipeprobe.mjs <clip> 20 "<query>"` or `tools/posebench.mjs`.
Do not edit app source while a probe runs: Vite's hot reload reloads the page.
Next:
- Human test on the MacBook Air and a phone, recording the Pipeline diagnostics row.
- Stage 7: choose the render scale, model and delegate per device from measured pose rate. The knobs already exist.
- A fresh-frame or latency trade-off, if human feel prefers lower age over rate.
- Root depth below 15 cm needs better evidence (visible feet or a second depth cue).
