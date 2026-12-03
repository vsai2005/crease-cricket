# Completion checklist (direct Claude Code development)

Multi-agent workflow stopped 2026-12-03: queue paused, watchdog killed and removed from Start-Cricket.bat, dashboard (`serve`) left read-only. Automation source, DB, logs and worktrees preserved.

## Verified
- [x] Root cause of `hud-pause-on-calibrating` x12 failures: baseline `tsc` error (`DeliveryType` not imported in packages/cricket/index.ts) failed the `build` check for every attempt. Fixed.
- [x] Real HUD/pause defect: camera states other than `ready` (calibrating/loading/requesting) did not pause play; auto-bowl/Space/pointer could bowl while camera not ready. Fixed via `canBowl()` gate in apps/web/src/main.tsx.
- [x] tsc, eslint, vitest (69), build, Playwright e2e (3) green.

- [x] Real cricket kit on skinned Quaternius rig (shell geometry: shirt, trousers, shoes, gloves, pads, helmet/cap); placeholder athlete.glb no longer loaded at runtime. Visually reviewed.
- [x] Procedural IK pose layer (apps/web/src/rig.ts, poses.ts): batter six shots, bowler action synced to release, fielders, keeper. Contact/release clip-timing helpers unit-tested.
- [x] Six-shot classifier output wired to engine (previously only 3 shots reached it).
- [x] Batting camera replaced; follows ball on result. Textured PBR stadium surfaces now visible.
- [x] Fielder LOD (379k -> 242k tris), staggered fielder posing, alternate-frame shadows.
- [x] Skinned-mesh merge per character (57 -> 8 skinned meshes); scene render ~9 ms/frame measured with tools/perf3.mjs (was ~17 ms) in headless Chrome software/UHD path; real-GPU p95 still to confirm on human run.
- [x] Agent dispatch + supervisor disabled unless CREASE_ENABLE_AGENTS=1.

- [x] Bat grip: finger curl (index/middle/ring/pinky 3 joints + thumb) via HumanRig.grip(); reviewed close-up at stance and cover/pull contact.
- [x] Keeper catch: hands track ball (clamped reach), cup on catch, blend into celebration. Note: the engine's only 'caught' outcome is the keeper edge catch.
- [x] Fielding (visual only, engine untouched): nearest outfielder chases the struck ball, picks up, throws to keeper (ball attached to hand until release), returns home. Verified in a real played over (chase > throw+ball > return > idle; fielders back at home; no errors).
- [x] Batter dismissal: head drops, bat lowered, free hand to helmet, eased in/out (dismissBlend), back to stance for next ball.

- [x] Final corrections: run legs now fit the 1.1 s result window (cadence scaled); boundary fours no longer trigger a late throw, remaining gap to a stopped ball closes within ~0.45 s (visual only), throw 0.95 s; dismissal pose exaggerated (head turned to stumps, raised glove, slump) and reviewed from the gameplay camera; grip reviewed for all six shots at contact (0.42) and follow-through (0.72).

- [x] Motion SDK V2: free-position/orientation tracking, auto calibration, continuous live bat, IK retargeting, kinematic bat-ball contact with latency rewind, Easy/Natural, free-bat practice, overlay/diagnostics, jitter-hardened swing intent (see TEST_REPORT 2026-12-04).
- [ ] V2 human acceptance on phone + laptop (positions, stances, six shots + scoop, stop-halfway, deliveries, 30-min run) — needs a person.

## Pending (dependency order)
2. [x] Wicket celebration (bowler, catching fielder), run pose (batter jogs between ends on 'runs'), ball visible in bowler's hand until release; all visually reviewed via tools/shoot6.mjs debug views.
3. [x] Helmet grille, cream pads, orange gloves, dusk sky gradient, floodlight glow sprites (reviewed in screenshots). Crowd remains instanced coloured figures (no extra detail added)
4. [x] Held tasks reviewed: edge-cases (no changes needed), motion-recovery (already tested), hud-accessibility (aria-live/dialog roles added)
5. [x] Quick match / Practice mode naming, pause + results screens, desktop and 844x390 landscape reviewed in screenshots; e2e updated and green
6. [ ] Human webcam acceptance (docs/HUMAN_TEST.md) — cannot be simulated

## Known limitations
See docs/TEST_REPORT.md. Live-camera accuracy, latency and 30-min stability are unmeasured. Colab not used.
