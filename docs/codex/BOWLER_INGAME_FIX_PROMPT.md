# Codex follow-up: the new bowler does not animate in the game

Repo `C:\Users\vsair\OneDrive\Desktop\game`, branch `feature/grip-bowling` (uncommitted grip/bowling work +
newly installed `public/assets/bowler.glb` (4.25 MB, was 1.90 MB at HEAD) and `batter.glb` (7 clips)). AGENTS.md rules;
no commits; no installs; no Blender/Colab. A Vite dev server is RUNNING on http://127.0.0.1:45173 (do not stop it,
do not start another). You may run the existing node probes against it if your sandbox allows launching Chrome
(`node tools/bowlaction.mjs <tag>`, `node tools/releaseprobe.mjs 3`, `node tools/gripcheck.mjs`); if not, inspect the
GLBs with a node script (parse the glTF JSON chunk: nodes, skins, animations, channel targets, sampler times,
images/mime types, extensions) and read the code.

## Evidence (Claude, in the browser)
- Grip: `tools/gripcheck.mjs` passes everything in game (radial 1.5 cm, opposition 168 deg, seat <= 5 mm). Good.
- Bowling, `tools/bowlaction.mjs grip-v2b` FAILS for every profile: heightError -0.25..-0.59 m (hand far below the
  release height), separation 0 deg (Blender bake reported 37), front knee change 57-79 deg (Blender 10), scale
  pinned at the 1.12 cap. `tools/releaseprobe.mjs 3`: release fit target 2.1 m, hand 1.50 m; hand 82 cm to the SIDE of
  the ball (hand x 1.17, ball x 0.35).
- Screenshots `test-results/shots/grip-v2b-pace-10.png` and `grip-v2b-pace-22.png` (attached) are IDENTICAL: the
  bowler stands upright, arms held forward (bind/rest-like pose), bald, YELLOW shirt, dark trousers, no cap — not the
  MakeHuman bowler in whites with a cap that the game had before (HEAD bowler.glb).
- Colab bake metrics (`test-results/colab-bowler-v2/bowling_metrics.json`) were all good, measured on the Blender
  armature. Previews in `test-results/colab-bowler-v2/bowl_*.png` show a grey body animating correctly.

## Find and fix the root cause
Candidates to check: (a) `animation_job.py` / `job_bowler_v2.py` rebuilt the bowler via `human_players._build_role`
and the export differs from the old asset (wrong armature/skin, materials lost -> tint fallback, KTX2 vs PNG not
compressed: 4.25 MB); (b) clip channel targets no longer match the node names the game binds to (`poseBowlerAt`,
`bowlActions`, AnimationMixer root), so no track applies; (c) the game falls back to another model or the procedural
path; (d) the probe frames are not advancing (`debug.bowlT`); (e) install_assets.py changes. Compare HEAD's
bowler.glb (`git show HEAD:public/assets/bowler.glb > tmp`) with the new one structurally.
Fix in the scripts/code so the next Colab bake produces a correct asset; if the existing new GLB can be repaired
deterministically by a script (e.g. renaming channel targets), provide that too. Add a node-side asset test that
would have caught it (clip channels resolve to skinned nodes of the bowler skin; textures are KTX2; size budget).
Then make `tools/bowlaction.mjs` gates pass in game if you can run it; otherwise state exactly what Claude must run.

Tests: `npx tsc --noEmit`, `npx vitest run tests/assets.test.ts tests/bowlerGeometry.test.ts` + your new test.
Final report: root cause (with proof), fix, what Claude must rebuild/run.
