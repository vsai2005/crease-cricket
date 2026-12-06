# Graphics V2 plan: high-end look, light enough for phone / laptop / TV (2026-12-06)

Player request: top-class graphics (stadium, stands, everything), built in Blender on Colab, downloaded and integrated;
realistic people, not toy-like; the batter's hands really hold the bat; no lag on any device. Work in loop iterations.

## Checked today
- Colab CLI 0.8.0 is installed and logged in. Balance 197.25 compute units, nothing running. Eligible: T4, L4, G4,
  A100 GPUs; TPUs.
- End-to-end test from this Windows laptop: CPU VM created, Python ran, a file was uploaded and downloaded, VM stopped.
  Cost ~0.
  - Colab says Windows is unsupported, but these commands worked.
  - Gotcha: in Git Bash set `MSYS_NO_PATHCONV=1`, or `/content/...` becomes `C:/Program Files/Git/content/...`.
- Blender 5.3 is installed locally. The game's existing build scripts (tools/cricket/*.py) are bpy, so they can run
  headless on a Colab VM too. Blender's Linux build is downloaded onto the VM, not this laptop.
- Current assets (public/assets):
  - batter 6.5 MB, stadium 7.9 MB, fielders 5.6-6.7 MB each.
  - Plain GLB: no meshopt/Draco, PNG textures (no KTX2).
  - Balanced view: 218 draw calls / 456k triangles.
  - The batter is MakeHuman; the bowler and fielders are a different (Quaternius) body.

## Can we do it? Yes, with honest limits
- Yes:
  - Procedural, accurate geometry from real dimensions (stands, roof, pavilion, sight screens, floodlight towers,
    stumps and bails, rope).
  - Offline Cycles bakes on a Colab GPU (lightmaps / AO / high-to-low normal maps): film-like lighting at almost no
    runtime cost.
  - Compressed assets (meshopt + KTX2), LOD chains, instanced crowd impostors.
  - One realistic human body for all players, with real finger grip on a modelled bat.
- Not possible: the exact look of Cricket 24/26. That comes from photogrammetry scans of real players and motion-capture
  studios (300+ scanned players). We can get much closer, but faces and animation will not be scan-quality.
- Colab is for heavy jobs only (bakes, decimation, texture compression, review renders). Small edits stay local.
  Estimated total spend: 15-30 units of the 197.

## Device budgets (enforced by tests, measured every iteration)
| tier | target | draw calls | triangles | texture memory |
| --- | --- | --- | --- | --- |
| Performance (phones) | 60 fps mid phone | <= 120 | <= 350k | <= 96 MB (KTX2) |
| Balanced (laptops) | 60 fps integrated GPU | <= 220 | <= 700k | <= 160 MB |
| Ultra (TV / desktop GPU) | 60 fps at 4K scale 0.75 | <= 300 | <= 1.2M | <= 256 MB |
Downloads: first play <= 15 MB on phones (LOD0 of people and the stadium stream in later).

Research basis:
- KTX2 / Basis textures: ETC1S for colour, UASTC for normals.
- Meshopt for animated meshes; LOD and instancing / BatchedMesh to cut draw calls.
- About 100 draw calls on mobile.
- Measure on the real device, not from guides.
- Headless Blender: `blender -b -P script.py`, Cycles set to GPU, bake, then export glTF.

## Iterations (one /loop iteration = one area: build -> download -> integrate -> measure -> screenshot -> commit)
- G0 Baseline + pipeline
  - Budget tests per tier, screenshot set (tools/shoot*), current fps on this laptop.
  - Colab runner (`tools/colab/run_blender.sh`): VM -> Blender tarball (cached on Drive) -> build script -> GLB
    download -> `gltf-transform` meshopt + KTX2 + LODs -> asset tests.
- G1 Stadium shell
  - Real-scale oval stands with tiers, roof, pavilion, sight screens, scoreboard, floodlight towers.
  - Modular and instanced.
  - Baked lightmaps: day + floodlit night variant.
- G2 Ground
  - Mowing stripes and pitch wear (detail textures).
  - Crease paint, 3D stumps + bails (needed for bowled / run-out visuals), rope, advertising boards.
