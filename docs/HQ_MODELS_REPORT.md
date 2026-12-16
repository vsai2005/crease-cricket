# HQ cricket models · pass 3

The clearest close-up changes are the visible eyes on the umpire and slip fielder, cleaner cap edges and more distinct glove fingers. From the match camera the differences are smaller. The fielders share a team palette, with different caps, shoulder panels and sleeve bands. The boot shadows and highlights are easiest to see in the detail views.

![Fielders in orange, boot contact, helmet, red ball and match view, before on the left and after on the right](hq/pass3-ground.jpg)

### How to read the comparisons

Each row uses the same saved camera on both sides, with the earlier frame on the left. The browser captures use 960 × 720, a 36° vertical field of view, Ultra daylight and fixed render scale. Idle motion can change the pose slightly. The match sheet compares the fitted characters before and after the rendering changes, except for the orange team row. That row starts at the pass 2 baseline because the intermediate capture reverted to whites. It also includes the portrait changes.

The [local gallery](../test-results/hq/pass3/index.html) includes the full baseline and final sets, [camera coordinates](../test-results/hq/pass3/cameras.json) and [frame hashes](../test-results/hq/pass3/frames.json). All 192 indexed PNGs decoded and passed a contrast check. They include 35 Colab Cycles views of the five fitted character masters at 432 × 432, two samples each. These show the rest meshes before meshopt and browser shading. Both saved Colab stop logs confirm termination. The comparison sheets and inventory are committed. Full-resolution frames and logs stay in the local results folder.

### Footwork and guards

The straight drive, cover drive and forward defence have shorter front steps. All nine batter clips were rebaked. At 42% progress, the distance between foot bones fell from 1.088 to 0.989 m on the straight drive and from 1.164 to 1.068 m on cover. These are three-dimensional separations, including the width of the stance. The idle base remains about 0.396 m.

![Straight and cover drives before and after the shorter step](hq/pass3-stride.jpg)

The pad crowns curve back toward the knee. Blending the upper guard into the thigh lets it follow flexion while the bottom stays attached to the shin. Running `node tools/hq_guards.mjs` on the packed meshes found 575 blended vertices per batter pad with a peak thigh weight of 0.52. The keeper had 2,395 left and 2,400 right, peaking at 0.37. The sweep and crouch use the baseline and guard-stage meshes.

![Sweep and keeper crouch before and after guard weighting](hq/pass3-guards.jpg)

### Faces, hands and fit

The portrait pass changed temple and jaw width, chin, nose, brow, ears and skin colour by role. The eye area deforms with the face. Restoring the umpire UVs and removing the opaque lens on the outfield LOD brought back visible irises. These five rows start at the baseline.

![Batter, keeper, bowler, umpire and slip portraits](hq/pass3-faces.jpg)

The next pass narrowed the glove shell between fingers, tapered bare fingertips and aligned the piping with individual finger creases. The rows compare the portrait and hand stages.

![Keeper gloves, batter grip and bowler fingers](hq/pass3-hands.jpg)

The fit pass inset hidden chest skin, kept the shirt and trousers joined and extended the cropped hair edge inside the cap. The rows compare the hand and fitted stages.

![Cap edge, bowler hair, batter shirt and keeper crouch](hq/pass3-fit.jpg)

### Match rendering

The fielding shirts reuse their fabric shader and texture maps. Three trim patterns and four cap colours vary by slot without adding geometry or logos. Neighbouring spectator bays favour different colours. One instanced draw handles body, nearby sole and ball shadows. With sun shadows enabled, the ball contact fades out by 0.7 m. Detailed helmets use a clear coat. Lower leather roughness sharpens the highlight while retaining the existing scuffed hemisphere. The bat, ball and stadium GLBs are unchanged.

### Packed assets and licences

| GLB | Pass 2 bytes | Pass 3 bytes | Pass 2 triangles | Pass 3 triangles |
|---|---:|---:|---:|---:|
| Batter | 5,987,472 | 5,998,772 | 60,140 | 60,140 |
| Keeper / fielder | 5,926,776 | 5,945,784 | 62,748 | 62,748 |
| Bowler | 5,704,972 | 5,705,096 | 46,444 | 46,444 |
| Umpire | 5,707,392 | 5,707,464 | 45,760 | 45,760 |
| Outfield LOD | 3,628,128 | 3,628,176 | 14,995 | 14,015 |
| Equipment | 912,648 | 912,648 | 17,178 | 17,178 |
| Stadium | 15,548,132 | 15,548,132 | 309,059 | 309,059 |

