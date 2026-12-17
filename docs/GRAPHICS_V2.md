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

Auto starts on Balanced for a fresh browser profile. It ignores the first second of play, then samples
draw intervals through the three-second mark. A p95 above 40 ms selects Performance (Low). The browser
stores the choice locally and retries Balanced on every fifth Auto match. Settings take precedence over
Auto, and `?gfx=` takes precedence over Settings. Ultra requires an explicit choice. The active tier
changes only in `ready`, including the camera renderer's adaptive tier.

The scene and ball display pass share `min(devicePixelRatio, 2) * scale`. Scale includes the tier's
resolution budget, camera budget and dynamic scaling. Balanced retains the phone's actor culling and
CSS-pixel resolution limit. The phone cap counts refreshes after measuring startup display intervals
(two refreshes per draw at 60 Hz). Input and simulation still run on each animation callback. Low uses
the direct path, with no composer, bloom, AO, SMAA or sun shadow map. Ground contact shading remains.

### Production measurements

Chrome emulated an 844 x 390 phone at DPR 3 on Intel UHD graphics (D3D11). Each run used a fresh
profile, a 1.5 s settling period and 15 s of manual play at `/?probe=1`. The probe uses the perf
overlay's percentile index on animation callback intervals over the full sample. Draw p95 measures
intervals between completed draw calls. The last two columns report the final frame. These are laptop
measurements, not physical phone or live camera validation.

| CPU | Run | Draws/s | Worst second | rAF p95 ms | Draw p95 ms | Tier | Calls / triangles |
| --- | --- | ---: | ---: | ---: | ---: | --- | ---: |
| 1x | Baseline | 30 | unrecorded | - | - | Low | 33-34 / ~128k |
| 1x | 1 | 29.92 | 29 | 16.8 | 36.2 | Balanced | 54 / 130,500 |
| 1x | 2 | 29.97 | 29 | 16.8 | 36.0 | Balanced | 54 / 130,500 |
| 1x | 3 | 30.00 | 30 | 16.8 | 35.7 | Balanced | 54 / 130,500 |
| 4x | Baseline | 22.1, 29.8 | 15, 28 | - | - | Low | 33-34 / ~128k |
| 4x | 1 | 16.78 | 11 | 100.1 | 105.8 | Low | 33 / 126,462 |
| 4x | 2 | 19.41 | 0 | 83.4 | 90.9 | Low | 33 / 126,462 |
| 4x | 3 | 11.32 | 0 | 116.8 | 118.5 | Low | 31 / 117,980 |

Normal speed held near the cap. **The 4x target was missed.** All three runs were slower than the
recorded baseline, and two had a full second without a completed draw. The sample includes the first
Balanced delivery and the switch to Low. It does not isolate the cost of that switch. Earlier trials
varied substantially. Precompiling fallback shaders raised the program count and did not improve the
throttled results, so that experiment was removed. [Probe output](graphics-v2/step1/probes.json)
includes the final runs and both earlier trials.

### Scorecard

| Criterion | Rating | Observation |
| --- | --- | --- |
| Players look human | Low | Faces and white kits still look uniform up close. |
| Shots look like cricket | Medium | The guard and bat positions read clearly. Motion was unchanged. |
| Grass and pitch look real | Medium | Mowing stripes and worn patches are visible. The square still looks flat. |
| Daytime TV light | Low | Haze and muted contrast persist in the wide view. |
| Phone holds 30 fps | Low | Near 30 at 1x, with long gaps at 4x. |

The fixed desktop views use Ultra. The phone views use Auto, as captured by the scorecard tool.

[End-on](graphics-v2/step1/step1-1-end-on-bowler.png) |
[Batter](graphics-v2/step1/step1-2-batter-closeup.png) |
[Stadium](graphics-v2/step1/step1-3-wide-stadium.png) |
[Slips](graphics-v2/step1/step1-4-slips.png) |
[Dive](graphics-v2/step1/step1-5-fielder-dive.png) |
[Landscape](graphics-v2/step1/step1-6-phone-landscape.png) |
[Rotate notice](graphics-v2/step1/step1-6-phone-portrait.png)
