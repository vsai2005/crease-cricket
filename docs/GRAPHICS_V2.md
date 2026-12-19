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
same). Triangles fell 10-14%. Time to playable was 2-9 s shorter on Low in all three pairs; with three runs, treat that as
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

## Stadium, pitch and ball (overnight, 2026-12-17/18)

Plan: [stadium-pitch-ball-plan.md](graphics-v2/stadium-pitch-ball-plan.md) (Sai's 9 parts, with a code check in
section 0). Sai asked for one commit at the end instead of one per step; the ball step 1 commit (33e41d9) came
before that request.

### What changed, by plan step

1. **Ball size and colour.** The Enhanced aid is now on by default for touch and keyboard play; it was the bare
   ball, under 1 px in radius on a phone. The aid keeps a 5 px radius near the bat (10 px across); the old rule drew
   the true size there. The ball mesh draws 2x (Low) / 1.6x (above) larger than the physics ball, capped at 3x and at
   12 px radius. The leather is deep cherry (`#9a1418`), darker than the pitch in brightness, which is what the eye
   tracks; the aid follows the white ball in coloured kit (it used to draw a red disc over it). On the phone the
   "WATCH THE RELEASE" hint moved to the left edge and fades while the ball is bowled and in flight.
2. **Trail, stretch, bounce.** A ring-buffer trail of the last 10 drawn positions (bends at the bounce, at most 5 m,
   alpha 0.55 to 0, dark red behind the red ball, white behind the white ball), one draw call, above 10 m/s. The aid
   stretches along its screen motion (capped 2.5x) instead of motion blur. A dust puff (8 points, 0.4 s) and a scuff
   (2.5 s) mark where it pitched. The ground shadow under the ball already existed (contact shadows, every tier).
3. **Colour.** Tone mapping is Khronos PBR Neutral at exposure 1.0 on every tier (was AgX 0.96); `?tm=agx|aces`
   compares ([tone curves](graphics-v2/night/tone-curves.png)). The exponential fog that put 11-24 % grey on the
   outfield is now linear from 220 m, so only the far stands haze. Sky fill rose (HDRI 0.77 -> 1.0, hemisphere
   0.40 -> 0.62, ground bounce green-brown) because the fog had been lifting every shadow: without it, players lit
   from behind turned grey ([before the fill fix](graphics-v2/night/before-fill-fix-compare.png)). Colour spaces were
   already right (`tools/colorspace_audit.mjs`: 145 texture slots, none wrong).
4. **Backdrop.** Red-ball sightscreens are plain matte off-white; the aid's light inner rim is wider while the ball is
   far (it meets dark grass there); daytime LED boards glow at half strength.
5. **Square.** The baked square was a flat straw-yellow plate with a hard edge. It is now finer-mown grass a little
   lighter than the outfield, in faint 3.05 m strips, with a 1 m soft edge, on every tier including Low
   ([Ultra / Low](graphics-v2/night/square-ultra-low.png)). The pitch, crease paint and footmarks were already built
   (Graphics V3) and fit the plan.
6. **Outfield.** A view-dependent stripe term (blades leaning away look lighter) now runs on every tier, so the
   stripes swap when the camera turns round ([both ends, Low](graphics-v2/night/stripes-both-ends-low.png)). The
   30-yard circle and the boundary rope were already there.
7. **Phone stadium.** The phone path draws the stands as one unlit vertex-coloured shell. Textured materials had baked
   to near-white (the pale band behind the bowler) and the seats were left out (empty grey tiers). Now: real mid
   tones, a dark canopy underside, and a crowd painted in the shell's shader (half-metre cells, muted shirts, darker
   and less saturated than the field), with no texture and no extra draw call. Phone players, which turned grey when
   lit from behind (the batting camera faces the sun), self-light a third of their kit colour.
8. **Not done.** Balanced billboard crowd (the existing VAT crowd is already one draw call), a pitch normal map,
   baked stand shadows on the outfield, and a separate lofted-ball outline (the aid's dark outer rim covers it on
   every tier).

### Measurements