- G3 Crowd
  - About 8 rendered person variants -> instanced animated impostor cards.
  - Colour variation; density per tier.
- G4 People
  - One MakeHuman/MPFB base for batter, bowler, fielders and keeper (consistent, not toy-like).
  - Better skin / kit materials: cloth folds baked to normal maps on Colab.
  - Helmet, pads and gloves with real shapes; a modelled bat (grain, stickers, handle grip).
- G5 Hands on the bat
  - Finger bones curled around the handle with a grip pose per hand.
  - Socket-based hand placement.
  - Test: both palms within 1 cm of the handle in every frame of every shot (tools/ikprobe.mjs), plus a close-up
    screenshot check.
- G6 Lighting / post per tier
  - Tone mapping, shadow cascades, sky / HDRI.
  - TV tier (resolution scale, sharper textures).
- G7 Animation polish
  - Run-up, delivery and fielding from licence-checked free mocap retargeted on Colab; else improve the procedural IK.
- G8 Device gate
  - Each tier measured (headless + real GPU on this laptop).
  - The player's phone / laptop / TV test (human gate; never marked from synthetic data).

## Decisions (defaults if the player does not say otherwise)
- Free CC0 textures / HDRIs (Poly Haven) and CC0 / free mocap may be downloaded onto the Colab VM. Each licence is
  recorded in docs/ASSET_MANIFEST.md. No paid assets.
- Colab: CPU VMs for builds, T4 for bakes. Always `colab stop` after each job; spend logged per iteration.
- Work on a new branch `feature/graphics-v2` from feature/batter-human; a commit per iteration; push at milestones.

## Progress
### G0 pipeline (2026-12-06): done
- `tools/colab/gfx.sh up | job <job.py> <out> | stop`: one reusable Colab CPU VM "gfx" (the player asked not to stop
  and re-install every time). `up` uploads the source assets once and installs Blender 5.3.0 + gltf-transform 4.5.1
  + toktx 4.4.0 (`vm_setup.py`). `job` sends only tools/, runs the job DETACHED, polls and downloads.
  - Learned: a long `colab exec` loses its connection, and 30 s of silence times out, so jobs run detached and are polled.
  - Git Bash gotchas: `MSYS_NO_PATHCONV=1`, Windows paths (`pwd -W`), `tar --force-local`.
  - `tools/colab/run_job.sh` is the older one-shot runner.
- Blender on Colab rebuilt `stadium.glb` byte-identical to the local build (7,857,544 bytes).
- Compression (all object / material names, skins, animations and Socket_* nodes verified unchanged):
  - stadium: meshopt + KTX2, 7.86 -> 2.32 MB.
  - characters: KTX2 textures only (`job_chars_ktx2.py`):
    | asset | before | after |
    | --- | --- | --- |
    | batter | 6.3 MB | 2.8 MB |
    | bowler | 6.3 MB | 4.3 MB |
    | fielder | 6.6 MB | 4.5 MB |
    | fielder_lod | 5.5 MB | 3.5 MB |
  - First load: 31.4 MB -> 17.6 MB.
- Game: GLTFLoader with MeshoptDecoder + KTX2Loader (/basis/ transcoder, cached by the PWA). `floatGeometry`
  dequantizes the stadium meshes before merging.
- Tests: assets 21/21; the pitch-length test now reads the accessor bounds (works on quantized files). Manifest
  entries updated.
- Browser (tools/assetcheck.mjs, headless 640x360): loads, no page errors; 149 draw calls / 408k triangles; screenshot
  OK (test-results/shots/gfx-g0.png).
- Originals are backed up in the job tmp (not committed).
- Colab spend so far: ~0.05 units.

### G4 people, part 1 (2026-12-06): batter pads + helmet, MakeHuman built on Colab
- The VM installs MPFB (extensions.blender.org) and the CC0 MakeHuman system assets (`job_human_g4a.py`, idempotent).
  The whole character chain (characters -> rig -> animations -> equipment -> human_batter) builds on Colab; the
  result matches the laptop build (6.47 vs 6.48 MB).
