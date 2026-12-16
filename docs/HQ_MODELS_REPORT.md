# HQ cricket models · pass 2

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