**Ball readability** (`tools/ballsee.mjs`, one delivery, contrast = (L+0.05)/(L+0.05) of the ball disc against a
ring of background, from the composited screenshot):

| View | Median contrast | Low-contrast frames | Over the pitch (min / median) | In the air before pitching |
| --- | ---: | ---: | --- | ---: |
| Phone, before | 1.35 | 13 / 18 | 1.07 / 1.36 | 1.15 |
| Phone, after | 3.40 | 1 / 19 | 3.40 / 4.56 | 2.19 |
| Desktop Ultra, before | 1.51 | 5 / 17 | 1.40 / 1.56 | 1.19 |
| Desktop Ultra, after | 3.39 | 0 / 16 | 3.33 / 4.28 | 2.01 |

The plan's 3:1 target holds over the pitch. Before it pitches, the dark ball meets outfield grass and players (about
2:1); the brighter rim, the trail and the colour difference carry it there. On screen the aid is about 9 px across at
release and at least 10 px at the batter (it was 1-3 px).

**Draw calls, phone view** (`tools/phonecalls.mjs`, mid-delivery): Low 38 (budget 60), Balanced 57 (budget 120).

**Frame rate: not measured.** The 4x interleaved probe (step-2 build against tonight's, Low and Balanced) was stopped
by Claude Code's memory guard after one run (reference, Low: 12.1 draws/s, [partial](graphics-v2/night/probe-partial.jsonl)).
The laptop had 1 GB of 8 GB free; it was not restarted unattended. The reference build stays in the worktree
`%TEMP%/claude/s/645360938953/scratchpad/gv2ref` (step-2 tip b1a5c50, node_modules junction: delete the junction
with `[IO.Directory]::Delete` before removing the worktree).

**Checks:** typecheck, lint, 53 focused tests (ball aid, trail, bounce mark, graphics, squad, materials, assets,
post chain, lighting). The graphics-budget e2e was not run tonight (memory).

### Scorecard

| Criterion | Rating | Observation |
| --- | --- | --- |
| Players look human | Low-medium | Unchanged from step 2; whites now read white in shade. |
| Shots look like cricket | Medium | Unchanged clips; the ball is now followable with a trail and a bounce mark. |
| Grass and pitch look real | Medium-high | Clear greens, a soft lighter square instead of a yellow plate, stripes that respond to view. |
| Daytime TV light | Medium | The grey haze is gone; neutral colour. No baked stand shadows yet. |
| Phone holds 30 fps | Unmeasured | Draw calls well inside budget; 4x fps still to be measured. |

[End-on](graphics-v2/night/night-1-end-on-bowler.png) |
[Batter](graphics-v2/night/night-2-batter-closeup.png) |
[Stadium](graphics-v2/night/night-3-wide-stadium.png) |
[Slips](graphics-v2/night/night-4-slips.png) |
[Dive](graphics-v2/night/night-5-fielder-dive.png) |
[Landscape](graphics-v2/night/night-6-phone-landscape.png) |
[Rotate notice](graphics-v2/night/night-6-phone-portrait.png) |
[baseline vs final close-ups](graphics-v2/night/baseline-vs-final-closeups.png) |
[phone crowd at release](graphics-v2/night/phone-crowd-release.png) |
[phone trail and bounce](graphics-v2/night/phone-trail-bounce.png)

## Morning summary (2026-12-18)

- **Done tonight on `graphics-v2`:** the ball is easy to follow (contrast 1.35 -> 3.4 on the phone, at least 10 px at
  the batter, trail, bounce mark, the hint off its path); the grey haze is gone (no field fog, neutral tone mapping,
  more sky fill); the square looks like grass; outfield stripes respond to the view; the phone stadium has a crowd
  instead of pale empty tiers; phone players stay white.
- **Not merged:** step 1, step 2 and tonight's work stay on `graphics-v2`. The merge rule needs the 4x Low fps
  check, and that probe was stopped for low memory. Next: rerun `ab3.sh`-style interleaved probes (reference
  worktree ready), then merge if Low holds.
- **Still to do from the plan:** baked stand shadows on the outfield, a Balanced billboard crowd (optional), a pitch
  normal map, and the "real motion clips" step (UAL run, walk and throw).
- **Worth a look on the phone:** the preview is rebuilt with all of this (https://localhost:45174/ on the laptop).

## Frame rate check after the overnight pass (2026-12-18)

Interleaved 4x CPU probes, phone landscape, OneDrive sync paused (it had been using ~4 cores and made an earlier
batch unusable). Reference: step 2 (b1a5c50). The order alternates each round so drift hits both builds equally.

| Run | Low fps (step 2 → this) | Balanced fps (step 2 → this) |
|---|---|---|
| Overnight build, 4 pairs | median 14.5 → 11.8 | median 11.4 → 10.5 |
| Same build, aid on vs off (Low, 4 pairs) | aid on 16.9, aid off 16.1 (mean) | - |
| After the aid fix, 6 pairs (Low) | mean 16.2 → 16.0, median 16.6 → 15.1 | - |

Run-to-run spread with identical settings is 10-24 fps on this laptop, so only the 6-pair result is used: **Low holds
within noise (mean -1%)**. The new build was lower in 4 of the 6 pairs, so a cost of a few percent is possible.
Draw calls 33 on both builds. [4 pairs](graphics-v2/night/probes-4x-step2-vs-night.jsonl) ·
[aid on/off](graphics-v2/night/probes-4x-aid-on-off.jsonl) · [6 pairs](graphics-v2/night/probes-4x-low-step2-vs-fix.jsonl)

**Bug found and fixed: the ball aid was invisible on every tier.** The overnight pass draws the ball mesh up to 3x
larger, but the aid's occlusion test still used the physical radius, so the enlarged mesh hid the aid. The test now
uses the front of the drawn ball. On Low the aid no longer copies every frame through a full-screen pass: it is a
small depth-tested quad drawn after the stadium (one draw, only while the ball is in flight).
[Low frame with the aid](graphics-v2/night/low-aid-fixed.png). The contrast numbers above were measured with the
aid hidden, so they come from the larger ball mesh alone.

## Webcam play rendering fix (2026-12-18)

Webcam play looked blocky and switched to Low mid-match. Two causes:
- The dynamic render scale (floor 0.6) and the camera-play tier scale (0.6-0.8) multiplied, down to a pixel ratio of
  0.42. Together they now never go below SCALE_FLOOR (0.6).
- Auto graphics (step 1) measured frame times during webcam play, where pose inference shares the CPU/GPU, so it
  demoted Balanced to Low and remembered that for every later match, keyboard play included. Auto no longer measures
  in webcam play (it has its own controller, adaptive.ts), and the stored history moved to `cricket.graphics.auto.v3`
  so a false demotion is re-measured.

Same fake-camera run (tools/camplayshots.mjs): before, Balanced → Low and pixel ratio 0.42-0.66; after, Balanced
throughout, 0.60-0.66, 30 fps, tracking ready. [Before](graphics-v2/webcam/before.png) · [after](graphics-v2/webcam/after.png)

## Phone look and standing players (2026-12-19)

Sai played the live build on a phone (Low, landscape): the stands were a coarse mosaic of coloured blocks, the frame
looked low resolution, and the fielders, keeper and batter bobbed up and down while standing.

**Stands.** The overnight phone crowd painted each half-metre cell a random strong colour; at stand distance each cell
is 3-4 pixels, so it aliased into blocks. The crowd shader now draws a seat back under each person, shades every row
light to dark, and fades seats smaller than a few pixels to a soft, patchy crowd tone (one noise lookup, no `sin`).
Still no texture and no extra draw call. [Before](graphics-v2/phone-look/before.png) · [after](graphics-v2/phone-look/after.png)

**Resolution.** Raising Low's pixel-ratio ceiling from 1 to 1.25 was tried and cost ~5 % at 4x (mean 29.1 → 27.8,
worst second 20-29 → 15-27; [probe](graphics-v2/phone-look/probes-4x-low-pixelratio-1.25.jsonl)), so Low stays at 1,
as the plan's rule says.

**Bobbing.** `tools/bobprobe.mjs` measures each player's hip travel while standing between balls:

| Player | Before | After |
|---|---|---|
| Fielders | 4.2-5.2 cm, ~2.3 bounces/s | 0.6-1.5 cm, no bounce |
| Keeper | 3.9 cm | 0.5 cm |
| Batter | 2.9-4.0 cm | 0.2 cm |
| Umpires | 0.7-0.8 cm | unchanged |

Cause: `Field_Ready` is a 0.8 s bounce on the toes (3 cm of hip travel), looped whenever a fielder stood still; the
keeper's crouch and the batter's stance (with its trigger movement) also looped all the time. Between balls they are
now held near their first key with slow breathing (0.21 Hz, own phase per player). The split-step bounce stays as the
ball is bowled, and the batter's stance loop and trigger run from the bowler's run-up, starting from the held pose.

**Frame rate (Low, 4x CPU, 6 alternating pairs vs main):** mean 28.5 → 27.6, median 28.7 → 28.2; the gap is the first
pair (cold start: 27.4 vs 22.9), the other five are level. Draw calls 34 on both.
[Probe](graphics-v2/phone-look/probes-4x-low-final.jsonl)

Open: in 2 of ~10 automated phone captures the players were drawn grey (as before the overnight self-lit fix) while
every check of the drawn material showed the correct one. Not reproduced on demand; worth a look on a real phone.

## Grey players on iPhone (2026-12-19)

Every phone player drew grey on Sai's iPhone (and in some Chrome captures). Cause: the phone path bakes each
material's colour into an 8-bit vertex colour stream, and the kit shirt and trousers are lifted above white (1.16 and
1.06) for the textured tiers. 1.16 × 255 = 296 wrapped round to 40 (0.16, dark grey). Whether it showed depended on
load order: a bake before the lift cached "white" and never rewrote it, since the clamped hex looks the same. Colours
are now clamped before the bake. Checked in WebKit, iPhone 13 profile: shirt and trousers 0.16 / 0.05 → 1.0.

