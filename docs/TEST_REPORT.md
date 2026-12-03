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

## Known limitations
- Procedural IK animation: fingers do not wrap the bat; no catch/throw animation or batter dismissal pose; fielders only idle. Run is a single ping-pong jog.
- Grille is simple runtime bars; kit still skin-tight/low-poly looking.
- Colab not used; see docs/GPU_BUDGET.md.
