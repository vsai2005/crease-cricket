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

## Premium graphics · Phase 0 · 2026-12-19

Baseline on commit `094bcbc` with macOS 12.7.6, Intel HD 6000 and Chrome 150. No game code or runtime assets changed.
Lint and the production build passed. With Node 20.20.2 and two workers Vitest reported twelve failures
(assets 1, cricket 5, phone link 2, relay 4), then the reporter failed on `Map.groupBy`. Node 20 also
lacked global WebSocket. With Node 24.16.0 and one worker the same suite passed 988 tests and skipped 9.
The four graphics budget tests passed. Desktop Performance, Balanced and Ultra used 177, 218 and 225 draws.

The browser tools request Metal on macOS and D3D11 on Windows. On this Mac, Chrome fell back to SwiftShader
when asked for Metal. With software fallback disabled, Metal gave no WebGL2 context. The tools retry with
OpenGL on Mac and reject software renderers. WebGL2 reported Intel HD Graphics 6000, OpenGL 4.1.
The phone profile emulates touch at 844 × 390, DPR 3. This is a laptop measurement.

[Baseline evidence](graphics-v2/premium/before/) includes the Ultra scorecard, Balanced player close-ups and
fixed Ultra batter poses. The crease view shows a wide collar gap, angular shoulders, square pad ribs and
blunt glove fingers. The unhelmeted face has a faceted scalp and oversized dark brows. The pavilion windows
and crowd remain flat. Capture with the dev server on port 45173 and run the speed probe on Vite preview.

```sh
node tools/scorecard_shots.mjs before ultra
node tools/playerlook.mjs before balanced docs/graphics-v2/premium/before
node tools/premium_batter.mjs docs/graphics-v2/premium/before
PROBE_THROTTLE=4 node tools/phone_probe.mjs 'http://127.0.0.1:4173/?probe=1&gfx=performance' 15
```

All ten files in the Quaternius source record matched the pinned mirror by size and SHA-256.
The original glTF passed the structural check with 65 joints and 14,318 triangles. The full manifest check
stops at missing `assets/originals/athlete.blend`. The Innerscene GLB and seven UBC Standard records are
also absent. On this Mac use `TMPDIR=/private/tmp` for Python tests so temporary paths resolve consistently.
Ten Python tests passed and the full manifest test failed on that missing original.

The [4× Low production baseline](graphics-v2/premium/before/low.json) ran for 15 seconds at 25.2 draws/s,
worst second 12, with 34 draw calls and 116,102 triangles at the final sample. One run cannot establish a speed difference.

### Blender round trip

The original 36 MiB bundle timed out three times during upload. The launcher now splits large uploads into
4 MiB parts. Run `GFX_BATTER_ONLY=1 tools/colab/run_job.sh tools/colab/job_smoke.py test-results/smoke`
for the small CPU check. Blender 5.3.0 built a 224-triangle sphere and returned the [matching source hash](graphics-v2/premium/colab/smoke.json).
Both sessions terminated. Colab reported 388.02 units before and after, with zero assignments after shutdown.
Windows paths use cygpath in Git Bash. Only macOS was exercised live.

## Premium graphics · Phase 1 · Shared player maps

Five GLBs and their seven unique KTX2 images now total 9,805,062 bytes, down from 23,897,760.
The loader reuses one texture per URL. The [GPU check](graphics-v2/premium/shared/gpu.jsonl) found one
WebGL handle per map across the five roles and all seven maps loaded again through the service worker
during an offline reload. The existing PWA directory walk already picks them up. The bowler test used
to require embedded image bytes. Its replacement validates the KTX2 header, immutable URI, length and
manifest hash for all five roles. Mesh checks and clip timing assertions are unchanged.

[Scorecard and fixed poses](graphics-v2/premium/shared/) show the same art and existing collar issues.
[4× Low runs](graphics-v2/premium/shared/low.jsonl) alternated order AB, BA, AB, BA, AB, BA. Fresh laptop
Chrome profiles, emulated touch, 15 seconds each. Draw calls held at 34. Median time to playable went
from 13.74 s to 12.69 s. The small speed difference is within run-to-run variation.

| Low | Draws per second in pair order | Mean | Median |
| --- | --- | ---: | ---: |
| Embedded | 28.79, 29.61, 29.58, 27.52, 29.53, 28.37 | 28.90 | 29.16 |
| Shared | 29.58, 29.69, 28.46, 27.78, 29.53, 29.65 | 29.12 | 29.56 |