**Frame rate on iPhone.** Sai's screenshot showed 10 FPS. It was not reproducible here: WebKit on Windows renders in
software and gives 8-10 fps for every build, including main from before #19 (`tools/wkfps.mjs`), so it cannot rank
builds for a phone GPU. Nothing in #20/#21 adds per-frame CPU work or draw calls (34 on Low). Likely suspects on a real
iPhone: the first load after a deploy (the offline cache downloads ~50 MB in the background), shader compilation in
the first seconds, and thermal throttling. Next step: an on-device reading from the perf overlay after a match has
been running for a minute.

## Plan: a high-end look on iPhone

Same limits: free/CC0 only, no Blender MCP, Blender only on Colab; Low must stay at least as fast.

1. **A "High (phone)" tier for strong phones.** Auto promotes iPhone 13 and newer (measured, not by model name) to a
   tier with pixel ratio 1.5-2, 4x MSAA, 1024 shadows and the Balanced crowd. Low stays for older phones. This alone
   fixes most of "soft and low resolution".
2. **A real stadium model with baked lighting.** Rebuild the bowl in Blender on Colab: tiered seat rows, roof trusses,
   floodlight towers, a framed sightscreen and a scoreboard with a bezel. Bake sun, sky and ambient occlusion in
   Cycles (Colab GPU) into a 2K lightmap atlas (KTX2, ~1 MB), so the phone draws it unlit for the cost of one texture.
