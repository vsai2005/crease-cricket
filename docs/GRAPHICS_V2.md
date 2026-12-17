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
