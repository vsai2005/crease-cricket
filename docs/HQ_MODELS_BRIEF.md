# High-end models brief (Codex, gpt-6.3-astra, medium)

Owner: Sai. Goal: the batter, wicketkeeper, bowler, umpire, bat and ball look like a current console cricket game,
not toys; fielders run facing the ball; batting stance reads like a real batter; the ground looks like a Test venue.
Read AGENTS.md first and follow it. Work on branch `feature/hq-models` (already checked out). Commit after each phase
on this branch with a clear message; never push, never merge, never touch `main`.

## Hard rules

- **Licences.** Use only assets you may ship in a free web game: CC0 (Poly Haven, ambientCG, MakeHuman / MPFB2
  assets marked CC0, Quaternius) or CC-BY with attribution. No paid, ripped, "free for personal use", NC or ND assets,
  no assets of real players, teams or brands. Record every source (URL, author, licence, file hash) in
  `assets/manifest.json` and `docs/ASSET_MANIFEST.md` the way existing entries do; `tests/assets.test.ts` and
  `tests/test_assets.py` must pass.
- **Blender runs only on Colab**, through `tools/colab/gfx.sh` (`GFX_SESSION=hq bash tools/colab/gfx.sh up`, upload
  inputs with `colab upload -s hq <local> <remote>`, `GFX_SESSION=hq bash tools/colab/gfx.sh job <job.py> <outdir>`,
  then `GFX_SESSION=hq bash tools/colab/gfx.sh stop`). Follow the pattern of existing jobs in `tools/colab/job_*.py`
  and builders in `tools/cricket/*.py`. ALWAYS stop the VM after each job, also after a failure. Upload SSL errors
  happen: retry up to 3 times. Long jobs: tell the log what is happening every minute.
- **Pipeline facts.** Blender cannot import KTX2 (KHR_texture_basisu): build from source meshes / PNG textures (the
  pre-strip copies are in `test-results/strip-backup/`), then run the existing install path:
  `tools/colab/install_assets.py` (KTX2 + manifest), then `node tools/strip_glb.mjs` (meshopt). `node
  tools/transplant_anims.mjs` copies clips between GLBs but needs uncompressed input. Existing hand-keyed clips
  (`tools/cricket/anim_bat.py`, `anim_bowl.py`, `anim_field.py`, `anim_umpire.py`) must keep working on the new
  rigs: keep the same bone names (`pelvis, spine_01..03, neck_01, head, clavicle_*, upperarm_*, lowerarm_*, hand_*,
  thigh_*, calf_*, foot_*, ball_*` and finger bones) or retarget them and prove it with the existing tests.
- **Budgets.** Every character GLB <= 12 MB (target 6 MB), equipment <= 2 MB; ultra stays under ~300 draw calls
  (`tests/e2e/graphics-budget.spec.ts`); Performance tier must not get slower (measure). Use LODs for fielders.
- **Do not break**: bat clearance and grip (`tests/e2e/batClearance.spec.ts`, `tests/e2e/grip.spec.ts`,
  `tests/gripIk.test.ts`), bowler action limits (`tests/bowlerAction.test.ts`: elbow <= 15 deg, front knee >= 150 deg),
  physics constants (`packages/cricket/config.ts` BAT_GEOMETRY, BALL_RADIUS: models must match them).
- **Memory is short on this machine.** Run Playwright one spec at a time, close browsers, run Vitest with
  `--maxWorkers=2`, do not keep several dev servers. The dev server is already on http://127.0.0.1:45173.
- **Evidence for every phase:** before/after screenshots from the SAME cameras (`tools/battershots.mjs`,
  `tools/gfxshot.mjs`, `tools/playershots.mjs`), saved under `test-results/hq/<phase>/`, and close-up turntable
  renders from the Colab job (front, side, 3/4, back) for each model.

## Phases (in this order; one commit each)