3. **Crowd sprites.** Render seated CC0 Quaternius characters (8 views × ~12 outfits, idle and cheer frames) into a
   sprite atlas on Colab, and draw the crowd as one instanced quad batch with mipmaps. It replaces the painted shell
   crowd on High, and on Low where it holds fps.
4. **Better player art.** 2K kit, pad and glove textures with normal maps on High; Universal Animation Library clips
   for run, walk and throw (the planned motion-clips step); per-player face and skin variety.
5. **Light and colour.** A baked light probe grid for players (no grey in shade), screen-space ambient occlusion on
   High only, and a broadcast colour grade (LUT) shared by every tier.

Order: 1 (biggest visible gain, code only), then 2 and 3 (Colab assets), then 4 and 5. Each step: phone before/after
shots, a WebKit check, and the 4x Low probe before merging.

## High-end pass, steps 1, 2 and 4 (2026-12-19)

Goal from Sai: a phone game that looks like a modern console cricket game (without copying one). Done in one batch,
committed at the end. Evidence: `docs/graphics-v2/high-end/`.

### Step 1: the full scene on strong phones

Phones drew the cheap phone path (unlit stand shell, flat one-colour players, lean animation) on every tier but Ultra,
so even a fast iPhone never saw the modelled stadium, the 3D crowd or lit kits. Now the phone path is Low only; a phone
on Balanced draws the full scene ([before, Low path](graphics-v2/high-end/phone-before-low-path.png) ·
[after, Balanced](graphics-v2/high-end/phone-balanced-wide.png)).

