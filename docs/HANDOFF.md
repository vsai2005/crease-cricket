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

## Stage 5 (Motion V3 + pitch indicator) — in progress 2026-12-04
Baseline tag `stage5-baseline`. Codex (gpt-6.2-sol, high, `-s workspace-write`) is used at the user's request for contract-written tests only (tests/pitchIndicator.test.ts, tests/bodyFeetIdentity.test.ts); every Codex diff is reviewed and confined to its file.
Done + committed: engine pitch prediction (940a1a6); packages/body-tracking + BatPose.root + frozen-scale correction (fd58d6e). Body tracking is opt-in: FreeTracker option `body: 'balanced'` ('off' = exact V2).
Next: FreeMotionController/main.tsx/stadium wiring (character retargeting, pitch marker ring, settings, engine striker body), diagnostics + Motion Lab overlays, docs (MOTION_V3, ROOT_TRACKING, FULL_BODY_RETARGETING, FOOT_LOCKING, PITCH_INDICATOR), measurements, human test protocol.
