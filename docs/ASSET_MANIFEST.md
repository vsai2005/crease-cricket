# Asset provenance and preparation

## Environment rebuild A

The Colab job prepares a daytime and a twilight sky from Poly Haven and incorporates ambientCG grass and soil scans. The sources are listed under CC0 1.0 by the providers. The installer records the SHA-256 of each downloaded source and each installed file after the job runs.

<!-- env-a-provenance:start -->
| Input | Licence | Download SHA-256 |
| --- | --- | --- |
| [kloofendal_48d_partly_cloudy_puresky](https://dl.polyhaven.org/file/ph-assets/HDRIs/hdr/1k/kloofendal_48d_partly_cloudy_puresky_1k.hdr) | [CC0 1.0](https://polyhaven.com/license) | `fd94c84997b8a3c353b62c2125a9b44e19509956986a126e472684432a02d798` |
| [qwantani_moonrise_puresky](https://dl.polyhaven.org/file/ph-assets/HDRIs/hdr/1k/qwantani_moonrise_puresky_1k.hdr) | [CC0 1.0](https://polyhaven.com/license) | `6505b4c9869ed519772d90cc88e1fe9aa8e0fdfa86c7d7826c55f94a253fce6d` |
| [Grass001](https://ambientcg.com/get?file=Grass001_1K-PNG.zip) | [CC0 1.0](https://docs.ambientcg.com/license/) | `43e6807e6fab786978a967a74b0a3abae9b43fadcce0f269e2e8045c758d5a3e` |
| [Ground037](https://ambientcg.com/get?file=Ground037_1K-PNG.zip) | [CC0 1.0](https://docs.ambientcg.com/license/) | `cbd75f0660870b3299a68c4fe7fd54efb3951cf992d4295961209619eb284c47` |

The 512 × 256 day RGBE sky has SHA-256 `41fbbf064fe1e366f056955458a0d39f8839d96d4e5b9685e68133290e97d7fb`.

The 512 × 256 night RGBE sky has SHA-256 `a5fac28941994d0d8e693f418ca0b50ef51e58571d1a01ae242a7e39ceda2c03`.

The build report records stadium counts and packed texture sizes. [Environment A metrics](../assets/processing/env-a-metrics.json)
<!-- env-a-provenance:end -->

## Existing assets

The machine-readable manifest records local paths, byte lengths, SHA-256 hashes, provenance, licenses, and review status. It covers the 3D models, local typefaces, and pinned MediaPipe assets. The originals and optimized exports are stored separately. [Asset manifest](../assets/manifest.json)

| Asset | Triangles | Materials | Images | Skin joints | Role |
| --- | ---: | ---: | ---: | ---: | --- |
| Procedural stadium | 14,604 | 7 | 0 | 0 | Runtime placeholder |
| Procedural athlete | 3,840 | 7 | 0 | 1 | Runtime rigid-node rig with an unused one-joint skin |
| Procedural equipment | 348 | 3 | 0 | 0 | Runtime wickets and ball |
| Quaternius Superhero Male original | 14,318 | 3 | 7 | 65 | Source glTF, binary buffer and seven textures |
| Quaternius prepared base | 14,318 | 3 | 7 | 65 | Preview and retarget candidate |
| Innerscene cricket kit | 4,860 | 5 | 8 | 0 | Original bat, wicket and ball reference |

Triangle counts come from the stored primitive indices. All runtime GLBs and the Innerscene GLB are self-contained. The three procedural Blender files remain in `assets/originals` alongside the source kits. [Byte hashes and GLB metrics](../assets/manifest.json)

The retained Quaternius asset is `Superhero_Male_FullBody.gltf` from the free Universal Base Characters Standard pack. The author dedicates the pack to CC0. All nine retained files, including the mirror's source note, matched the public mirror at commit `e56c521f6e2d27908ec33b7175ea04215fe3a03c`. The retained bundle includes the male asset and its dependencies. The official archive checksum was outside this acquisition. [Author’s pack page](https://quaternius.com/packs/universalbasecharacters.html) · [Pinned acquisition mirror](https://github.com/olccamy/CanvasPro/tree/e56c521f6e2d27908ec33b7175ea04215fe3a03c/assets/characters/quaternius/universal-base) · [CC0 1.0 legal text](../assets/licenses/cc0-1.0.txt)

The Blender 5.3 export places the character inside a transform node, centers its evaluated bounds horizontally, and scales the bounds to 1.8 metres above the ground. It tints the hair material while preserving the color texture, embeds seven images capped at 1,024 pixels, and retains all 65 original skin joint names and three weighted UV primitives. The asset viewer loads a losslessly meshopt-compressed GLB derived from the retained Blender export. Cricket kit design, skeletal retargeting, deformation review, and animation contact validation remain open. [Browser GLB](../public/assets/quaternius_base.glb) · [Blender export](../assets/optimized/quaternius_base.glb) · [Blender export report](../assets/processing/quaternius-final-export.json) · [Texture, material and joint checks](../assets/processing/quaternius-validation.json)

Innerscene's exact file listing identifies the cricket kit as its original model and releases it under CC0 1.0. The 7,860,512-byte GLB is preserved under `assets/originals/innerscene`. The runtime uses the project's procedural equipment. Fit and visual review are pending for the Innerscene candidate. [Original listing](https://www.innerscene.com/tools/library/3d-parts/cricket-bat-and-stumps-9f5dd29c) · [Library terms](https://www.innerscene.com/tools/library/terms)

The local Barlow Condensed and Inter font files contain TrueType binaries, as declared by the CSS `format('truetype')`. The downloaded filenames use `.woff2`. The pose model and WASM provenance, including the pinned npm package version, are recorded with the motion implementation. [Barlow Condensed license](../assets/licenses/barlowcondensed-OFL.txt) · [Inter license](../assets/licenses/inter-OFL.txt) · [MediaPipe artifacts](motion.md#model-and-wasm-provenance)

## Local tools

Run the structural checks and tests from the repository root with Python 3.12.

```powershell
python tools/validate_assets.py --manifest assets/manifest.json
python tools/validate_assets.py --allow-external assets/originals/quaternius/Superhero_Male_FullBody.gltf
python -m unittest discover -s tests -p test_assets.py -v
```

The parser checks GLB 2 headers and chunk lengths, buffer and accessor bounds, uncompressed primitive indices and triangle counts, texture references, local dependencies, and manifest hashes. It reports both unique mesh triangles and triangles referenced by the file's nodes. Compressed geometry and sparse primitive indices require another validator. Rendered appearance, deformation and runtime performance require separate review. [Khronos glTF 2.0 specification](https://registry.khronos.org/glTF/specs/2.0/glTF-2.0.html)

Use Blender's headless pipeline for local glTF and GLB files. Inspection reports evaluated bounds, UV layers, material slots, armatures, bone names and image sizes. Export supports uniform height adjustment, center and ground alignment, yaw, material tint and texture size caps. Optional mesh validation repairs invalid data. Smart UV projection applies to static meshes missing UVs. Static decimation writes a separate `_lod1.glb` file. Skinned and morphed geometry require an authored LOD.

```powershell
$blender = 'C:/Program Files/Blender Foundation/Blender 5.3/blender.exe'
& $blender --background --factory-startup --disable-autoexec --threads 2 --python-exit-code 1 --python tools/asset_pipeline.py -- inspect public/assets/quaternius_base.glb
& $blender --background --factory-startup --disable-autoexec --threads 2 --python-exit-code 1 --python tools/asset_pipeline.py -- export assets/originals/quaternius/Superhero_Male_FullBody.gltf assets/processing/quaternius_base_review.glb --label CreaseCharacterBase --target-height 1.8 --center-ground --tint 'MI_Hair_1=#AFC9F6' --texture-limit 1024 --report assets/processing/quaternius-review.json
```

## Colab queue and budget

The SQLite queue reserves estimated CU per UTC month under the 50/50/30/30/20/20 ceilings. It serializes claims and blocks dispatch when the official account balance or active assignment count is unknown. Dry runs are local estimates. The installed Google Colab CLI 0.8.0 documents Linux and macOS support. The Windows host supports the queue and dry-run workflow, and live dispatch is blocked on this host. Account balance remains unknown. This project has used zero Colab CU. [Colab CLI](https://github.com/googlecolab/google-colab-cli) · [Project GPU budget](GPU_BUDGET.md)

```powershell
python tools/colab_jobs.py dry-run validation tools/validate_assets.py --estimate 1.00 --justification 'Illustrative queue estimate only'
python tools/colab_jobs.py status
```

On a supported host, `queue` records a project-local script, its hash, the workload justification and an estimate. Approved dispatch checks the official `colab usage` output before provisioning with `colab new`. It applies a time limit to `colab exec`, downloads and validates an optional artifact, and calls `colab stop`. The account delta is recorded separately from the estimate. The scheduler pauses further dispatch after uncertain cleanup or an exceeded estimate, and `reconcile` checks the runtime and balance before releasing the claim. Provider charges can vary from the planning estimate. Current coverage uses simulated provider responses and a local dry run. [Scheduler source](../tools/colab_jobs.py)

## HQ Blender masters

The CREASE project generated the equipment geometry and maps in [equipment.py](../tools/cricket/equipment.py) and [hq_pbr.py](../tools/cricket/hq_pbr.py). Original project procedural work. Installed equipment SHA-256 `fd139cb1b0487ae76453d623be5ee59dd3559ff24f52780f6f49659630418e84`.

The four HQ characters and their outfield LOD use the [MakeHuman Community system pack](https://files.makehumancommunity.org/asset_packs/makehuman_system_assets/makehuman_system_assets_cc0.zip) and [Quaternius Universal Base Characters](https://quaternius.com/packs/universalbasecharacters.html) rig under [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/). The pack SHA-256 is `b542127a8e25547c7c29c19f2d1d2adb9a664c80396ecd694095dbc8028a0107` and the rig source SHA-256 is `e7fcea214ecf8855afbf910b50de6f9c7d1decfb71ca28bad8a4481452dafeb4`. CREASE generated the additional tailoring, skin maps and clips.

- batter.glb SHA-256 `f8231b28c959e8686dd469ab536d2c03444149325a7de0cda6e51ac8edbc86ca`. Fitted thigh protection, fasteners, cuffs, insteps and stem guards. Nine clips including the revised straight drive.
- fielder.glb SHA-256 `71d637c9aab38153e9f620a10bed19c9e8af439b0ecd9fe87490768187ac4ed5`. Keeper gloves and gussets, short pads and studded shoes. Relaxed clavicles in crouch and rise, filtered 512 px skin normal. Thirteen clips shared with the unpadded outfield LOD.
- bowler.glb SHA-256 `4c950ecd5d643822e882b45254442f1dc43f13b7bce08250ea7152577e2b7d32`. Athletic build, wristband, sole, lacing and spikes. Run-up and both deliveries rebaked.
- umpire.glb SHA-256 `5b6e33688d2f98a69ed411e6dfc27bda0a8052b1142f20f1363ff0c207efe3e8`. Mature build, hat, breast pockets, front buttons and handheld counter. Seven signal and idle clips.

- fielder_lod.glb SHA-256 `d588bbc86c3ecb09cc7acd6bc236958b3a56fe6df19bebf54753b5e1eb1b2d21`. Lighter outfield body with the opaque eye shell removed.

HQ ground uses the same two ambientCG CC0 archive hashes recorded above. The installer checks both against the manifest before writing the surface maps. The V3 shell and lightmap remain in place.

- stadium.glb SHA-256 `4bc62605443359b2aaaf32cf1c22cbdd2dd82e44806ef42236f3686f0698ba88`
- stadium_grass_color.png SHA-256 `ac52876427108c625f477ecdc51ba1ac218fe232b91dc987399e407c51c98dcf`
- stadium_grass_normal.png SHA-256 `df94705c0f537de0b67f50c309208cade6459fa9597e31105d9259839647e7e5`
- stadium_pitch_color.png SHA-256 `6d238cf963cf3b8cd3880cc2f67eb78aeb783086782cbd3b7545548c56fb6763`
- stadium_pitch_normal.png SHA-256 `77da958c19d1cb8d32efd15183ec1445a8c22dbb729d3104e267176d3115b38e`
- stadium_apron_color.png SHA-256 `a6fc64a31dd4f97b0d6d88d30e92b7cfd6c5582be3d72e4692a874356bfaeb4a`
- stadium_grass_detail_color.png SHA-256 `2c91e577f2c7030106cf96b0bf11ecb76636fa31c545fe27b19f4d321691bd8c`
- stadium_pitch_roughness.png SHA-256 `c9735c20343d4fe73cbbae44033dc9e1c48d3dcee0ee4d53e2a742e901bbd210`

## Quaternius UBC and UAL Standard packs (Graphics V2 step 2, 2026-12-17)

All three are the free Standard versions, CC0 1.0 (licence text inside each zip, also `assets/licenses/cc0-1.0.txt`).
The paid Pro and Source versions were not used. Originals are kept, untracked, in `assets/originals/ubc_standard`,
`ual1_standard` and `ual2_standard`.

| Pack | Source | Zip SHA-256 |
| --- | --- | --- |
| Universal Base Characters [Standard] | https://quaternius.itch.io/universal-base-characters (free download) | `fdbf1804c90dfc1ea03e992bff7da2dfd1a79318e13270a660180f9308455f40` |
| Universal Animation Library [Standard] | https://opengameart.org/content/universal-animation-library | `18ff1a7215f4852b320203e8aaf02a1578b5c8eef9027fbaedfcedc7b85a3ac2` |
| Universal Animation Library 2 [Standard] | https://opengameart.org/content/universal-animation-library-2 | `ec0e40d6d78fe9aaad59e322f40865a8675c22f0745e291622e54520391a9217` |

The batter, bowler, fielder, fielder_lod and umpire GLBs use the UBC Superhero_Male head, neck, eyes, brows and hands,
and the Hair_Buzzed, Hair_SimpleParted and Hair_Beard meshes (rigged to the head bone), assembled by
`tools/colab/ubc_players.mjs`.

**UAL clips shipped (high-end step 4, 2026-12-19):** `public/assets/anim/field_ual.json` holds five clips retargeted onto
the game rig by `tools/retarget_ual.mjs`: Idle_Loop, Walk_Loop, Jog_Fwd_Loop, Sprint_Loop and Crouch_Idle_Loop from
UAL 1 (`Unreal Engine/AL_Standard.fbx`, converted in Blender on Colab by `tools/colab/ual_export.py`) (OverhandThrow from UAL 2 was
tried and not shipped). Derived from CC0 sources; no attribution required.
