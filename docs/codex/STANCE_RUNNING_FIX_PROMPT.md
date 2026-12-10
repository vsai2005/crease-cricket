# Codex follow-up: missing Stance clip + Auto Running regression

Repo `C:\Users\vsair\OneDrive\Desktop\game`, branch `feature/grip-bowling` (uncommitted grip/bowling work in the tree;
`public/assets/bowler.glb` is newly installed — do not touch it). Rules as before: AGENTS.md, no git commits, no
installs, no Blender/Colab (Claude runs it). 8 GB laptop: run only the tests named below.

## 1. Batter job: Stance clip never baked
Claude ran `tools/colab/job_batter_grip.py`. The bake succeeded:
`[anim_bat] baked 6 clips: Shot_straight .. Shot_loft (31f, err <= 0.1 mm)`, then the job's own check failed:
`batter.glb has unexpected clips: ['Shot_cover','Shot_defend','Shot_loft','Shot_pull','Shot_straight','Shot_sweep']`
(EXIT 1, nothing installed). Your tests/assets.test.ts and the job expect 7 clips incl. `Stance`, but
`anim_bat.build` does not bake a Stance clip. Decide properly: either bake a real `Stance` clip (short idle loop:
weight shift, soft knees, bat tap, the new grip, same gates) and make stadium.ts use it where the stance is shown,
or, if the runtime stance is procedural and a clip is not needed, remove the 7th-clip expectation everywhere. Prefer
the clip if the game would use it. Extend your Python preflight to cover it; run it locally.

## 2. Regression from Physics V3 (commit 15d3e05, Jolt)
`npx vitest run tests/running.test.ts` — "Auto Running takes singles and twos from the play itself, and run-outs stay
possible but rare" PASSES at 9da4670 (before Jolt) and FAILS at 15d3e05 and on this branch ("two doubles where it
expects more than two"). Find the root cause in the Physics V3 change (likely the speed/angle-dependent pitch bounce
in packages/cricket/physics.ts `bounce`, Jolt fielder/boundary contacts in index.ts/jolt.ts, or the bat contact
cross-check in livebat.ts changing exit speeds). Fix the cause; do NOT loosen the test's thresholds. Show the
before/after numbers (singles, twos, run-outs).

## 3. Pre-existing (low priority, only if quick)
`tests/batContact.test.ts` "collider toe, shoulder and blade width match the rendered bat within 1 cm" fails already at
9da4670 (the Codex-modelled bat changed the mesh). Align the collider constants (livebat BAT_GEOMETRY) with the real
equipment.glb bat ONLY if it does not change gameplay balance measurably; otherwise report the numbers and leave it.

Run: `npx tsc --noEmit`; `npx vitest run tests/running.test.ts tests/batContact.test.ts tests/grip.test.ts
tests/physicsV3.test.ts tests/cricket.test.ts` (serially if CPU is tight); the Python preflight.
Final report: root causes, fixes, numbers, tests run.