Lint and build passed, 989 unit tests passed with 9 skipped. Six browser tests passed including both
hands for grip and clearance. Ultra used 225 draw calls. All ten runtime GLBs matched structural metrics
and SHA-256. The full manifest and one Python test still fail on the missing legacy athlete original.
No Colab work was needed for this step.

## Premium graphics · Phase 1 · High (phone)

Settings > Graphics has a new **High (phone)** choice between Balanced and Ultra (`?gfx=phone-high`; the old `?gfx=high`
still means Balanced). Phones on Performance and Balanced draw every player and stand in flat colours. High keeps the
real stand, seat and board materials, the full crowd, a 1.5 pixel ratio cap and one textured player, the striker when
within 16 m. Auto may try it on a touch device after two steady seconds on Balanced (callback p95 at most 18 ms, draw
p95 at most 36 ms). An upgrade waits for the next page load. If High then measures slow once, Auto stops offering it.
Auto is not sampled during webcam play, where pose detection shares the GPU.

[Performance, Balanced and High](graphics-v2/premium/high/) share one camera, emulated phone 844 × 390 at DPR 3, with the
dynamic resolution held at full. `node tools/phone_compare.mjs <folder>` takes them.

| Tier | Draws, run-up / ball in flight | Triangles | Limit |
| --- | --- | ---: | --- |
| Performance | 34 / 38 | 116,102 | under 60 |
| Balanced | 70 / 74 | 185,955 | under 120 |
| High | 105 / 92 | 560,052 | under 120 |

At 4× CPU slowdown on this laptop High averaged [24.2 draws/s](graphics-v2/premium/high/probe.json), worst second 15,
and the dynamic resolution fell from 1.5 to 0.98. No real phone has run it yet.

Performance draws the same 34 calls as before. [Six alternating runs](graphics-v2/premium/high/low.jsonl) at 4×:

| Low | Draws per second in pair order | Mean | Median |
| --- | --- | ---: | ---: |
| Before | 25.33, 24.93, 29.39, 28.12, 29.80, 29.72 | 27.88 | 28.76 |
| After | 25.73, 25.00, 29.86, 24.87, 29.19, 29.44 | 27.35 | 27.47 |

After was faster in three pairs and slower in three. The 2 % gap in the mean comes mostly from pair four and is smaller
than the spread between runs of one build (25 to 30), so this shows no measurable slowdown, not proof of none.

## Premium graphics · Phase 2 · Sample batter (rejected, replaced)

The owner rejected this batter on 2026-12-19. The realistic rebuild at the end of this file replaced it. Kept as a record.

A new full-detail batter for High (phone), Ultra and desktop Balanced. Only the batters changed. Bowler, fielders, umpires,
stadium and gameplay are as before. Phase 3 starts only after the owner approves this sample.

[Before and after](graphics-v2/premium/batter/), same camera and light: [full body](graphics-v2/premium/batter/body.jpg),
[close-ups](graphics-v2/premium/batter/close.jpg),
[every stroke](graphics-v2/premium/batter/strokes.jpg), [left-handed](graphics-v2/premium/batter/left.jpg),
[match view](graphics-v2/premium/batter/match.jpg), [phone](graphics-v2/premium/batter/phone.jpg).

**How it is made.** Blender 5.3 on a Colab CPU. The shirt is one voxel-joined surface (torso and sleeves), so the shoulder has
no joint. A pinned cloth solve gathers it at the belt, elbows and cuffs. Creases from the belt, armpits, elbow and forearm,
seams, yoke, placket and cuffs are then raised on the 362,000-face detail mesh and baked (normal, occlusion, colour) onto a
7,605-triangle shirt and 7,928-triangle trousers through a cage fitted to the gap between layers. Pads, glove bolsters,
helmet, peak and grille are remodelled. The job stops on a bad bake: this one has 0.001 % missed, 0.024 % inverted and 0.038 %
skewed texels (limits 0.5 %, 0.2 % and 1 %).

**Face.** The shipped Quaternius head and the CC0 MakeHuman head were compared in the same light
([MakeHuman](graphics-v2/premium/batter/head-makehuman.jpg), [Quaternius](graphics-v2/premium/before/face.png)). MakeHuman
looks more human and replaced it. Its face maps were repacked from a whole-body sheet to a head-only one.

