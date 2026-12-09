# Codex task: Environment rebuild A — lighting (Phase 1) + ground, square and pitch (Phase 2)

Repo `C:\Users\vsair\OneDrive\Desktop\game`, current branch (do not switch). Read `AGENTS.md` and obey it. Do NOT
commit, push or install npm packages. You cannot run Blender, Colab or reach the network: you WRITE Blender scripts
and a Colab job; Claude runs them (`tools/colab/gfx.sh job <job.py> <out>`, `python tools/colab/install_assets.py
<out>`). Follow the patterns of the existing jobs (`tools/colab/job_all.py`, `job_stadium_*.py`, `job_round4*.py`)
and `tools/cricket/stadium.py`, `surfaces.py`, `stadium_ao.py`. 8 GB laptop: run only the tests named below.

Plan source: `docs/research/ENVIRONMENT_RESEARCH.md` sections 1, 5, 6 (Phase 1 and Phase 2), 7 (conflicts). It
was written by another model: verify each claim in the code before acting; report wrong ones. Claude already
confirmed: ACES 1.3 + hemisphere 1.6 + fill 1.2 vs sun 3.1; 1024 shadow map over +-35 m; `antialias` from
`renderKnobs.aa` (off by default); `Fog('#c9cdd0', 110, 260)`; the PMREM env scene has a `#3d5a2c` ground disc
(stadium.ts ~621) that tints downward faces green; a second 30-yard `RingGeometry(27.43)` in stadium.ts ~443
duplicates the one in stadium.py; pitch box at z 0.0075 raised above the outfield; rope tube_radius 0.11.

## Invariants (never break)
- Gameplay/physics untouched: nothing in `packages/cricket/*`. Pitch 20.12 x 3.05 m, creases, `BOUNDARY` 64 x 70 m.
- The ball must stay readable: `apps/web/src/ballVisibility.ts` contracts; verify with `tools/ballshot.mjs`.
- `tests/assets.test.ts` budgets/contracts (named nodes, Stadium* materials <= 24, <= 120k tris, <= 12 MB, Pitch
  span 20.12 +- 0.05, MIN_GRASS_STRIPES) — change a contract only if the research shows it is wrong, and say why.
- Camera play (webcam) performance: the 'minimal'/camera budget path must not get more expensive (MSAA stays off
  when MediaPipe runs; new effects respect tiers and `setCameraBudget`).
- Characters: apply the lighting change once; it also serves docs/research/CHARACTER_ANIM_RESEARCH.md #1.

## Phase 1 — runtime lighting (stadium.ts, stadiumDressing.ts, ballVisibility.ts if needed)
1. AgX tone mapping (or Neutral if AgX makes whites/ball worse — measure), exposure ~1.05-1.15; hemisphere ~0.65,
   fill ~0.35, sun ~3.4-3.5 warm (#fff0d6); tune so white kits do not clip and navy stands are not black.
2. Environment: replace the synthetic PMREM scene with a CC0 Poly Haven pure-sky HDRI (prefiltered once). The Colab
   job (below) downloads it (record URL + licence + sha256 in docs/ASSET_MANIFEST.md / assets/manifest.json),
   converts to a small RGBE .hdr or KTX2 (~512x256) in public/assets/env/. Keep a synthetic fallback with a NEUTRAL
   grey ground disc (no green) if the file fails to load.
3. Remove the duplicate RingGeometry 30-yard circle.
4. Shadows: tight frustum (~+-14 m around the pitch) in batting/delivery, widened (~+-30 m) for fielding/replay
   cameras (cameraDirector state), normalBias ~0.015; foot contact blobs for players when shadows are off.
5. MSAA (or the BallVisibility target's samples) ON when not in camera play and the tier allows; OFF in camera play.
6. FogExp2 matched to the horizon colour so the stands get aerial perspective (tune density so the far stand is
   softened, not washed out).
7. Day / day-night preset `?tod=day|night` (+ Settings > Graphics if simple): night = cooler key, floodlight glow on.
   In DAY turn the floodlight lamp emissive and the glow sprite down (they read as stickers in daylight).

## Phase 2 — ground, square, pitch (Blender on Colab + surfaceDetail.ts / stadium.ts)
1. Cricket square ~28 x 24 m flush with the outfield (no step), with faint dormant strips either side of the match
   pitch.
2. Pitch: flush with the square (remove the raised slab look; keep the `Pitch` node and its 20.12 m span), a PBR
   material from CC0 ambientCG clay/soil scans (downloaded in the Colab job; record licence/sha256) blended with
   rolled bands, hairline cracks, footmark/guard scuffs; creases painted INTO the texture (50 mm) instead of raised
   boxes; stump holes flush. Roughness map (rolled sheen vs dusty footmarks).
3. Outfield: dual-scale — tiled CC0 grass detail (albedo/normal) at ~2 m + world-space macro variation + mowing
   stripes ~2.8 m wide with view-dependent sheen (roughness/specular from the stripe direction). Keep stripes in
   stadium_grass_color.png so MIN_GRASS_STRIPES still holds (or update the test with a reason).
4. Boundary: slimmer rope (~0.05 m radius) or padded boundary cushions, cleaner 30-yard oval paint.
5. Write `tools/colab/job_env_a.py`: downloads the CC0 assets on the VM, rebuilds stadium.glb with the new ground and
   pitch (and the existing AO step), KTX2 like the other jobs, writes `/content/out/files.txt` and a short
   `env_a_metrics.json` (triangles, materials, texture sizes). Python syntax-check it locally; add a dry-run.

## Tests / checks you may run
`npx tsc --noEmit`; `npx vitest run tests/assets.test.ts` plus any test you add (e.g. a unit test for the shadow
frustum selection and the tier/camera-play rules); `python -m py_compile` on changed scripts.

## Final report
Changed files; claims confirmed/wrong; the lighting values chosen and why; exact Colab commands; what Claude must
check in the browser (tools/ballshot.mjs, tools/assetcheck.mjs, tools/pavshot.mjs, close pitch view) and what needs
a human eye.