### 1. Baseline and audit
Screenshots of the current batter, keeper, bowler, umpire, a fielder, bat and ball (close-up and game camera), tri
counts, texture sizes, GLB sizes. Write `docs/HQ_MODELS_REPORT.md` with what looks fake and why (silhouette, faces,
hands, cloth, materials, scale).

### 2. Bat and ball
- **Bat:** real Law 5 dimensions matching BAT_GEOMETRY (blade <= 108 mm wide, <= 67 mm deep, edges <= 40 mm, total
  <= 965 mm). Shaped blade: bowed face, spine and shoulders, toe guard, cane handle with rubber grip
  (texture with rings), English willow grain with knots (PBR, normal + roughness), generic non-brand stickers.
  2-6k tris, 1k textures.
- **Ball:** 71.3-72.9 mm, red (Test) and white (white-ball) variants: leather with subtle panels, raised primary seam
  with 6 rows of stitches, quarter seam, normal map for stitches, one shiny / one scuffed side (roughness).
  Must stay readable at game distance (keep ballVisibility working).

### 3. Batter and wicketkeeper
Real body proportions (adult male 1.75-1.85 m), believable head and face (MPFB2 / MakeHuman CC0 base with skin
detail: normal, roughness, subsurface-like tint), hands with fingers that can grip.
- **Kit:** shirt and trousers as real cloth (folds baked into normal maps, collar, buttons, belt line), spikes with
  studs.
- **Batting pads:** vertical canes, knee roll, three straps with buckles, instep flap.
- **Gloves:** finger sausage rolls and a cuff.
- **Helmet:** shell, peak, steel grille with stem guards, chin strap.
- **Thigh guard:** shape under the trousers.
- **Keeper:** keeping gloves with webbing, short keeper pads, crouch-friendly rig.

Keep the stance from `anim_bat.py` (side-on, soft knees, 40 cm base, front shoulder to the bowler, head level toward
the bowler, bat behind the back foot); make the batter's **batting style** read like a pro:
- small trigger;
- relaxed top hand;
- high backlift with the face open to point;
- head still over the ball at contact;
- full follow-through.

Adjust `anim_bat.py` keys if needed. Rebake, keep the tests above green.

### 4. Bowler and umpire
- **Bowler:** athletic build, long-sleeve kit, sweat-band, bowling boots; the action stays within the test limits.
- **Umpire:** wide-brim hat, coat or umpire shirt with pockets, dark trousers, counter clicker. Umpire signals
  (`anim_umpire.py`) must still play.

### 5. Fielders run facing the ball
In the engine / render code (`packages/cricket/fielding.ts`, `index.ts`, `apps/web/src/stadium.ts`
poseFielderActor), every moving fielder's body faces his running direction blended toward the ball:
- chasing: body and head to the ball;
- returning to position: body to the target, head to the ball;
- backpedalling under a high catch: body to the ball, moving backwards with a backpedal pose;
- no sideways moonwalking.

Turn rate is limited (about 540 deg/s), with no snapping. Add tests: seeded rallies where every chasing fielder's
facing stays within 30 deg of the ball direction after 0.3 s.

### 6. Ground
A Test-venue look at game camera distance, with no tiling visible from the broadcast camera:
- **Pitch:** firm light-brown with dry cracks, worn ends and footmarks.
- **Creases:** crisp painted lines.
- **Outfield:** real mowing stripes, PBR grass from Poly Haven / ambientCG.
- **Edge:** a soft turf-to-rope-to-apron edge, with no grey bands.

Reuse `turfMaps.ts`, `surfaceDetail.ts`, and `stadium.py` / `surfaces.py` on Colab.

### 7. Finish
Strip / compress, all budgets, full checks:
- `npx tsc --noEmit -p .`
- `npm run lint`
- `npx vitest run --maxWorkers=2`
- `python -m pytest -q tests/test_assets.py`
- the e2e specs above, one at a time.

Update `docs/HQ_MODELS_REPORT.md` with before / after images per model, sizes, tri counts, licences, and every
small choice. Final message: a short report with the commit list and anything not done.