| | Batter before | Full-detail batter | Limit |
| --- | ---: | ---: | ---: |
| Download with shared maps | 5,275,320 | 4,593,209 | 5,275,320 |
| Own file | 1,752,176 | 4,330,848 | |
| Triangles | 47,456 | 58,452 | 60,000 |
| Materials | 11 | 17 | 20 |
| Largest texture | 2,048 | 1,536 | 2,048 |
| High (phone) draws, run-up / ball in flight | 105 / 92 | 104 / 91 | 120 |
| Ultra draws, run-up / ball in flight | 196 / 200 | 204 / 208 | 300 |
| Performance draws, run-up / ball in flight | 34 / 38 | 34 / 38 | 60 |

**Lighter versions.** The game makes them when it loads, as it does for every player: 28 % of the triangles beyond 16 m (beyond
6 m on High), and on phones one flat-coloured mesh of about 15 % for every player except the striker close to the camera.

**Download.** The tier at page load picks the file. Performance, and Balanced on a phone, never request the new batter. The
offline worker used to save every file in `public/assets`. It now leaves this one out and saves it the first time a page
asks for it. Without it, offline play falls back to the standard batter. Changing from Performance to High shows the new
batter from the next page load.

**Found on the way.** The first build stored joint numbers in a different format from the kept shoes, so the game could not
merge the batter into one mesh. It still drew correctly, with 178 draws on High and no distance versions. A test now checks
the format. The pad and shin fitting also recomputed every normal on the player, which showed texture seams as creases. It
now touches only the vertices it moves.

**Speed.** The last commit against this one, production builds, 4× CPU slowdown, 15 s each, alternating order. Laptop Chrome
emulating a phone, not a real phone. Phones are capped at 30 draws per second, so these show slowdowns, not spare speed.

| | Draws per second in pair order | Mean | Median |
| --- | --- | ---: | ---: |
| Low before | 29.79, 29.86, 29.57, 29.46, 29.86, 29.79, 29.72, 29.67, 29.59 | 29.70 | 29.72 |
| Low after | 27.00, 27.99, 29.72, 29.79, 29.90, 29.81, 29.51, 29.66, 29.53 | 29.21 | 29.66 |
| High before | 27.46, 27.66, 28.30, 28.21, 27.87, 27.59 | 27.85 | 27.77 |
| High after | 27.05, 27.12, 27.28, 28.43, 27.44, 28.08 | 27.57 | 27.36 |

[Low](graphics-v2/premium/batter/low.jsonl) was planned as six pairs. The first two runs after the change dipped while other
commands were running on the laptop, so three quiet pairs were added. All nine are listed. Pairs three to nine agree within
0.33. Low loads the same files and draws the same 34 calls as before, so this shows no slowdown.

With the full mesh, High was slower in [all seven pairs](graphics-v2/premium/batter/high-full-mesh.jsonl) (mean 27.63 before, 25.40 after). High now
uses the lighter mesh unless the camera is within 6 m. The batting view is about 11 m away. The [six pairs](graphics-v2/premium/batter/high.jsonl)
in the table were run after that change and differ by 1 %, less than the spread between runs.

**Checks.** 993 unit tests passed and 9 skipped, lint, type check and production build passed. Browser tests passed for grip and
bat clearance (both hands, every stroke) and the draw budget (Ultra 217 and 235 in two runs, limit 300). The
[offline check](../tools/check_player_textures.mjs) passed on a production build: Performance never saves the new batter, Ultra
uses it offline after one visit, and a device that never asked for it gets the standard one. All 42 game files match the
manifest. Ten of 11 Python asset tests passed. The other still needs `assets/originals/athlete.blend`, which was never on this
laptop. A second build on a fresh Colab VM from the repo scripts gave a byte-identical GLB. Colab used 0.16 units, 387.86 left,
no VM running.

**Still looks wrong**

- In the normal batting view the batter is small, so the change is modest there. It shows in close-ups and replays.
- On phones the keeper and slips stand nearer the camera than the batter and are still flat white.
- The shirt folds are baked, so the same creases stay in place in every stroke. The creases at a fully bent elbow are faint.
- The helmet's ear guard meets the shell with a hard edge, and the hair looks like a solid cap without the helmet.
- On High the navy collar piping and pad straps disappear in the batting view, because the lighter mesh drops them.
- The collar is stiff and shows flat facets from very close.
- The pads still move as one stiff piece with the shin, and their top flaps stand off the thigh in a deep lunge.
- The batter's new kit is more detailed than the fielders' and bowler's, which now look plainer beside it.

