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