The [pass 3 inventory](hq/pass3-inventory.json) counts each mesh once and lists texture dimensions, compression, clips and SHA-256 hashes. The bat contributes 5,210 triangles and the ball 6,528. Removing 980 triangles from each of nine outfield instances saves 8,820 triangles in the measured broadcast view before any changes in visible shadow instances.

No new external sources were introduced. The MakeHuman Community system pack and Quaternius Universal Base Characters rig are CC0 1.0, including the sources used for the outfield LOD. The existing ambientCG ground scans and Poly Haven skies are CC0. The kit patterns, equipment, mesh adjustments and animation changes are original project work. See the [licence record](ASSET_MANIFEST.md) and [source URLs, authors and hashes](../assets/manifest.json).

### Final checks on 41fc3d2

TypeScript, ESLint, the production build, the packed asset audit and all 11 Python asset tests passed. Vitest ran with two workers and reported 902 passed and 9 skipped. Vite warned that some minified chunks exceed 1,000 kB. The three Playwright specs ran separately with one worker each. All five browser tests passed. The [local verification folder](../test-results/hq/pass3/verify/final/) contains the logs and separate HTML reports.

The minimum sampled blade clearance was 0.29 mm in stance, within the test's 5 mm tolerance. The largest bottom-hand error was 0.73 mm on the pull against a 20 mm limit. Both specs sampled 31 positions for each of straight, cover, pull, sweep, defend and loft. Clearance also sampled stance.

| Broadcast tier | Calls before → after | Triangles before → after | Scale before → after | Median ms before → after |
|---|---:|---:|---:|---:|
| Performance | 215 → 215 | 1,062,996 → 1,054,176 | 0.8 → 0.7 | 16.7 → 33.2 |
| Balanced | 255 → 255 | 2,002,312 → 1,993,512 | 0.7 → 0.7 | 16.8 → 33.3 |
| Ultra | 262 → 262 | 2,968,589 → 2,959,789 | 0.7 → 0.7 | 33.5 → 66.6 |

All three 1280 × 720 budget runs were slower than the saved baseline. Ultra stayed 38 calls below 300. To check Performance at equal resolution, a second comparison used one Chrome session, the same broadcast camera, fixed scale 0.7 and three consecutive three-second windows per build. The browser loaded the earlier stadium and character material code and five GLBs from `485f0ac`, then the installed `41fc3d2` files. Both versions recorded 16.7 ms in all three windows. Frame counts were 157, 146 and 156 before and 180, 176 and 175 after. This repeat showed no Performance median regression. Timing varied between runs, and the Balanced and Ultra slowdowns remain unconfirmed at sustained load. See [the fixed-scale log](../test-results/hq/pass3/verify/final/compare.log).

### Remaining limitations

The slips still share a body and ready pose. Caps and helmet fittings have hard edges, the glove rolls remain bulky and the cover stance is still wide. The keeper pads can look rigid in a deep crouch. The boot contact is a soft approximation, and the red ball stays bright for visibility. A matched still cannot establish collision-free motion. The browser checks sample specific strokes and use simplified leg volumes and grip points. Human live-camera acceptance remains open.

## Pass 2 archive

The left image in each comparison is the end of pass 1. The right image uses the shipped pass 2 assets and shaders. Cameras match, though the idle rock, sky and exact frame can vary. Studio strips show the separate Colab Cycles masters in rest pose, **before** the eye-shell removal, shirt tuck, keeper correction, compression and game shading. Use the browser images to judge the final look.

![Broadcast comparison](hq/game.jpg)

## 1. Audit and installed budgets

The pass 1 close-ups showed white eyes, speckled brows, high shoulders, overexposed mitts and repeated kits. At broadcast distance the outfield stripes and the pitch transition mattered more than pores or individual stitches. The changes below concentrate on those two distances.

