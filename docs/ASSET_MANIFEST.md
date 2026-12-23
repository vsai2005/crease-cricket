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

Triangle counts come from the stored primitive indices. Five player GLBs reference shared local KTX2 images. The other runtime GLBs and the Innerscene GLB are self-contained. The three procedural Blender files remain in `assets/originals` alongside the source kits. [Byte hashes and GLB metrics](../assets/manifest.json)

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

- stadium.glb SHA-256 `8a7d7f9cbc1620160e81e20fcad25685216f78a4ded72985d55e8bd6639eb4ed` (sun layer and seat shade baked again on 2026-12-19, see the last section; before that `4bc62605443359b2aaaf32cf1c22cbdd2dd82e44806ef42236f3686f0698ba88`)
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

## Shared player maps · 2026-12-19

The current player exports supersede the historical HQ hashes above. The [Quaternius source](https://quaternius.com/packs/universalbasecharacters.html)
and [MakeHuman system assets](https://static.makehumancommunity.org/assets/assetpacks/makehuman_system_assets.html)
are CC0 1.0. The seven textures below retain the original KTX2 bytes. The five player files keep the original
meshopt streams. All map paths are relative to the GLBs and use content hashes for immutable caching.
Run `python3 tools/share_players.py /tmp/crease-shared` with a new output path to reproduce this set from
Git commit `094bcbc`. The script writes a staged manifest and assets without overwriting the source.

| File | Bytes | Source and licence | SHA-256 |
| --- | ---: | --- | --- |
| `batter.glb` | 1,752,176 | Both CC0 sources above and CREASE | `dfda67388bdcb8bc5c38ddb78f0e388ba1aad1357aac63e5d400d45cec868004` |
| `bowler.glb` | 1,076,808 | Both CC0 sources above and CREASE | `fed24e94be7f54e227ce7436d4d0eec46e7d75336cff86e66fb9121928330347` |
| `fielder.glb` | 2,042,124 | Both CC0 sources above and CREASE | `f966cd278b117b1b2f492898cd45aefc55df76f93c05883aee90dcf47f91310b` |
| `fielder_lod.glb` | 328,992 | Both CC0 sources above and CREASE | `866b5fd08acc4976094a7e5b80e470af26133ae5ded5f8a80f30382e5cb2ac77` |
| `umpire.glb` | 1,081,972 | Both CC0 sources above and CREASE | `2f8e49abe568cf67f3f0056625bd5ae3fb96add458fa915ebd7515f9bb46764a` |
| `players/eyes-b1aee484b5c2a9d8.ktx2` | 8,754 | [CC0](https://quaternius.com/packs/universalbasecharacters.html) | `b1aee484b5c2a9d8b92c34de9da0f0a873b35d0f29d3d3f899ba5c98d5aa8c0e` |
| `players/hair-4587629ba70194de.ktx2` | 121,467 | [CC0](https://quaternius.com/packs/universalbasecharacters.html) | `4587629ba70194de732d719c0012d2f7099b3aa7ec9a3e06956afe29133042db` |
| `players/kit-cream-d81e1e08808de419.ktx2` | 212,165 | [CC0](https://static.makehumancommunity.org/assets/assetpacks/makehuman_system_assets.html) | `d81e1e08808de419074c2c526b5f95483eba6aade6ef048a44a7447c2c1eb360` |
| `players/kit-normal-38e54cc5a4515cba.ktx2` | 1,860,405 | [CC0](https://static.makehumancommunity.org/assets/assetpacks/makehuman_system_assets.html) | `38e54cc5a4515cba3ed875337d1cc575da817144350a7960ff29cfe82ea1a330` |
| `players/shoes-c9b1427153a8cd09.ktx2` | 140,894 | [CC0](https://static.makehumancommunity.org/assets/assetpacks/makehuman_system_assets.html) | `c9b1427153a8cd095682ecc8216abd760366cd058ecbbdec917545aad3758d9b` |
| `players/skin-75175b3ed52bb790.ktx2` | 97,046 | [CC0](https://quaternius.com/packs/universalbasecharacters.html) | `75175b3ed52bb790649007820d7d1b8553a61e766825313601462bf1fac807d7` |
| `players/skin-normal-423abafd1ee3d81c.ktx2` | 1,082,259 | [CC0](https://quaternius.com/packs/universalbasecharacters.html) | `423abafd1ee3d81c310a5c3eb9cab5b29dec4361c7aee61eea3cd0d5f9c101eb` |

## Full-detail batter · 2026-12-19

`batter_premium.glb` is 4,128,448 bytes, SHA-256 `3757b64dbad2ca5cfa2143754f6bed30cabc8eba4b706739c7281463fbd6d49d`, CC0 1.0.
High (phone), Ultra and Balanced on desktop load it. Every other case, and any failed download, uses `batter.glb`
(1,666,536 bytes, SHA-256 `6e3448cc31ea76ee99d2c059514fde01238fcc811cc76d5da1b19daa179de565`), which keeps its model and has the same new clips.

| Part | Origin |
| --- | --- |
| Skeleton, sockets, shoes, five-finger gloves | Unchanged from `batter.glb` at commit `094bcbc` (SHA-256 `88eae40d…`): Quaternius UBC and MakeHuman, both CC0 |
| Stance and eight stroke clips | Original hand-keyed CREASE motion, `tools/cricket/anim_bat.py`. No motion capture |
| Shirt, trousers, pads, glove padding, helmet, grille, collar, straps, crest | Original CREASE work, `tools/colab/premium_kit.py` and `premium_batter.py`. The trouser solve starts from the MakeHuman CC0 trousers |
| Head, forearms, eyes, brows, lashes, skin colour | [MakeHuman system assets](https://static.makehumancommunity.org/assets/assetpacks/makehuman_system_assets.html), CC0, shaped with MPFB's own sliders by `tools/colab/premium_human.py`. A mix of slider targets, not a likeness of any person |
| Hair | [Quaternius Universal Base Characters](https://quaternius.com/packs/universalbasecharacters.html), CC0, from `bowler.glb` at `094bcbc` (SHA-256 `950de711…`), pressed inside the helmet |
| Bat stickers and ball marks | Drawn at run time by `apps/web/src/render/batFinish.ts`. "CREASE" is this game's own name, not a maker |

It shares `players/shoes-c9b1427153a8cd09.ktx2` and `players/hair-4587629ba70194de.ktx2`. The eight other maps are embedded.
No real player, team or sponsor is depicted. Photographs were used only to compare the pose and kit by eye; none is stored here.

Rebuild on a Colab CPU VM, stage, then copy the staged files into place:

```sh
GFX_BATTER_ONLY=1 GFX_SESSION=batter bash tools/colab/gfx.sh job tools/colab/job_premium.py /tmp/batter-out
python3 tools/install_premium.py /tmp/batter-out /tmp/batter-stage
GFX_SESSION=batter bash tools/colab/gfx.sh stop
```

## Turf scan · 2026-12-19

`textures/turf_scan.ktx2` is 275,905 bytes, SHA-256 `3aff36f9f572a4505357c7758c3adaae02a3facabe53559d1b35ce02573102be`.
Source: [ambientCG Grass004](https://ambientcg.com/view?id=Grass004), [CC0 1.0](https://docs.ambientcg.com/license/), file
`Grass004_1K-JPG_Color.jpg` from [Grass004_1K-JPG.zip](https://ambientcg.com/get?file=Grass004_1K-JPG.zip), SHA-256
`9e1c60da44b34a9738b1256ba827541f097dc583521b1d281e61b5f4b4217bc5`. `tools/colab/job_turf.py` removes the slow lighting in the
scan and divides it by its mean colour. Performance, and Balanced on a phone, never request it.

## Full-detail squad, crowd and stadium sun · 2026-12-19

All optional except the stadium: High (phone), Ultra and Balanced on desktop load them. Otherwise the standard players and crowd are drawn.

| File | Bytes | Licence | SHA-256 |
| --- | ---: | --- | --- |
| `squad_premium.glb` | 1,543,132 | CC0 1.0 | `b5f920140648abd24ce799848e57fd9a7164cc7656f8067d1efb05cb50579fc6` |
| `textures/crowd_people.ktx2` | 511,070 | CC0 1.0 | `4acd05e95ae081263b88b722de4f9eee3d860049af14978fad2104f5c8364dd5` |
| `textures/lobby_poster.webp` (the game's own lobby view, `tools/lobby_poster.mjs`) | 170,756 | Original project work | `17e3aa5b0c492abc46767740831990d46acb5bae3ce575c1f162a4804f4b72c2` |
| `stadium_seats_light.bin` | 45,312 | Original project work | `6a5695fc2b551663a0a0b0a5e95248fe144bbd99359172bdb0a64a5d46656ed5` |
| `stadium.glb` | 15,268,372 | As before | `8a7d7f9cbc1620160e81e20fcad25685216f78a4ded72985d55e8bd6639eb4ed` |

| Part | Origin |
| --- | --- |
| Three heads, hands, eyes and hair; 32 spectators with their clothes | [MakeHuman system assets](https://static.makehumancommunity.org/assets/assetpacks/makehuman_system_assets.html), CC0, shaped with MPFB's own sliders. Not a likeness of any person |
| Cap, sun hat, wicketkeeping gloves | Original CREASE work, `tools/colab/premium_squad.py` |
| Lower trouser legs | The cloth of `batter_premium.glb`, mirrored below the knee and given a hem, by the same script |
| Spectator clothes | Colours changed and chest prints painted out by `tools/colab/premium_people.py`. No logo or text is readable |
| Sun on the stands | Ray casts and Cycles bakes against the stadium itself, `tools/colab/premium_sun.py`. The earlier sun layer was empty |

Rebuild on a Colab CPU VM after `job_premium.py`, on the same VM:

```sh
for job in squad people stadium_sun; do
  GFX_BATTER_ONLY=1 GFX_SESSION=batter bash tools/colab/gfx.sh job tools/colab/job_$job.py /tmp/$job-out
done
PYTHONPATH=tools python3 tools/install_match.py /tmp/squad-out /tmp/people-out /tmp/stadium_sun-out
GFX_SESSION=batter bash tools/colab/gfx.sh stop
```

`gfx.sh` sends `stadium.glb` as it was before the sun moved, and the job checks its hash: the seat shade must change only once.

## The stadium for phones (2026-12-23)

Cut from `stadium.glb` by `node tools/slim_stadium.mjs` (`--check` compares). Nothing is recompressed or drawn anew.

| File | Bytes | Licence | SHA-256 |
| --- | ---: | --- | --- |
| `stadium_phone.glb`: no single seats, light map at half width and height | 4,908,008 | As `stadium.glb` | `ee0bee5ba9e827eded9e9325738c75f0c3983215ba5baa20c98e84e4a5919f29` |
| `stadium_seats.glb`: the single seats, fetched only when a phone is set to better graphics | 5,288,192 | As `stadium.glb` | `94b5c82b5944fa134d51b30b2fc71d20c56b4e8ca7fe16b5a7ac361c9de5061f` |

## Sounds (2026-12-23)

`tools/sounds.mjs` cuts both files from recordings that their own Freesound pages list as CC0 1.0 (read on 2026-12-23). It
downloads the high-quality previews and refuses a file whose SHA-256 has changed. The bounce, the catch, the whoosh of a miss
and the crowd on a device that cannot read these files are still made by the program (`apps/web/src/audio.ts`).

| File | Bytes | SHA-256 |
|---|---|---|
| `sound/crowd.m4a` | 433,427 | `49713bcfe627a5f23c23ecf429c1f6d9cea0a51b5d1918fc2b47f69bf345e964` |
| `sound/bat.wav` | 127,052 | `ec33c3abf5d4ce2540fcf65ee8267f4535837b10a7883f1dbd17304a90592fed` |

| Recording | By | Used for | SHA-256 of the download |
|---|---|---|---|
| [Mexican Wave](https://freesound.org/s/141254/) | OroborosNZ | Murmur between balls, a passing wave | `9a3ed3473eac49ae6b53bd99a2b8d1dfd7ca5b27ab464255973cfd088e84c3ed` |
| [CRWDReac-SOCCER_Millerntor Stadium Crowd Reaction Excited 01](https://freesound.org/s/829453/) | itmightgetloud | Fours, sixes and wickets | `71acd26f6bccdacb1c30d4cb299ff400917dec2856adc3c9414a8609d04acfdc` |
| [applause cheer medium crowd ext close outdoor festival performance](https://freesound.org/s/629852/) | kyles | Applause | `13dc33e10435b3a3aa097738fe9c42220fce6f25c1e3f95ae545b032316708fe` |
| [Crowd Ooohs and Ahhhs in Excitement](https://freesound.org/s/264499/) | noah0189 | Edges, near misses and dropped catches | `2602cb507d42d79b0d62873bb58e330873a03b5c544922b5cf13850d118858e1` |
| [Cricket ball bouncing on a bat](https://freesound.org/s/594342/) | GH0STY_XD | Bat on ball, falling stumps | `3a3e5db0a05cdada4aae487249d6c913c972439637ec34bda545d223ea49d61c` |

## Recorded movement (2026-12-24)

`public/assets/anim/match_moves.json`: eleven short parts of recordings from the
[Carnegie Mellon University Graphics Lab Motion Capture Database](https://mocap.cs.cmu.edu/), created with funding from NSF EIA-0196217, in the
BVH conversion by Bruce Hahne (cgspeed.com) as kept at [una-dinosauria/cmu-mocap](https://github.com/una-dinosauria/cmu-mocap). Its
[READMEFIRST](https://github.com/una-dinosauria/cmu-mocap/blob/master/READMEFIRST.txt) says: "This data is free for use in research and commercial
projects worldwide." Credited on the credits page. The source files and their checksums are in `assets/manifest.json` (`match-moves`).
