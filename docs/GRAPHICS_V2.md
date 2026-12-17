# Graphics V2 (overnight run, 2026-12-16/17)

Sai's scorecard for every step: players look human, shots move like cricket, grass and pitch look real, light feels
like daytime TV, phone holds 30 fps. Each step: six fixed frames from `node tools/scorecard_shots.mjs <tag> ultra`
(dev server) plus phone fps from `PROBE_THROTTLE=<1|4> node tools/phone_probe.mjs "http://127.0.0.1:4173/?probe=1" 15`
on the production build (`npm run build` + `vite preview`). Phones are landscape-only, so shot 6 is phone landscape
plus the portrait rotate notice.

Rules: graphics only (no gameplay, physics or scoring changes); original or CC0 / royalty-free assets only; no paid
tools; Blender only on Colab (`tools/colab/gfx.sh`), VM stopped after every job.

## Baseline (main a0d37d1)

Images: `docs/graphics-v2/baseline/`. Phone 844x390, DPR 3, production, real GPU: 30 fps (cap) at normal CPU;
22.1 and 29.8 fps (worst second 15 and 28) at 4x CPU throttle; 33-34 draw calls; ~128k triangles.

Score: players look human: low (plastic faces, one flat white suit). Shots like cricket: medium. Grass and pitch:
medium (good stripes, the square reads as a flat block). Daytime TV light: low (hazy, grey-washed). Phone 30 fps:
only without CPU throttle.

## Step 1: phone speed

Auto starts touch devices on Performance (Low) and desktops on Balanced. On the first Auto match, and on
every fifth after it, Auto ignores the first second of play and measures through the three-second mark:

- On Balanced, a draw-interval p95 above 40 ms moves to Low. The change applies at the next `ready`.
- On Low, an animation-callback p95 of 20 ms or less moves to Balanced: drawn frames then fit one 60 Hz
  refresh, which the 30 fps phone cap would otherwise hide. The upgrade is stored and applied at the next
  page load, because switching up mid-session compiled the Balanced shaders and froze play for 4-7 s on
  D3D (measured below).

The result is stored locally (`cricket.graphics.auto.v2`). Once Balanced has been measured too slow on a
device, Auto never promotes that device again (`demoted`), so a borderline device cannot cycle Low ->
Balanced -> Low with a shader stall each time. Settings can still choose Balanced. Settings take precedence over Auto, `?gfx=`
over Settings, and Ultra needs an explicit choice. The camera renderer's adaptive tier also changes only
in `ready`.

The scene and ball display pass share `min(devicePixelRatio, 2) * scale`, where scale includes the tier's
resolution budget, camera budget and dynamic scaling. Balanced keeps the phone's actor culling and CSS-pixel
resolution limit. The 30 fps phone cap counts display refreshes (two per draw at 60 Hz); input and
simulation still run on every callback. Low uses the direct path with no composer, bloom, AO, SMAA or sun
shadow map. Ground contact shading remains.

### Production measurements

Chrome emulating an 844 x 390 phone at DPR 3 on Intel UHD graphics (D3D11), production build, fresh
profile per run, 1.5 s settle, then 15 s of play at `/?probe=1` (`tools/phone_probe.mjs`). Draws/s is
completed draws over the window; "worst second" is the fewest draws in any one second. These are laptop
measurements, not a physical phone or a live camera.

**Is Low itself slower than baseline? No.** Interleaved at 4x CPU, three runs each (same probe, same hour):

| Build | Runs (draws/s) | Mean | Worst seconds |
| --- | --- | ---: | --- |
| A: baseline a0d37d1 (touch = Low) | 17.6, 11.4, 10.5 | 13.2 | 13, 7, 6 |
| B: step 1, `?gfx=performance` | 11.2, 10.9, 13.7 | 11.9 | 7, 6, 8 |
| C: step 1, Low remembered | 10.4, 12.6, 13.8 | 12.3 | 6, 7, 9 |

Run-to-run spread (10.5-17.6 on the same build) is larger than the gap between builds. The baseline's
earlier 22.1 / 29.8 came from an earlier session and cannot be compared with today's runs. The earlier step-1
runs with 0-draw seconds started fresh profiles on Balanced and switched to Low mid-match; that path is gone.

**Final Auto flow** (fresh profile unless noted):

| CPU | Profile | Draws/s | Worst second | Draw p95 ms | Tier | Calls / triangles |
| --- | --- | ---: | ---: | ---: | --- | ---: |
| 1x | fresh | 29.98 | 29 | 36.4 | Low | 34 / 128,569 |
| 1x | Balanced remembered | 29.45 | 26 | 39.7 | Balanced | 54 / 130,500 |
| 1x | Balanced, fifth-match re-measure | 29.59, 28.05 | 27, 25 | 39.5, 48.5 | Balanced | 54 / 130,500 |
| 4x | fresh | 15.91 | 9 | 113.9 | Low | 33 / 126,462 |
| 4x | fresh | 11.61 | 7 | 158.2 | Low | 33 / 126,462 |