**Check on a real phone.** High needs an iPhone or Android run of a few overs: frame rate after five minutes, heat, the kit
colour in shade, and whether switching Performance to High and reloading shows the new batter. None of this was tested here.

## Premium graphics · Realistic rebuild · 2026-12-19

The owner rejected the sample batter above: not realistic, and not how a batter holds a bat. This step rebuilt the batter from
match photographs, then took everything in the same view to the same standard. Gameplay, physics, scoring, input and camera
tracking are unchanged.

Before and after, same cameras: [match view](graphics-v2/premium/realistic/match.jpg), [batter](graphics-v2/premium/realistic/batter.jpg),
[strokes](graphics-v2/premium/realistic/strokes.jpg), [left-handed](graphics-v2/premium/realistic/left.jpg),
[bowler, keeper, slips, umpire](graphics-v2/premium/realistic/players.jpg), [stands](graphics-v2/premium/realistic/stands.jpg),
[night and Performance](graphics-v2/premium/realistic/settings.jpg),
[High on a phone-sized screen](graphics-v2/premium/realistic/phone-high.jpg).

### What changed

**Light.** The sun stood behind the bowler, so the batting camera saw every player from the shaded side. It now stands over the
off side, a little behind the batting camera, with sun and sky in about the ratio of a clear afternoon.
The sun part of the stadium's baked light was made again for it, because the old sun layer was empty. The change is small: a little
more light on the far and off-side stands, a little less on the shaded side.

**Ground.** Real grass detail from a CC0 scan (ambientCG Grass004, 276 KB) over the painted turf, with thatch and fine cracks on
the pitch. Performance does not download it.

**Batter.** Compared with Wikimedia Commons photographs of batters at the crease and with coaching pages on the grip.

- The grip: hands together in the middle of the handle, both Vs in line, bottom hand against the top hand. The gloves are now one
  set of padded fingers that follows the real finger joints.
- The stance: side on, knees bent, head level over the front foot, bat raised behind above the bails. The old stance tapped the
  bat at the toes. This is a deliberate change of design, so the animation self-test `check_stance_toe` became `check_stance_bat`.
- All nine clips were keyed again: weight transfer, bent front knee and high elbow. Names and timing are unchanged.
- Short sleeves, real forearms, pads with canes and knee rolls, a cloth-covered helmet with a steel grille, a willow bat with the
  game's own name.

**Everyone else.** Bowler, keeper, slips, fielders and umpires wear the batter's cloth on three new heads with real hands, under
a baggy cap, a sun hat or bare hair. Below the knee they get straight trousers with a hem, because the batter's are bunched behind his pads. The keeper has real gloves and the batting pads. Their skeletons and clips are the old ones,
so nothing about their movement changed. The umpire's jacket is dark instead of bright blue.

**Crowd.** Nearly every seat now holds one of 32 different people, rendered from CC0 MakeHuman bodies sitting and cheering. A
person is a picture of two triangles instead of a 186-triangle figure, so 21,297 people cost less than the 8,156 figures before. Each
knows how much sun and sky reaches that seat. They sway, and stand with their arms up for fours, sixes and wickets.

### Size

| | Before | After | Limit |
| --- | ---: | ---: | ---: |
| Batter with shared maps | 4,593,209 | 4,390,809 | 5,275,320 |
| Batter triangles | 58,452 | 57,503 | 60,000 |
| Batter materials | 17 | 14 | 20 |
| Squad file (new, optional) | | 1,543,132 | |
| Crowd pictures and seat light (new, optional) | | 556,382 | |
| Stadium | 15,548,132 | 15,268,372 | 15.5 MB + 3 MB |
| Draws in the browser test, Balanced / Ultra (desktop) | 220 / 227 | 243 / 250 | 300 |
| Draws, Performance in the same test | 177 | 177 | |


Performance, and Balanced on a phone, download none of the optional files. Without them (first visit offline, failed download) the
standard players and crowd are drawn.

### Speed