- New pads in `human_batter._pads` (the old ones were stacked cylinders):
  - 7 cane rolls over the shin, 3 knee rolls, a thigh section and side wings, in `Batter_Pads`.
  - 3 navy straps (`Batter_PadStraps`).
  - Pulled onto the shin (R 0.060).
- Helmet: 4-bar titanium grille with 3 verticals.
- Preview renders now use Cycles: Workbench showed flat colours as grey.
- Batter: 41.6k triangles (budget 45k); KTX2 file 2.9 MB. Assets 21/21.
- In game (tools/batterlook.mjs): the pads read as real pads.
- Hand-on-grip (tools/ikprobe.mjs):
  - drive: 0.0 cm every frame.
  - pull: max 9.5 / 6.3 cm in 1-2 of 21 frames (full reach). G5 target: below 1 cm.
- Still toy-like (next):
  - orange blob gloves -> white gloves with finger rolls.
  - Quaternius fielders / bowler -> MakeHuman bodies.
  - stick-figure crowd -> impostor crowd (G3).
  - "mud tile" pitch texture -> real pitch surface (G2).
  - the pads are thin in profile.

### Round 1 fast path (2026-12-06): gloves, pitch, one-job rounds
- Faster workflow, as the player asked: `job_all.py` builds the stadium and all characters and compresses them in ONE
  Colab job; no preview renders; `install_assets.py` installs everything and updates the manifest; one in-game
  screenshot per round.
