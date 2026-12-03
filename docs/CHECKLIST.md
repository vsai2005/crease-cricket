# Completion checklist (direct Claude Code development)

Multi-agent workflow stopped 2026-12-03: queue paused, watchdog killed and removed from Start-Cricket.bat, dashboard (`serve`) left read-only. Automation source, DB, logs and worktrees preserved.

## Verified
- [x] Root cause of `hud-pause-on-calibrating` x12 failures: baseline `tsc` error (`DeliveryType` not imported in packages/cricket/index.ts) failed the `build` check for every attempt. Fixed.
- [x] Real HUD/pause defect: camera states other than `ready` (calibrating/loading/requesting) did not pause play; auto-bowl/Space/pointer could bowl while camera not ready. Fixed via `canBowl()` gate in apps/web/src/main.tsx.
- [x] tsc, eslint, vitest (69), build, Playwright e2e (3) green.

## Pending (dependency order)
1. [ ] Inspect rendered stadium + characters (screenshots); identify placeholder vs real
2. [ ] Replace athlete.glb placeholder with Quaternius-based batter/bowler/fielder in runtime (web-character-integration)
3. [ ] Stadium environment wiring (web-stadium-environment)
4. [ ] Six-shot camera wiring (camera-six-shot-wiring) — currently only cover/pull/straight from direction
5. [ ] Animation clips wired to engine contact/release events
6. [ ] Camera framing, UI flow (menu, calibration, results, accessibility)
7. [ ] Performance budget (Intel UHD), 30 FPS
8. [ ] Recover/triage held tasks: gameplay-edge-cases, motion-recovery-audit, hud-accessibility
9. [ ] Human webcam acceptance (cannot be simulated)

## Known limitations
Live-camera accuracy, latency and 30-min stability are unmeasured. Colab not used (see GPU_BUDGET.md).
