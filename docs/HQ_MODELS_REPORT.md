# HQ models review

## 1. Audit

The fixed stance has a 39.6 cm foot span. At 0.18 the straight drive reaches its measured backlift. The 0.42 contact frame stretches the base to 120.7 cm. The pads read as a single bright shell, the gloves merge into the sleeves and the keeper's spherical mitts leave fingers exposed. The same face, hair and suit recur across the field. The skin has diffuse detail but lacks pore relief. Shirt folds survive close inspection better than the cuffs and waist. The bowler has no distinct wrist trim. The umpire needs role-specific details beyond the hat. Willow is flat tan and the live seam is an oversized smooth hoop. The baked outfield pattern dominates the subtle surface detail.

| Installed asset | Bytes | Triangles | Texture inventory |
|---|---:|---:|---|
| Batter | 4,322,520 | 49,652 | 3 Ã— 2048, 2 Ã— 1024, 2 Ã— 512 |
| Bowler | 4,275,964 | 41,408 | as batter plus 2048 hair |
| Fielder and keeper | 4,555,680 | 39,822 | as bowler |
| Fielder LOD | 3,628,128 | 14,995 | as bowler |
| Umpire | 4,429,980 | 44,672 | as bowler |
| Equipment | 313,908 | 8,998 | none. Bat 1,322 and ball 2,236 |
| Stadium | 18,639,456 | 307,443 | up to 4096 |

The counts describe unique GLB meshes. See [full inventory](../test-results/hq/1/audit.json) and [joint measurements](../test-results/hq/1/before-angles.json). Performance baseline at 1280 Ã— 720 was 205 calls, 997,274 triangles and 33.3 ms median at 0.7 scale. Ultra broadcast still recorded 257 calls.

![Broadcast before and after](hq/game.jpg)

## 2. Bat and ball

The shipped blade already has a bowed face, splice, shoulders, spine and unbranded rear decal. Its width is 108 mm, its maximum section is 64 mm deep and its edges reach 40 mm. The replacement grip preserves the GLB endpoints at âˆ’780 and +185 mm. A 44-rib lathe replaces the coarse sleeve on the higher tiers. A deterministic 1024Â² colour, normal and roughness set follows the loft UVs. The dark toe strip is a material treatment.

The match ball now uses a 72 mm sphere, a raised ridge under 72.9 mm overall, six rows of stitch relief and offset quarter joins. Its 512Â² maps vary the finish across hemispheres. Coloured kit selects white leather. The hand ball shares the match geometry and material. The visibility pass still uses the physics radius. The low-tier path retains the old hoop and sphere.

![Bat](hq/bat.jpg)
![Ball](hq/ball.jpg)

## 3. Batter and keeper

The existing MakeHuman meshes, skeletons, skin weights and hand-keyed clips remain in the GLBs. The new parts use the same skeleton, grouped as one coloured skin per actor. The keeper has shorter ribbed guards, segmented mitts, dark thumb webs and cuffs. The keeper's hand colour follows bind-space wrist position so the other fielders keep bare hands. The striker has cuffs, buckles, instep padding, side protection and strap detail. Small tiled normals and warm sheen supplement the existing skin. The original cloth normal maps, collar, articulated finger rolls, helmet grille, pad rolls and straps remain.

The straight drive retains its small trigger and existing follow-through. The stance still reads low and the front stride looks long. The shared faces and high shoulders are conspicuous in close-up. A new thigh-guard silhouette, new anatomy and a batting rebake remain open.

![Batter](hq/batter.jpg)
![Keeper](hq/keeper.jpg)

## 4. Bowler and umpire

The bowler keeps the long sleeves and action. A two-tone band sits on the non-bowling wrist. Sole, heel and stud details follow the feet. The umpire keeps the wide-brim hat, dark trousers and signal clips. The counter is largely hidden in the clasped hands. Placket and pocket shading use bind coordinates. These secondary details are subtle at game distance.

![Bowler](hq/bowler.jpg)
![Umpire](hq/umpire.jpg)

## 5. Fielding

The fixed step stores torso yaw separately from the heading used for reach and throws. A chase favours ball bearing with up to 0.24 radians of lead. Ground interception favours travel. An overhead reverse catch faces the ball. The render path uses distance-driven reverse and lateral steps, with a 540Â°/s turn limit and separate head tracking. The lower-detail outfield mesh remains in use. The slip image shows the ready pose. The seeded test measures chase yaw separately.

![Slip](hq/slip.jpg)

## 6. Ground

The existing ambientCG grass and ground scans, painted geometry and mowing atlas remain. The turf shader warps fine blade sampling, strengthens large patches and blends the last stripe into an oval collar. The pitch combines warmer clay, noise-contour cracks and stronger marks at the simulation coordinates. The broadcast comparison above uses the same position and target. The mowing pattern remains intentionally regular.