A fresh 1x run stored `{"matches":1,"tier":"balanced"}`, so the promotion is saved by the production build.
Balanced on this laptop is borderline (full-window draw p95 39.5-48.5 ms; the decision window is seconds
1-3), which is why the demotion is made final.

Rejected variant: applying the Low-to-Balanced upgrade mid-session gave 0 draws for 4-7 s at 1x
(windows `[22,0,0,0,0,0,0,0,21,30,...]`) before settling at 30 on Balanced.

**What limits 4x.** A CPU profile of Low at 4x (`tools/cpu_profile.mjs`) shows the main thread saturated
(67 ms idle in 8 s): about 46% native GL/driver work, and most of the JavaScript in scene-graph matrix
updates for 24 skinned players (841 bones, `tools/scene_census.mjs`). The phone path already culls
off-screen fielders and animates distant ones at half rate. Getting closer to 30 at 4x means cheaper
characters, which is step 2's work. **The 4x target (steady 30) is not met, by baseline or by step 1.**

### Scorecard

| Criterion | Rating | Observation |
| --- | --- | --- |
| Players look human | Low | Faces and white kits still look uniform up close. |
| Shots look like cricket | Medium | The guard and bat positions read clearly. Motion was unchanged. |
| Grass and pitch look real | Medium | Mowing stripes and worn patches are visible. The square still looks flat. |
| Daytime TV light | Low | Haze and muted contrast persist in the wide view. |
| Phone holds 30 fps | Low | Unchanged from baseline: steady 30 at 1x (worst second 29), 12-16 at 4x with no zero-draw seconds. Fast phones now move to Balanced, which holds 28-30 here (worst second 25-27). |

The fixed desktop views use Ultra and match baseline (this step changes speed, not looks). The phone views
use Auto on a fresh profile, which is Low as in baseline, and match it too.

[End-on](graphics-v2/step1/step1-1-end-on-bowler.png) |
[Batter](graphics-v2/step1/step1-2-batter-closeup.png) |
[Stadium](graphics-v2/step1/step1-3-wide-stadium.png) |
[Slips](graphics-v2/step1/step1-4-slips.png) |
[Dive](graphics-v2/step1/step1-5-fielder-dive.png) |
[Landscape](graphics-v2/step1/step1-6-phone-landscape.png) |
[Rotate notice](graphics-v2/step1/step1-6-phone-portrait.png)

## Step 2: Quaternius players on one skeleton

**What was there.** The players were not code-built. Since the HQ-models passes they were MakeHuman CC0 bodies in
tailored cricket kit on a rig whose 65 joints match the Quaternius Universal Base Characters (UBC) skeleton in name
and rest pose (0 of 65 joints differ by more than 5 degrees), plus `Root_Motion` and four sockets. Every player shared
one MakeHuman face and head.

**What changed.** `tools/colab/ubc_players.mjs` (Node and gltf-transform on a Colab CPU VM, no Blender) rebuilds all
five player GLBs:

- The MakeHuman body, eyes, brows, lashes and hair are removed.
- The UBC Standard (free, CC0) male head, neck, eyes, brows and hands are merged in. Joints are remapped by name onto
  each role's skin, and every vertex is re-expressed through `inverse(roleIBM) * ubcIBM` (a 1.7-1.9 cm root offset).
- The UBC torso and arms are dropped. The superhero build poked through the kit, and `squad.ts` already paints the
  bare forearm of short sleeves on the sleeve itself.
- The UBC head sat 6 cm higher than the head the helmet, caps and hat were fitted to. It is scaled uniformly
  (0.99-1.05) and moved onto the old head's bounds, weighted by each vertex's Head weight. A per-axis fit made faces
  long and narrow in game, so the scale is one number.
- The neck is cut 1 cm above its joint and narrowed horizontally to the old neck (0.75-0.80, 20% more at the cut)
  so it tucks into the collar. The keeper (`fielder.glb`, keeper only) has no UBC hands, because the gloves never come off.
- Hair from the pack: parted for the bowler, buzzed for capped and hatted players, a beard on every third outfielder
  and on the keeper. The greyscale hair maps get a dark-brown factor, and `squad.ts` varies the shade per player.
  UBC hair is a solid mesh, tagged `extras.crease = 'solid-hair'`, and drawn opaque.
- Kit, sockets, the 29 hand-keyed cricket clips and all bone-name code are unchanged.

Sources: UBC Standard from quaternius.itch.io (zip SHA-256 `fdbf1804...455f40`), Universal Animation Library 1 and 2
Standard from OpenGameArt (`18ff1a72...3ac2`, `ec0e40d6...9217`), all CC0. UAL2's GLB and UAL1's Unreal FBX use the
same joint names. UAL2 `OverhandThrow` played correctly on the raw UBC model and on the old `fielder.glb`, so it will
play on this skeleton. **UAL is downloaded and verified but not shipped yet.** Swapping the hand-keyed run, walk and
throw for UAL clips changes foot-lock stride constants and release timing, so it is the next step (real motion clips).