| Installed GLB | Before bytes | Final bytes | Before triangles | Final triangles | Clips |
|---|---:|---:|---:|---:|---:|
| Batter | 4,322,520 | 5,987,472 | 49,652 | 60,140 | 9 |
| Keeper / fielder | 4,555,680 | 5,926,776 | 39,822 | 62,748 | 13 |
| Bowler | 4,275,964 | 5,704,972 | 41,408 | 46,444 | 3 |
| Umpire | 4,429,980 | 5,707,392 | 44,672 | 45,760 | 7 |
| Outfield LOD | 3,628,128 | 3,628,128 | 14,995 | 14,995 | shared |
| Equipment | 313,908 | 912,648 | 8,998 | 17,178 | — |
| Stadium | 18,639,456 | 15,548,132 | 307,443 | 309,059 | — |

Counts sum the unique mesh primitives once per GLB. Instances, shadows and postprocessing change the frame totals. The [packed inventory](hq/inventory.json) includes each image dimension, byte count, mesh, animation, required extension and GLB hash. Run `python tools/hq_audit.py` to check the installed hashes, compression and budgets.

## 2. Equipment

The 5,210-triangle bat replaces the 1,322-triangle model. The section loft keeps the physics pivot, 965 mm length, 108 mm width, 64 mm maximum section and 40 mm edges. A 45-rib grip overlaps the exposed cane. The dark toe uses the rubber material. The rear sticker is unbranded. Willow colour, normal and roughness use 1024² maps with bent grain and knots. Grip relief uses 512² maps.

![Willow and grip comparison](hq/bat.jpg)
![Bat studio views](hq/studio-bat.jpg)

Both balls use one 6,528-triangle mesh, previously 2,236. The 36 mm physics radius remains unchanged. The rolled seam rises 0.32 mm and the six rows of 64 loops reach 0.44 mm above the sphere, giving a maximum envelope of 72.88 mm. Quarter joins, pores and asymmetric wear use 512² maps. The game tints the leather and retains its distance visibility treatment.

![Red ball comparison](hq/ball.jpg)
![Red ball studio views](hq/studio-ball.jpg)
![White ball comparison](hq/white.jpg)
![White ball studio views](hq/studio-white.jpg)

## 3. Batter and keeper

The Colab rebuild retains the joint names and adds skinned protection, insteps, fasteners, cuffs and stem guards. The low stance retains a 39.6 cm foot span. The sampled straight-drive backlift peaks at 0.18 progress. At 0.42, the stride is 108.8 cm across the feet, down from 120.7 cm. The stride still looks long from the side.

![Batter comparison](hq/batter.jpg)
![Batter studio views](hq/studio-batter.jpg)
![Bowler-end stance](hq/stance.jpg)
![Straight drive at contact](hq/drive.jpg)

The keeper has short guards and padded, webbed mitts. The packing step lowers each clavicle by 0.32 radians and counter-rotates the upper arm to retain palm orientation. A smooth release returns to the baked pose through the rise. Over 61 samples per clip, the crouch head joint sits 136–144 mm above the shoulders versus 85–92 mm immediately before correction. Wrist spacing drops from 210–217 mm to 181–189 mm. Both versions finish the rise at 1,020 mm wrist height. [Decoded measurements](hq/keeper.json) come from `node tools/hq_keeper.mjs` with the previous packed keeper as the optional reference.

![Keeper comparison](hq/keeper.jpg)
![Keeper studio views](hq/studio-fielder.jpg)

The gloves use a matte finish, muted cuffs, darker piping and filtered leather grain. The bind-space mask separates the keeper's pads from the gloves even though they share a material. The fingers read more clearly in sunlight. The mitts still have rounded fingertips and the pad tops can look angular when the knees spread.

### Fabric and faces

The 2048² garment normal and cream colour maps carry the main cloth detail. On the full models, bind-space folds at the elbow, armpit, waist and knee modulate colour, roughness and the posed normal. The weave fades with pixel coverage and the gradient is limited at grazing angles. Trousers are slightly darker than shirts. The extra garment treatment is selected at load for Balanced and Ultra, with the batter shirt also detailed on Performance. Outfield LODs retain simpler fabric.

Removing the opaque lens island exposes the textured iris. Glossy eyes, blended brow and lash cards, socket shading, warmer cheeks and fingertips supplement the 2048² skin colour. Stubble density varies by role, from light on the batter to strongest on the bowler. This is a material setting. There is no new customization menu. The shared facial base, hairline aliasing and occasional clothing intersections are still visible close up.

## 4. Bowler and umpire

The bowler uses a leaner, more muscular build, a contrasting wristband, lacing, soles and studs. Run-up, pace and spin clips were rebaked. The umpire uses an older, heavier build, wide brim, shirt pockets, buttons and a counter. The clasped hands largely hide the counter. The seven umpire clips remain in the packed file.