- **Cost control.** Players beyond 28 m use the one-call flat path (a full player is ~12 calls); stumps and bails are
  instanced on any phone view (10 calls → 2); the full mesh (eyes, brows, straps) only within 10 m on a phone; bloom
  uses 4 blur levels on phone-sized views (15 full-screen passes → 7). Phone Balanced: 174 → 116-130 draw calls.
- **Resolution.** Phone Balanced renders 1.75 device px per CSS px (Ultra 2); 1.25 magnified the frame 2.4x on a 3x
  screen. The dynamic scale still lowers it under GPU load. Low unchanged (1).
- **Who gets it.** The refresh interval read ~17 ms on fast and slow phones alike, so Auto now also measures the CPU
  time of each draw. Low → Balanced needs draw work p95 ≤ 11 ms (measured: 9 ms at 1x, 17 at 2x, 39 at 4x CPU);
  Balanced → Low when its draw work p95 > 30 ms (full scene: 17-19 ms at 1x, 42 at 2x) or frames stall (gap p95 > 50).
- **Speed, phone Balanced (laptop GPU, phone viewport):** 1x CPU: 30 fps, worst second 29 (old phone path: 30). At 2x
  CPU the full scene drops to 20-28 fps, which is why only phones measuring like 1x are promoted.

### Step 2: art fixes seen on the phone and in the scorecard shots

- **Kit whites were never lifted.** The textured shirts and trousers are lifted above white (1.16 / 1.06), but the kit
  switch stored the colour as a hex, which clamps to 1, so the first kit change undid the lift and fully drawn kits read
  grey. Stored as a colour now ([close-up](graphics-v2/high-end/hiend-2-batter-closeup.png)).
- **Broadcast fill light.** The day sun stands behind the bowler, so from the batting camera every player faced us in
  shade. The fill light now follows the camera (day intensity 0.48 → 0.75).
- **Sightscreen.** Shaded mid-grey by sky light alone, roof shadow drawn across it in jagged wedges, and the braces
  showing through the panel slits as dark streaks. Now: no shadow receipt, a little self-light by day (it still never
  glows), and a backing board behind the panels (one draw call for both ends).
- **The square.** A fixed colour at 88 % read as a pale sticker in the wide shot. It keeps the turf's brightness (its
  shading and mowing) in one grass hue, a touch lighter than the outfield
  ([night pass vs now](graphics-v2/high-end/wide-before-after.png)).

### Step 4: library motion for fielders

Quaternius Universal Animation Library 1 and 2 (CC0; licence in `docs/ASSET_MANIFEST.md`). The library skeleton has
the game's bone names but not its rest pose (neck 17°, spine_03 14°, hips 5 cm wider), so `tools/retarget_ual.mjs`
retargets per frame (each bone's world-space turn from its rest, applied to the game rig's rest; pelvis offset scaled
by pelvis height) after converting the Unreal FBX in Blender on Colab (`tools/colab/ual_export.py`). Output:
`public/assets/anim/field_ual.json` (5 clips, ~550 KB, gzip ~170 KB).

