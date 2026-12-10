# Codex task: correct batting grip + stance, and a real bowling action (fast + spin)

Repo `C:\Users\vsair\OneDrive\Desktop\game`, branch `feature/physics-v3`. Read `AGENTS.md` first and obey it.
Do NOT commit, push, install packages or touch git history. Leave all changes in the working tree; Claude reviews,
builds the Blender assets on Colab and commits.

You cannot run Blender or Colab. You WRITE the Blender scripts and Colab job files; Claude runs them on the Colab VM
(`tools/colab/gfx.sh job <job.py> <out>` then `python tools/colab/install_assets.py <out>`). So the Blender
scripts must be correct by reading: keep to the APIs and patterns already used in `tools/cricket/anim_bat.py`,
`anim_bowl.py`, `anim_field.py` (Blender 5.3, headless). Add a `--selftest`-style pure-Python check where you can
(e.g. key tables monotonic, release frame exact) and run it with local Python.

## Sources (read these first)
- `docs/research/GRIP_BOWLING_RESEARCH.md` — audit + fix design (sections A2/A3 grip, B3/B4 bowling, ranked lists).
  It was written by another model: VERIFY every claim against the code before acting; where it is wrong, say so in
  the final report and do the right thing. Claude already confirmed: both hands use `wrap = V(0,0,1)` (poses.ts 138,
  362, 438, 496); `thumb_01` is never rotated; `poseBatterBody` never calls `seatBottomHand`; FFC 0.55 s -> release
  22/30 s in anim_bowl.py; shoulder-hip separation `sturn` only 4 deg at FFC; one `Bowl` clip for all bowlers.
- `docs/GRAPHICS_PLAN.md` sections "Batter stance and grip", "Animation pass", "Hand-keyed bowling action clip".
- Code: `apps/web/src/rig.ts`, `poses.ts`, `stadium.ts` (bat socket, batQuatFromSockets, poseBowlerAt, clip
  playback), `packages/cricket/bowling.ts` (bowlerApproach, RELEASE_BEHIND_FOOT, bowlerSideX, RUN_UPS),
  `tools/cricket/anim_bat.py`, `anim_bowl.py`, `equipment.py` (handle/grip extents), `tools/colab/job_*.py`.

## Hard contracts (never break)
1. The BAT transform is authoritative (physics / webcam). Hands are fitted to the bat, never the bat to the hands.
   `tools/ikprobe.mjs` hand-to-grip must stay <= 1 cm; physics, timing windows, verdicts unchanged.
2. Bowling release: the ball release point, release time 22/30 s in the clip, release height calibration
   (`Stadium.calibrateBowler`) and `RELEASE_BEHIND_FOOT` (0.31 m) stay exact; front foot lands behind the crease
   as today (`tools/bowlerpath.mjs`, `tests/bowlerGeometry.test.ts` must still pass).
3. Budgets in `tests/assets.test.ts` (triangles, materials, textures, expected clip names) — update the expected
   clip list only for clips you add.
4. Right- and left-handed batters, right-arm bowlers (mirroring must still work where it works today).