## 7. Provenance and verification

No new external assets were acquired. The original procedural equipment, MakeHuman and Quaternius sources and CC0 environment inputs remain covered by [the manifest](../assets/manifest.json) and [licence records](ASSET_MANIFEST.md). New geometry and textures are generated by project code. The table applies before and after because no installed GLB changed.

Colab could not access its normal profile. The writable profile required Google sign-in. No VM was created. Blender, rebaking, KTX2 installation, meshopt reprocessing and Colab turntables were unavailable. Four-angle browser captures under test-results/hq use the installed game assets. They are useful for checking silhouettes but do not demonstrate an offline rebuild. The same local folder contains checks and full-size evidence. The paired images in this report travel with the Git bundle.

The original checkout denied creation of .git/index.lock. The seven phase commits were assembled on feature/hq-models in a separate local bare repository based on be0606a. The checkout retains the working changes. No push or merge was attempted.

### Measurements

| View | Calls | Triangles | Median frame | Scale |
|---|---:|---:|---:|---:|
| Performance before | 205 | 997,274 | 33.3 ms | 0.7 |
| Performance after | 205 | 997,274 | 33.4 ms | 0.7 |
| Balanced after | 243 | 1,910,860 | 50.0 ms | 0.7 |
| Ultra after | 250 | 2,877,137 | 83.3 ms | 0.7 |

Each row is a three-second browser sample. The after runs overlapped CPU tests. The 0.1 ms difference does not establish parity or a regression. All three tiers passed the graphics spec. The renderer selects equipment and extra kit at asset load. A tier change within a session does not rebuild those parts. The final shirt shader iteration fix and fielding CPU optimisation came after the budget sample. The final portraits include those changes.

TypeScript, ESLint, the production build and 11 Python asset tests passed. The build warned about large JavaScript chunks. Bat clearance and grip passed in separate Chrome runs. The first Vitest pass had nine timeouts with Chrome running. A separate run of six files passed all 41 tests, including those nine. The final full Vitest rerun with two workers and Chrome closed passed 899 tests with 9 skipped across 112 files. Logs are under test-results/hq/7. No live-camera acceptance was performed.

### Matched stance and action cameras

| Moment | Before | After |
|---|---|---|
| stance | [side](../test-results/hq/1/before-stance-side-on.png) · [end](../test-results/hq/1/before-stance-behind-bowler.png) | [side](../test-results/hq/7/after-stance-side-on.png) · [end](../test-results/hq/7/after-stance-behind-bowler.png) |
| backlift | [side](../test-results/hq/1/before-backlift-side-on.png) · [end](../test-results/hq/1/before-backlift-behind-bowler.png) | [side](../test-results/hq/7/after-backlift-side-on.png) · [end](../test-results/hq/7/after-backlift-behind-bowler.png) |
| contact | [side](../test-results/hq/1/before-contact-side-on.png) · [end](../test-results/hq/1/before-contact-behind-bowler.png) | [side](../test-results/hq/7/after-contact-side-on.png) · [end](../test-results/hq/7/after-contact-behind-bowler.png) |
| bowler-bfc | [side](../test-results/hq/1/before-bowler-bfc-side-on.png) · [end](../test-results/hq/1/before-bowler-bfc-behind-bowler.png) | [side](../test-results/hq/7/after-bowler-bfc-side-on.png) · [end](../test-results/hq/7/after-bowler-bfc-behind-bowler.png) |
| bowler-ffc | [side](../test-results/hq/1/before-bowler-ffc-side-on.png) · [end](../test-results/hq/1/before-bowler-ffc-behind-bowler.png) | [side](../test-results/hq/7/after-bowler-ffc-side-on.png) · [end](../test-results/hq/7/after-bowler-ffc-behind-bowler.png) |
| bowler-release | [side](../test-results/hq/1/before-bowler-release-side-on.png) · [end](../test-results/hq/1/before-bowler-release-behind-bowler.png) | [side](../test-results/hq/7/after-bowler-release-side-on.png) · [end](../test-results/hq/7/after-bowler-release-behind-bowler.png) |
| keeper-crouch | [side](../test-results/hq/1/before-keeper-crouch-side-on.png) · [end](../test-results/hq/1/before-keeper-crouch-behind-bowler.png) | [side](../test-results/hq/7/after-keeper-crouch-side-on.png) · [end](../test-results/hq/7/after-keeper-crouch-behind-bowler.png) |
| slip-crouch | [side](../test-results/hq/1/before-slip-crouch-side-on.png) · [end](../test-results/hq/1/before-slip-crouch-behind-bowler.png) | [side](../test-results/hq/7/after-slip-crouch-side-on.png) · [end](../test-results/hq/7/after-slip-crouch-behind-bowler.png) |
