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