Commit `6a0da15` against this one, production builds, 4× CPU slowdown, 15 s each, alternating order. Laptop Chrome emulating a
phone, not a real phone. Phones are capped at 30 draws per second, so these show slowdowns, not spare speed.

Set 3 is the calmest and the one to judge by. All runs are listed, the disturbed ones too.

| | Draws per second in pair order | Mean | Median |
| --- | --- | ---: | ---: |
| Low before, set 1 | 29.65, 29.72, 29.86, 28.84, 28.99, 28.44 | 29.25 | 29.32 |
| Low after, set 1 | 29.18, 29.66, 27.99, 29.57, 20.92, 27.19 | 27.42 | 28.59 |
| High before, set 1 | 11.01, 25.48, 25.38, 22.99, 22.32, 22.99 | 21.70 | 22.99 |
| High after, set 1 | 7.92, 8.11, 24.09, 26.57, 20.98, 21.73 | 18.23 | 21.36 |
| Low before, set 2, overloaded | 24.79, 16.03, 14.88, 20.36, 9.78, 11.07 | 16.15 | 15.46 |
| Low after, set 2, overloaded | 27.14, 13.26, 15.06, 14.52, 13.28, 15.99 | 16.54 | 14.79 |
| Low before, set 3 | 25.13, 27.06, 25.65, 29.11, 25.64, 25.65 | 26.37 | 25.65 |
| Low after, set 3 | 24.89, 29.22, 25.79, 28.39, 27.85, 25.93 | 27.01 | 26.89 |
| High before, set 3 | 19.56, 25.16, 24.62, 24.04, 18.34, 20.45 | 22.03 | 22.24 |
| High after, set 3 | 21.79, 23.26, 22.83, 22.63, 19.44, 18.63 | 21.43 | 22.21 |

Spotlight indexing ran during [Low](graphics-v2/premium/realistic/low-1.jsonl) and [High](graphics-v2/premium/realistic/high-1.jsonl)
of set 1. Another project's tests ran during [set 2](graphics-v2/premium/realistic/low-2-busy.jsonl), which was stopped before High.
On Low both builds draw the same 34 calls, 116,102 triangles, 36 textures and 36 shader programs, and it is not slower in
[set 3](graphics-v2/premium/realistic/low-3.jsonl). On High, [set 3](graphics-v2/premium/realistic/high-3.jsonl) has the same median and a mean 3 % lower,
well inside the spread between runs (18 to 25). Both High sets lean the same way, so a slowdown of a few per cent is possible. High
draws 82 to 96 calls, limit 120, against 88 to 102 before.

### Checks

1,002 unit tests pass and 9 are skipped. In the first full run five of them (physics, catches) failed on time limits while a build,
the Python tests and a browser were running too; alone, those two files pass 28 of 28. Lint, type check and production build pass.
Browser tests pass: bottom hand within 0.5 mm of the handle in every frame for both hands (limit 2 cm), bat clearance, draw budget.
The [offline check](../tools/check_player_textures.mjs) passes on the production build: Performance saves none of the five optional files, Ultra
saves all five and shows them offline, and a device that never asked for them gets the standard players and crowd. Its shared-map part
now opens Performance instead of Balanced, because desktop Balanced no longer draws the standard players that use those maps.
Colab used 0.37 units, 387.49 left, no VM running.
All 47 asset files on this laptop match the manifest. 72 of 73 Python tests pass; the other needs `assets/originals/athlete.blend`,
which was never on this laptop.

### Still looks wrong

- It is a detailed game, not a photograph. Faces hold one expression, and cloth creases are painted on and do not move with the body.
- Faces are dark when a player turns away from the sun, most of all under a cap.
- The stands behind the concrete, and the pavilion, still have flat, hard-edged surfaces. They now look plainer than the people.
- 32 different spectators fill 21,297 seats, so the same person can be found again from close up. From above they look flat.
- All players share one build and height, and the fielders' three heads repeat.
- Small dark creases show on the shins of a fielder who bends low, from very close.
- Performance keeps the simple players, crowd and grass, with the new stance, strokes and light.

### Check on a real phone

Nothing here ran on a real phone. On High: frame rate and heat after five minutes, whether the crowd shimmers when the camera
moves, whether faces under caps are too dark outdoors, and whether the ball is easy to follow against the brighter stands.

### Joined with main (845a17f)

`main` had gained the full phone scene on Balanced and High, the keeper and contrast fixes, and controls v2. Both sides are kept.