![Bowler comparison](hq/bowler.jpg)
![Bowler studio views](hq/studio-bowler.jpg)
![Bowler release](hq/delivery.jpg)
![Umpire comparison](hq/umpire.jpg)
![Umpire studio views](hq/studio-umpire.jpg)

## 5. Fielders

The earlier fielding change in `2f8f112` remains in place. The simulation separates torso yaw from travel, limits rotation to 540°/s and favours ball bearing during chases. Backpedalling and lateral steps follow distance travelled. Nine outfielders share the lighter mesh and use the full file's clips. The still shows the slip pose. Seeded tests cover chase facing.

![Slip ready pose](hq/slip.jpg)

## 6. Ground

The new 160-segment outfield has a 14 mm rise near the edge. The 2048² mowing atlas widens passes from 2.8 to 4.4 m and fades them into an oval collar. The fine grass scan uses warped coordinates. The baked maps provide the boundary fade and dry cracks, avoiding duplicate shader effects. Warm clay, landing gouges and crease wear affect the 1024 × 2048 pitch maps. The simulation still adds local footmarks. Painted lines remain geometry. The installer replaces the playing surface in the V3 stadium and retains its stands and 4096² lightmap. The shell remains meshopt compressed. Replacement surface primitives use ordinary accessors. The install starts from the V3 file to prevent repeated appends.

![Pitch and boundary detail from the ground pass](hq/ground.jpg)
![Ground studio views](hq/studio-ground.jpg)

## 7. Packing and verification

The Colab CPU job builds PNG-backed Blender masters, bakes the clips and encodes KTX2 textures. The local character pipeline runs `tools/colab/fit_hq.py`, then `node tools/strip_glb.mjs input.glb output.glb` with `--keeper` only for the full fielder, and installs through `tools/colab/install_assets.py`. The strip step removes redundant channels and keys and packs meshopt buffers. The filtered skin roughness mip is 512². Skin normals remain 1024² except on the keeper, where retaining the 512² mip chain saves 737,040 bytes. The LOD is unchanged. Repacking all four full characters and equipment from the saved inputs reproduced all five installed SHA-256 hashes.

### Sources

The [licence record](ASSET_MANIFEST.md) and [machine-readable manifest](../assets/manifest.json) record source links, authors and hashes. MakeHuman Community's CC0 system pack supplies the human assets and Quaternius Universal Base Characters supplies the CC0 rig source. The ground uses ambientCG Grass001 and Ground037 under CC0 1.0. Existing Poly Haven skies are CC0. Equipment, additional geometry, finishes and animation work are original project work. No team branding or player likeness was used.

### Checks on the installed files

TypeScript (`npx tsc --noEmit -p .`), ESLint, `npm run build` and all 11 Python asset tests passed. Vite warned about chunks above 1,000 kB. `npm test -- --maxWorkers=2` ran Vitest with 901 passed and 9 skipped. This includes the bowler elbow and knee checks and grip IK. Playwright ran one spec at a time with one worker. Bat clearance and grip passed, as did all three graphics tiers.

| 1280 × 720 broadcast | Calls before → after | Triangles before → after | Median ms before → after |
|---|---:|---:|---:|
| Performance | 205 → 215 | 997,274 → 1,062,996 | 33.3 → 16.8 |
| Balanced | 243 → 255 | 1,910,860 → 2,002,312 | 50.0 → 33.4 |
| Ultra | 250 → 262 | 2,877,137 → 2,968,589 | 66.7 → 33.5 |

Each sample spans three seconds at render scale 0.7. Performance drew 65,722 more triangles and 10 more calls. Its measured median did not regress in this run. Timing depends on machine load and frame scheduling, so these samples cannot establish a sustained speedup or parity across devices. Ultra has 38 calls of headroom below 300.

The Colab job completed with no failed stages. The CLI confirmed session termination. All 150 indexed PNGs decoded and passed a flat-image check, including the 50 Cycles frames. The [local evidence gallery](../test-results/hq/pass2/index.html) links the full-resolution browser angles, pose pairs, detail crops and studio views. Local logs are in `test-results/hq/pass2/verify`. The comparison sheets, inventory and keeper measurements in this document travel with the branch. No human live-camera acceptance was performed.