| GLB | Triangles before | After | Bytes before | After |
| --- | ---: | ---: | ---: | ---: |
| Batter | 60,140 | 47,456 | 5,998,772 | 5,275,320 |
| Bowler | 46,444 | 35,101 | 5,705,096 | 4,599,944 |
| Keeper (`fielder.glb`) | 62,748 | 50,440 | 5,945,784 | 5,565,244 |
| Outfield LOD | 14,015 | 11,704 | 3,628,176 | 3,852,132 |
| Umpire | 45,760 | 33,946 | 5,707,464 | 4,605,120 |
| **Total** | | | **27.0 MB** | **23.9 MB** |

To save download, the UBC skin keeps its normal map but not its roughness map. Hair, brows and eyes have no normal
maps. Meshopt is lossless here, because quantizing positions breaks skinned meshes. The outfield LOD grew 6% (UBC face
textures); every other file shrank.

### Production measurements (4x CPU)

Same probe as step 1. Step 1 (`1117980`) and step 2 were built side by side and run in turn, three runs per tier.
This session's laptop is slower than step 1's: compare only within the table. The A/B ran on the first step-2 build;
the final neck and keeper-glove fit changed only the keeper and the neck edge (-3.4k keeper triangles, about 10 per
other player).

| Tier | Build | Draws/s | Mean | Worst seconds | Triangles | Time to playable |
| --- | --- | --- | ---: | --- | ---: | --- |
| Low | step 1 | 13.0, 10.4, 10.7 | 11.4 | 9, 6, 5 | 118-126k | 35.6-40.1 s |
| Low | step 2 | 11.3, 11.2, 10.5 | 11.0 | 7, 7, 6 | 108-114k | 31.5-33.7 s |
| Balanced | step 1 | 7.3, 7.2, 8.5 | 7.7 | 4, 4, 5 | 197-214k | 40.7-44.5 s |
| Balanced | step 2 | 7.6, 8.5, 8.1 | 8.0 | 5, 5, 4 | 170-177k | 39.7-41.0 s |

Frame rate is unchanged within run-to-run noise on both tiers (the bone count, the 4x limit found in step 1, is the
same). Triangles fell 10-14%. Time to playable was 2-8 s shorter on Low in all three pairs; with three runs, treat that as
tentative. The graphics budget spec passes
(Ultra 225 calls, limit 300). [Probe output](graphics-v2/step2/probes-4x-step1-vs-step2.jsonl) ·
[assembly report](graphics-v2/step2/ubc_report.json) · [heads in kit](graphics-v2/step2/heads-in-kit.png)

### Scorecard

| Criterion | Rating | Observation |
| --- | --- | --- |
| Players look human | Low-medium | Close views (keeper, slips, dive) show distinct faces with brows, beards, hair and skin tones. The batter is barely visible behind the grille, and at broadcast distance the players still look the same. |
| Shots look like cricket | Medium | Unchanged: same clips. |
| Grass and pitch look real | Medium | Unchanged. |
| Daytime TV light | Low | Unchanged. |
| Phone holds 30 fps | Low | Unchanged: 11 Low / 8 Balanced at 4x on this laptop. |

[End-on](graphics-v2/step2/step2-1-end-on-bowler.png) |
[Batter](graphics-v2/step2/step2-2-batter-closeup.png) |
[Stadium](graphics-v2/step2/step2-3-wide-stadium.png) |
[Slips](graphics-v2/step2/step2-4-slips.png) |
[Dive](graphics-v2/step2/step2-5-fielder-dive.png) |
[Landscape](graphics-v2/step2/step2-6-phone-landscape.png) |
[Rotate notice](graphics-v2/step2/step2-6-phone-portrait.png)

**Still off.** Every face is the same UBC male face (the free pack has one male head), varied only by hair, beard
and tone. Small skin slivers show at the collar in close views. The superhero hands are broad. Kit silhouettes are
unchanged (one cut of shirt and trousers), and all motion is still hand-keyed. At about 1 m the bowler's and umpires'
collars still show small skin slivers at the neck cut. The neck fit reduced them but did not remove them.

In-game close-ups through the game's own materials (`node tools/playerlook.mjs <tag> <gfx> <dir>`): Balanced
[keeper](graphics-v2/step2/players-balanced-keeper.png) · [beard](graphics-v2/step2/players-balanced-beard.png) ·
[plain](graphics-v2/step2/players-balanced-plain.png) · [sun hat](graphics-v2/step2/players-balanced-hat.png) ·
[bowler](graphics-v2/step2/players-balanced-bowler.png) · [umpire](graphics-v2/step2/players-balanced-umpire.png);
Low [beard](graphics-v2/step2/players-low-beard.png) · [bowler](graphics-v2/step2/players-low-bowler.png).

**Not merged.** The faces are clearly better up close, but shots 1, 3 and 6 look like the baseline, the batter is
behind his grille, and fps is flat, so step 2 is not yet "clearly better" overall. It stays on `graphics-v2` with step 1.

Checks: vitest for the asset, squad, material, bowler and delivery-pose tests (45 passed), the Python asset tests (11),
lint, and the graphics budget e2e (4 passed).