- Light: this branch's sun position with main's camera-following fill light, at 0.3.
- High on a phone now draws the full scene, as Balanced does on main. Auto moves a phone from Balanced to High only when both the
  callbacks and the draws are quick, and moves High down to Balanced when it is slow.
- That first drew 138 calls on High, over the limit of 120. On phones the full player mesh is now used within 5 m (was 10), the
  one-call player from 16 m (was 28), two groups with the same material are drawn together, and shadows too small to see are skipped.

Most calls in any frame of the first 14 s of play: High 115, Balanced 110 (limit 120), Low 38 (limit 60). Desktop browser test:
Performance 170, Balanced 241, Ultra 248 (limit 300).

Speed against main, same method as above:

| | Draws per second in pair order | Mean | Median |
| --- | --- | ---: | ---: |
| Low, main | 29.79, 29.80, 29.86, 29.83, 29.86, 29.12 | 29.71 | 29.81 |
| Low, joined | 28.93, 29.38, 29.86, 29.78, 29.46, 29.85 | 29.54 | 29.62 |
| High, joined | 23.97, 23.78, 24.70, 23.91, 24.24, 23.47 | 24.01 | 23.94 |

[Low](graphics-v2/premium/realistic/low-merged.jsonl) is level within 1 %, at the 30 cap, with the same 34 calls. `main` has no High
setting for phones, so its runs in [the High file](graphics-v2/premium/realistic/high-merged.jsonl) fell back to Low and are no comparison.

1,004 unit tests pass and 9 are skipped; all 17 browser tests, lint, type check and production build pass. In an earlier run the six-ball
test ran out of its 120 s on a busy laptop; it passed alone and in the full run above.

### After the owner's first look: look change, flicker, contrast

- **The old look came back during play on a laptop.** Auto judged desktops by the slowest 5 % of frames in seconds 1 to 3 of the first
  match (63 ms, typical 26), moved to Performance at the next ball and kept it for good. A desktop now drops only when the
  typical frame is over 40 ms, and only from the next match. The stored key is `cricket.graphics.auto.v5`, so old results are
  forgotten. Phones keep their rules, so a phone that is too slow for Balanced still changes at the next ball.
- **Flicker.** The dynamic scale resized the canvas right after a frame, which cleared it: 5 blank frames from 5 such resizes. The
  resize now happens right before the next draw: 0 blank from 4. Balanced on a desktop scales no lower than 0.8 (was 0.6).
- **Contrast.** Performance has no post chain, so it missed the broadcast grade. Its tone mapping now applies the same numbers (`GRADE`).
  Text without a panel has a dark edge, and the desktop shot numbers no longer lie under the Leave button.

Low, pushed version against this one, 4x CPU slowdown: 29.80, 29.86, 29.80, 29.79, 29.72, 29.79 (mean 29.79, median 29.80) and 29.79, 29.66,
29.46, 29.79, 29.70, 29.72 (mean 29.69, median 29.71). These runs came just before the last small change to when a resize is applied.
Balanced on the owner's 2015-class laptop: about 40 frames a second in play, 20 to 30 in close-ups.

### Faster start and sharp replays · 2026-12-20

- **The freeze before the first picture.** Shaders were compiled ahead for the canvas, but the post chain draws into a linear buffer
  without tone mapping, so 35 of 64 programs were built again, one by one, in the first frame. `precompile` now uses the real target
  and includes the pass shaders: 40 programs in all, 4 built late. Longest freeze, main against this, three runs each:
  3.10, 2.97, 2.89 s and 0.73, 0.72, 0.73 s. Crowd in place after 8.6, 8.3, 8.2 s and 6.1, 6.4, 6.2 s.
- **A picture at once.** `lobby_poster.webp` (169 KB, made from the game by `tools/lobby_poster.mjs`) and a progress bar show until the
  real ground is drawn with its crowd. The lobby is also drawn again when the crowd arrives; its seats could stay empty.
- **One download, not two.** On a first visit the offline worker fetched every file again while the game was loading. It now waits.
- **Replays.** Depth of field followed the ball and left the batter and stumps soft. It and the replay motion blur are gone, by the
  owner's wish; `tools/gfxreplay.mjs` and the replay-pass check in `graphics-budget.spec.ts` went with them.
- **Performance on a phone.** The sightscreen was olive: its 8-bit colour went over 1 and wrapped round. Now capped.