## Part 1 — Batting grip and stance (runtime TS + anim_bat.py, same rules in both)
Target (coaching manuals, numbers from the research A3, verify): hands together near the top of the handle, gloves
touching (palm centres ~8-10 cm apart along the handle), top of the top glove ~1-3 cm below the handle end;
palms OPPOSED across the handle (back of the top hand toward the bowler/off side as per a right-hander's grip);
both "V"s (thumb-forefinger) on the line between splice and outside edge; thumbs wrapped over the handle via
`thumb_01` opposition (not curled on the finger axis); graduated finger curl (index slightly less than ring/little);
bottom hand softer on defence; forearm twist shared ~55/45 between lowerarm and hand; asymmetric elbow poles (top/front
elbow high toward mid-off/bowler, bottom elbow tucked near the hip); stance: bat face square, bat resting behind the
back toe, knees flexed, eyes level; backlift toward 2nd slip with wrist cock.
Work:
1. `rig.ts`: a full 3-axis hand orientation (`orientHand(side, fingerDir, palmNormal)`) instead of the 1-axis
   `aimAt`; `thumb_01` opposition; per-finger curl; forearm twist distribution; elbow pole options.
2. `poses.ts`: per-hand wrap/palm vectors from the bat frame (not one shared `wrap`); spacing constants from
   equipment.py handle extents (one constant, used everywhere incl. anim_bat.py); `seatBottomHand` in EVERY batting
   path (stance, live, body, clip); asymmetric elbows; backlift face/angle.
3. `stadium.ts`: `batQuatFromSockets` (and anim_bat.py `_place_preview_bat`) must derive the bat face from the new
   hand frame correctly (it currently assumes knuckle - wrist = face normal).
4. `anim_bat.py`: same grip for all six Shot_* clips + the stance; keep contact progress (0.42) and the bat path.
5. Extend `tools/gripcheck.mjs` with pass/fail gates: palm-to-handle radial <= 2.5 cm, palm centre spacing 8-10 cm,
   palm opposition 140-180 deg, V-line angle vs splice/outside-edge line within the research's range, thumb wrap,
   top glove to handle end 1-3 cm; run for stance, live, body, and every Shot_* at contact. Add a unit test for the
   pure grip math (tests/grip.test.ts) that fails on the old `wrap = V(0,0,1)` code.

## Part 2 — Bowling action (anim_bowl.py, bowling.ts, poses.ts, stadium.ts)
1. Fast action `Bowl` (keep the name; release still at 22/30 s): kinetic chain per research B4 table — FFC ~0.62 s
   so FFC -> release ~110 ms; bowling-arm circumduction accelerating to a whip (no constant ~350 deg/s); shoulder-hip
   separation ~30-40 deg at FFC with hips leading; contralateral trunk side flexion 25-35 deg and thoracic flexion at
   release; braced front knee (<= 15 deg flexion change FFC->release); front arm pulls down to the hip; head level
   and on target (drift < 8 deg, neck_01 keyed); clavicles keyed (bowling side up at release); toe (`ball_l/_r`) flex
   on push-off; feet COPY_ROTATION so the back foot lies along the crease at BFC; no backward mid-air pelvis shift;
   follow-through across the body and decelerating. Straight bowling arm: elbow extension change upper-arm-horizontal
   -> release <= 15 deg (Law 21.3) — measure it.
2. Spin action `Bowl_Spin` (new clip, offspin/legspin profiles): short approach, small bound, front-foot pivot,
   upright release, wrist/finger action; release still at 22/30 s and the same release calibration contract.
3. Front-foot skating: `bowlerApproach` in bowling.ts moves the root until release while the planted foot is fixed
   (~14 cm slide claimed). Fix so the planted front foot does not move after FFC (root motion matches the clip), and
   keep the release point and crease position exact. Add a test that fails on the old code (foot world drift after
   FFC < 1 cm).
4. stadium.ts: choose `Bowl` vs `Bowl_Spin` by bowler style; short blend (0.12-0.2 s, critically damped or
   crossfade) RunUp -> Bowl and Bowl -> walk-back instead of the hard snap, bypassed for calibrateBowler/debug.
5. `poseBowler` (procedural fallback `?bowlclip=0`): straight arm (radius = real arm length), hip turn, side lean.
6. Extend `tools/bowlaction.mjs` / `tools/releaseprobe.mjs`: gates for elbow extension <= 15 deg, release height,
   separation at FFC, front-foot drift after FFC, head drift; for Bowl and Bowl_Spin.

## Part 3 — Colab jobs (Claude runs them)
- `tools/colab/job_batter_grip.py`: rebuild ALL batter clips (stance + six Shot_*) into batter.glb with previews,
  KTX2 like the existing jobs, write `/content/out/files.txt`.
- `tools/colab/job_bowler_v2.py`: rebuild bowler.glb with RunUp + Bowl + Bowl_Spin (all bowler clips the game
  expects — check stadium.ts and tests/assets.test.ts), previews, KTX2, files.txt.
- Follow `job_batclips.py` / `job_bowlclip.py` / `job_anim_bowl.py` exactly (paths, MPFB install guard).

## Tests you may run (8 GB laptop: only these)
`npx tsc --noEmit`; `npx vitest run` on tests you add/change plus `tests/bowlerGeometry.test.ts
tests/assets.test.ts tests/cricket.test.ts`; local python syntax/selftest of the Blender scripts
(`python -m py_compile`). No full suite, e2e, lint-all or dev servers.

## Final report
Changed files; for each research claim: confirmed / wrong; key-pose tables you used (fast + spin) with times and
angles; tests run with results; exact Colab commands for Claude; what needs a human eye check.