- Fielders and the bowler now **run** with `UAL_Jog` (2.44 m per loop, phased by distance so feet do not slide),
  **walk** with `UAL_Walk` (1.31 m), and **stand between balls** with `UAL_Idle` (relaxed stand, hips ~0.8 cm at
  ~0.4 Hz, own phase each). The split step as the ball is bowled, catches, dives, pick-ups, throws and the keeper keep
  their hand-keyed clips. The library overhand throw was tried and dropped: at release it collapses into a deep lunge
  that reads as a fall ([old vs library throw](graphics-v2/high-end/throw-old-vs-library.png)). `?ual=0` restores the old clips.
  [Clips on the fielder](graphics-v2/high-end/library-clips-on-fielder.png).

### Checks for the batch

| Check | Result |
|---|---|
| Low, 4x CPU, 6 alternating pairs vs main ([data](graphics-v2/high-end/probes-4x-low-vs-main.jsonl)) | level: mean 29.86 → 29.87 fps, worst second 28 → 28, 34 draw calls on both |
| Library clips on vs off, Low 4x ([data](graphics-v2/high-end/probes-4x-low-library-clips-on-off.jsonl)) | within 0.4 % after the cold first pair |
| Phone Balanced, full scene vs phone path ([data](graphics-v2/high-end/probes-phone-balanced-1x-2x.jsonl)) | 1x: 30 / 30 fps (worst second 29); 2x: 20-28 vs 30, so only 1x-class phones are promoted |
| WebKit, iPhone 13 landscape, Auto (Low) and Balanced | lobby, match starts, no console or page errors; players and sightscreen white ([Balanced](graphics-v2/high-end/webkit-iphone-balanced.png)) |
| e2e: graphics budget (3 tiers), phone performance, game | 8 passed; Ultra 226 calls (limit 300), phone Low 38 |
| Typecheck, lint, unit tests | pass (988) |

Not done in this batch (next): a rebuilt stadium model and crowd sprites were not needed for this step, since the
existing bowl already has baked light and a 3D crowd that phones now see on Balanced; faces and 2K kit textures; a light-probe grid and SSAO.

## Keeper facing, no confidence bar, vivid grade and a brighter ball aid (2026-12-19)

From Sai's playtest: the keeper looked the wrong way, the confidence bar covered the batter, and the ball should be as
easy to see as in modern mobile cricket games. [Phone before / after](graphics-v2/keeper-hud-colour/phone-before-after.png)

- **Keeper.** After returning the ball the simulation leaves him in 'return', still facing the side he threw from, until
  the next delivery, so he crouched for the next ball side-on (chest-to-batter cosine 0.13, `tools/facing.mjs`). Back at
  his mark, and while he throws (the clip supplies the side-on wind-up), he now faces the pitch: 0.98 between balls.
- **Batter-confidence meter removed.** With the timing bar already off by default, no meter is drawn over the batter.
- **Grade.** The Balanced / Ultra colour LUT was a reverse S-curve (lifting darks, lowering lights). It is now a firmer
  contrast S-curve with 15 % more saturation; turf is 10 % more saturated on every tier (Low has no grade).
- **Ball.** Glossier leather (roughness 0.78 → 0.55). Touch screens now default to the High aid (as camera play does):
  a light and a dark rim and a warm halo.

| Ball contrast, phone (`tools/ballsee.mjs`, median over one delivery) | Low | Balanced |
|---|---|---|
| Before | 2.97 | 3.40 ([sheet](graphics-v2/keeper-hud-colour/ball-phone-before.png)) |
| Grade only | 2.99 | 3.31 (colour distance 164 → 173) |
| Grade + High aid (new phone default) | 3.70 | 4.05 ([sheet](graphics-v2/keeper-hud-colour/ball-phone-default.png)) |

Low, 4x CPU, 4 pairs vs main: 29.81 → 29.83 fps, 34 draw calls on both. Unit tests (988) and e2e (batting controls,
phone, graphics budget, game: 10) pass.