Low at 4x CPU slowdown, main 28.86, 22.22, 29.86, 29.78, 29.72, 29.86 (mean 28.38, median 29.75), this 29.09, 29.45, 28.85, 28.23, 29.78, 29.92
(mean 29.22, median 29.27), 34 calls in both. Two earlier sets are not used: the owner was playing and another project's tests ran (load up to 113).

The six-ball browser test failed once in the last full run, on ball six, at its 120 s limit, and 16 of 17 passed. A whole over takes
117, 118, 118 s on main and 114, 98, 118 s here, so the limit is tight by itself; it was left as it is and the test was run again alone.

## Fielders face the wicket they throw at; the keeper faces and gathers the ball · 2026-12-20

Drawing only: the simulation, its facing, its throws and its catches are unchanged. `tools/fieldaim.mjs` plays seeded
balls in the real renderer and measures the angle from the chest and head to the target.

| Median (worst 10 %) | Before | After |
|---|---|---|
| Thrower's chest to the throw, last 0.08 s of the arm coming over | 146° (173°) | 9° (18°) |
| Thrower's head to the throw | 143° (175°) | 21° (25°) |
| Chest to a throw being taken | 10° (41°) | 2° (35°) |
| Keeper's chest to a ball the batter leaves (`LEAVE=1`) | 45° (51°) | 1° (2°) |
| Keeper's hands to the ball at first contact | 58 cm (78 cm) | 42 cm (54 cm) |

- **Cause.** The simulation keeps the direction a fielder last ran in. One who ran back to the rope threw with his back
  to the wicket. The keeper turned to one side as he took an ordinary ball.
- **Throw.** `render/fieldAim.ts` works out the end (the runner with least time, else the nearer end). The body turns
  there from the gather on, and the eyes stay on the stumps, not on the ball in his own hand. Low does this too.
- **Take.** Hands go out over the last 0.16 s to the point the ball will reach. The keeper stays square to it, bends his
  knees for a low ball, and stands with gloves ready after a hit instead of squatting. The bowler or a fielder taking a
  chest-high throw catches it; he used to bend as if picking it off the grass.
- **Ball.** It runs on into the hands over about 50 ms instead of jumping there. The simulation takes the ball up to
  0.9 m in front of the keeper, which is why the first-contact gap is not zero.
- **Still approximate.** A fielder who collects at a full run or after a fumble can be up to 35° off as he takes it.

[Throw, before (top) and after](graphics-v2/field-aim/throw-before-after.jpg) ·
[Keeper, low balls](graphics-v2/field-aim/keeper-low-takes.jpg)

Checks: 1007 unit tests, 17 browser tests, lint and build pass. Low at 4x CPU slowdown (emulation, not a real phone),
fps, six alternating pairs: before 29.79, 26.99, 10.92, 26.39, 26.72, 25.87 (mean 24.45, median 26.55); after 29.73,
15.94, 19.08, 28.33, 27.25, 21.19 (mean 23.59, median 24.22). Another job was using the laptop, so both columns have
dips; an earlier six pairs had the same dips (17.30, 12.54, 13.28, 28.85, 29.85, 29.64 against 15.69, 8.27, 13.81, 26.00,
29.92, 29.79).
Timed directly at the same 4x slowdown, the new facing and ball-tracking code costs about 0.13 ms of a 33 ms frame.

## Batters face the pitch between balls; only the fielders near the ball move · 2026-12-20

- **Batters.** After a run each batter stayed facing the way he ran, with his back to the bowler or to his partner. Once
  home he now turns round to face down the pitch, and stands still instead of holding a running pose.
- **Field.** Six ring and outer fielders walked about 4.5 m in with every bowler and 4.5 m back, and all ten hopped at
  release. This one is a small change to the simulation, asked for by the user: they now wait where that walk ended
  (`waitingSpot`), so the field at release is the same. Only the keeper hops, and the close catchers get down.
- **After a hit.** The nearest man chases, one backs him up, and the keeper and bowler go to the stumps for the throw.
  The others stand and follow the ball with their eyes. When the captain changes the field between balls they all move.
- **Same results.** 60 seeded overs, old against new: 357 of 360 balls identical, 638 against 639 runs, 31 wickets each.
  `tools/fieldmove.ts` prints how far each fielder moves during a ball.