- Gloves: finger rolls on every finger / thumb segment, bound to the finger bones, plus a navy back-of-hand roll
  (`_glove_rolls`). The game no longer tints the gloves orange (#f1f1ec). The navy material is shared with the pad
  straps: the 12-materials-per-character budget failed with a separate one.
- Pitch (`surfaces._generate_pitch_maps`):
  - fine cracks (110x55 / 190x95 cells, thin, 60 % darkening) only in dry patches;
  - a faint live-grass tint;
  - normal strength 1.8.
  - The old 40x20 cells at 88 % read as mud tiles.
- Installed: stadium 2.1 MB, batter 3.0 MB (42.8k triangles). Assets 21/21. In game (look-r1-*.png): realistic pitch,
  white padded gloves; 50 fps in the close view.
- Next (running on Colab): MakeHuman bowler + fielders (`human_players.py`) + matching fielder LOD.

### Round 2 (2026-12-06): MakeHuman bowler + fielders
- `tools/cricket/human_players.py` (Colab, `job_players.py`): the batter's MPFB fitting reused for bowler.glb and
  fielder.glb.
  - Cricket whites; navy cap for fielders; no pads / helmet / gloves.
  - Material names kept (Bowler_* / Fielder_TeamKit / Fielder_Cap).
  - 25k budget: body 13k, clothes 6k.
  - Height 0.62: 1.80 m like the rig; 1.74 m failed the height test.
  - fielder_lod rebuilt from the new fielder.
- Sizes (KTX2): bowler 4.3 -> 1.9 MB, fielder 4.5 -> 1.9 MB, LOD 3.5 -> 1.3 MB. First load is now ~10.5 MB
  (was 31.4 MB before Graphics V2).
- Assets 21/21. In game: no errors; 160 draw calls / 441k triangles. Fielders read as real people in whites
  (look-r3-front.png).
- Next: crowd (stick figures -> instanced people), stadium shell detail, hands-on-grip at full reach (G5), lighting.

### Round 3 (2026-12-06): crowd + hands on the bat
- Crowd (`tools/colab/job_crowd.py`, Colab):
  - The new MakeHuman fielder is posed seated-ish, decimated to 139 triangles, and given vertex colours: skin /
    trousers / shoes, with alpha 0 on the shirt + cap, tinted per spectator in the shader (stadium.ts onBeforeCompile).
  - Replaces the cylinder + sphere pegs. Still one instanced draw call.
  - Counts: phone 900, laptop 2400, TV 5760.
  - Total scene 601k triangles (Balanced). The 600-triangle version was 2.0M: rejected.
  - Pose is a crouch rather than fully seated (reads as people at stand distance).
  - public/assets/crowd.glb has no manifest entry yet.
- Hands on the bat (poses.ts reach solve): 6 passes, side +/-0.5 m, shift -0.35..0.5 m (were 3, +/-0.35, -0.25..0.4).
  - ikprobe pull: max 9.5 / 6.3 cm -> 0.0 / 0.0 cm, every frame.
  - Drive: still 0.0.
  - Elbows no longer lock straight (max 136 deg, was 173).
- Tests: pose / asset / tracking suites 294 passed.
- Not done (time): stadium shell rebuild (roof, pavilion), baked lighting, lighting / tone-mapping retune, a fully
  seated crowd pose, deeper pad profile.

### Round 4 (2026-12-06): pavilion, baked AO, lighting, seated crowd, thicker pads
- Pavilion (`stadium._build_pavilion`, south end opposite the scoreboard):
  - three storeys with balconies, navy railings and glazed bands; nine columns; red pitched roof; clock tower.
  - 3 new materials (22 / 24).
  - Browser shot: test-results/shots/r4-pavilion.png.
- Baked ambient occlusion (`tools/cricket/stadium_ao.py`, Cycles on Colab, 2.5 m, 48 samples, floor 35 %) into
  COLOR_0 on all 32 stadium primitives. The game enables vertexColors on those batches. Stadium 2.7 MB.
- Lighting:
  - hemisphere ground bounce #344e2b -> #5b5f52 (down-facing surfaces read green); exposure 1.25 -> 1.3.
  - The olive roof underside predates this work (sky environment map): not changed.
- Crowd: upright seated pose (spine and head aimed up first; thighs level, shins down); 140 triangles.
- Pads: fatter cane / knee / thigh rolls and wings (modest gain in side profile).
- Gotcha: a recreated VM has no MPFB. `job_round4b.py` installs it first (via job_human_g4a); without it the
  MakeHuman steps fail and the build falls back to Quaternius models (caught by file sizes, not installed).
- Assets 21/21. Final in-game check of round 4 together was skipped: 764 MB free. Run tools/assetcheck.mjs and
  tools/pavshot.mjs when memory allows.
- crowd.glb has no manifest entry yet.

### Batter stance and grip (2026-12-06, from the player's phone screenshot)
- Cause of the floating glove: the stance grip was a fixed point up to 78 cm from the bottom hand's shoulder, with a
  ~56 cm arm (24.6 + 23.8 cm + hand), so that arm could not reach and the glove hung in the air.
- Stance (poses.ts poseBatter, progress <= 0):
  - The hands rest together in front of the chest, 0.42 m below the shoulders' midpoint. A side-on chest faces -X
    for a right-hander.
  - The bat rests on the ground in front of the back foot's toes, angled back from the hands (`batQuatFromBlade`).
  - Knees flexed (drop 0.11) and lean 16 degrees.
- `seatBottomHand`: moves the bottom wrist target until the bottom palm socket sits 13 cm down the handle from the
  top palm (stance and live).
- Measured (tools/gripcheck.mjs): bottom palm 15 cm -> 5 cm from the handle axis (inside the glove); hands together
  at the top of the handle.
- ikprobe now reports the bottom WRIST 1.8-2.8 cm from its old target: the palm, not the wrist, is now on the handle.
- Kit whites brightened in game: x1.2 shirt, x1.12 trousers (read ~76 % grey).
- Pose / stadium suites 300 passed. Screenshots: look-stance2-*.png.
- Pads: ONE knee bolster across the cane rolls, which now run straight through the knee (three stacked knee rings read
  as doughnuts). Built on Colab (`job_batter.py`: MPFB install if needed + batter + KTX2), batter 2.9 MB, assets 21/21,
  screenshot look-knee-front.png. VM stopped afterwards.

### Animation pass (2026-12-06): walking, bowling action, batting shots (player: "bowler goes backwards")
- Backwards walking:
  - Cause: after the follow-through the bowler (and every fielder) is posed from the engine agent with
    `rotation.y = a.facing` (toward the ball / batter) even while walking back to a spot. They moonwalked.
  - Below 1.2 m/s the standing pose slid across the grass.
  - Now: moving faster than 0.4 m/s and not playing the ball, they face the direction of travel (smoothed turn,
    8 / s). New `poseFielderWalk` (upright, +/-0.33 m steps, phase from distance so the feet stay planted) up to
    2.2 m/s, the run cycle above. The bowler's walk-back uses the walk.
  - Checked: tools/frontcheck.mjs (root +z = toes at rotation 0), tools/walkshots.mjs.
- Bowling action (`poseBowler`): real phases keyed:
  - gather / bound: arms up, front knee lifting;
  - back-foot contact: ~88 deg side-on, leaning back, front arm high at the batter, ball hand low behind;
  - front-foot contact: braced stride, front arm pulling down;
  - release: unchanged (tall, arm vertical);
  - follow-through: trunk 40 deg over the front leg, arm across the body, back leg swinging through.
  - Strip: test-results/shots/bowl1-strip.png (tools/bowlaction.mjs, dev `debug.bowlT`).
  - releaseprobe: hand-ball gap only along the flight (57-75 cm at the sparse headless frame rate; heights match).
- Batting shots (SHOT_KEYS):
  - straight / cover drives: 0.72 m front-foot stride, knee bent (drop 0.18-0.19), lean 28-30, bat vertical by the
    front pad.
  - forward defence: 0.64 m stride, lean 30, bat angled down, hands ahead.
  - Strips: drive1-strip.png, def1-strip.png (tools/shotstrip.mjs + tools/strip.py).
- Full suite 753 passed / 9 skipped.

### Loop round 1 (2026-12-06): umpires; Codex modelling of bat, stumps, floodlights, roof trusses
- Umpires:
  - `human_players.py` role 'umpire': MakeHuman on the fielder skeleton, wide-brim hat; built on Colab.
  - Game: two umpires, at the bowler's end 2 m behind the stumps (leans in to watch the delivery) and at square leg
    (flips for left-handers). Light-blue shirt, dark trousers (tinted in game). `poseUmpire`.
  - Screenshots ump-bowlend.png / ump-sqleg.png.
  - To fix: the hat crown is too tall (reads as a chef's hat).
- Codex (gpt-6.2-sol, high, workspace-write; scripts only, reviewed by Claude, built on Colab):
  - bat: 965 mm, 64 mm spine, 40 mm edges, rounded toe, concave face, splice, ribbed round grip, rear sticker.
    Origin unchanged, so the hand socket placement holds.
  - stumps 711 x 35 mm with bail grooves; barrel-and-spigot bails.
  - 32 steel roof trusses under the canopy; four tapered lattice floodlight towers with platforms and 6x4 lamp grids.
  - Estimated triangles: equipment ~9k (budget 30k), stadium ~65k (budget 120k).
- Installed: stadium 2.76 MB, equipment 306 KB. Assets 21/21.
- PENDING: visual check of the new stadium / equipment. Only 514 MB free; screenshots skipped.
- Gotcha: `codex exec` needs `< /dev/null` in the background, or it waits on stdin.

### Hand-keyed bowling action clip (2026-12-06, player's choice: Hitwicket-style keyed animation, not mocap)
- `tools/cricket/anim_bowl.py`, Blender on Colab (`job_anim_bowl.py` / `job_bowlclip.py`), animated the way an
  animator does it:
  - IK handles on the hands and feet with elbow / knee poles; hips, shoulder overlap and a head kept on the target.
  - 11 key poses on Catmull-Rom curves (30 fps, 1.6 s): gather, jump with the front knee up, side-on back-foot
    contact (front arm high, bowling arm back), braced front-foot contact, release at 0.7333 s with the arm vertical,
    deep follow-through, recovery over the feet.
  - Baked to bone keys as clip "Bowl" in bowler.glb; leftover "ArmatureAction" helper actions are deleted.
- Game: AnimationMixer plays "Bowl" by clip time (`poseBowlerAt`) for the action, the release calibration and the
  debug view. `?bowlclip=0` = the old procedural action, for comparison.
- Asset test expects 3 bowler clips; manifest animations 3. Assets 21/21. In-game strip: clip1-strip.png.
- The run-up is still the procedural run-up cycle (next, if the player likes the action).
