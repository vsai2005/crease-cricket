# Codex task: Graphics V3 "Stadium" — quality-first stadium shell + Cycles lightmap bake (scripts + loader)

Repo `C:\Users\vsair\OneDrive\Desktop\game`, branch `feature/graphics-v3`. You write Blender (bpy) scripts, one Colab
job and the small game-side loader change. You do NOT run Blender, Colab, git commits or the full test suite.
Claude (lead) reviews your diff, runs the job on a Colab GPU VM and verifies in the game.

The player asked for "best quality, no need to optimize". `tests/assets.test.ts` budgets were raised: stadium
600k triangles, 48 materials, 40 MB, textures up to 4096 px, 96 MB total texture bytes.

## Read first
- `docs/research/ENVIRONMENT_RESEARCH.md` sections 1 (audit), 2 (real ground reference), 3, 4 (CC0 sources and
  licence traps) and Phase 3 (stadium shell, pavilion, sight screens, ad boards, lightmap bake). That plan was written
  for a 120k-triangle budget: you may now go well beyond it (detail over economy), but keep its constraints section.
- `tools/cricket/stadium.py` (whole file), `tools/cricket/stadium_ao.py`, `tools/cricket/surfaces.py` (texture
  generation pattern), `tools/colab/job_env_a.py` (latest stadium job), `tools/colab/install_assets.py`.
- `apps/web/src/stadium.ts`: how stadium.glb is loaded, `floatGeometry`, the merge of stadium meshes into batches,
  vertex-colour AO use (`COLOR_0`), named nodes / materials it looks up, crowd placement by raycast onto the stands
  (`Canopy` / `Floodlight` names are excluded), `stadiumDressing.ts`, `stadiumLighting.ts`.
- `tests/assets.test.ts` stadium section (required nodes, pitch length 20.12 m, material checks).

## Current look problems (from screenshots, Ultra, day)
- Stands are flat dark-blue slabs with orange stripes: no individual seat rows, no stairs / aisles, no railings, no
  concourse openings (vomitories). Concrete reads as plain flat grey.
- Roof canopy underside is a flat grey sheet with a few trusses; no purlins / soffit panels.
- Bowler-end sight screen is a grey louvred box that aliases; there is no striker-end sight screen.
- Ad boards are plain navy strips. Pavilion is a glazed box with columns.
- Lighting on the shell is flat: only coarse vertex AO.

## Build (in `tools/cricket/stadium.py`, new helpers / files as you see fit)
1. **Stands**: 32+ sectors (smoother oval), three tiers with real stepped seat rows (individual seat-row risers and
   seat backs modelled as geometry or a strong normal + colour strip that reads as rows from 30-70 m), aisle stairs
   with handrails, glass balustrades on tiers 2/3, dark vomitory openings, a media / hospitality glazed band between
   tiers, team colours in seat blocks (no real brand or team names).
2. **Roof**: cantilever canopy with radial steel trusses AND purlins, panelled soffit, a fascia with light fittings
   on its lower edge, roof edge gutter.
3. **Pavilion**: integrated into the bowl (cut the stand sector it sits in); heritage look: white columns, recessed
   verandas with railings, timber-toned balcony fronts, pitched roof with eaves, clock face; players' gate with steps
   down to the field.
4. **Sight screens at both ends**: matte off-white panelled screens on wheeled frames, no fine louvres (moire).
5. **Ad boards**: a 1-2 m high LED board ring texture with ORIGINAL invented sponsor graphics (e.g. "CREASE",
   "HORIZON OVAL", abstract logos), never real brands; slight emissive.
6. **Floodlights**: keep the four lattice towers (names / LAMPS positions used in the game stay valid).
7. **Materials**: PBR textures made procedurally in Blender or CC0 ones listed in ENVIRONMENT_RESEARCH section 4
   (ambientCG / Poly Haven). If you download any, do it only inside the Colab job, record source URL + licence in
   `docs/ASSET_MANIFEST.md`, and never commit the raw download. Prefer procedural.
8. **Baked lighting (the main quality lever)**: new `tools/cricket/stadium_lightmap.py`:
   - unwrap all static shell geometry (stands, roof, pavilion, boards, sight screens, scoreboard; NOT the ground /
     pitch / outfield, which the game shades itself) into a second UV set, non-overlapping, packed into one or a
     few atlases (up to 4096 px);
   - Cycles GPU bake (OPTIX/CUDA if present, else CPU) of diffuse indirect + direct shadow + AO from a sun matching
     the game's sun direction (`stadium.ts`: sun at (-22, 38, -25) toward the origin) and a sky;
   - save as lightmap PNG(s) referenced by the materials so it exports in glTF (a custom texture or `occlusionTexture`
     on TEXCOORD_1). Document which glTF slot carries it.
   - keep `stadium_ao.py` behaviour as a fallback flag.
9. **Colab job `tools/colab/job_stadium_v3.py`**: builds stadium (+ surfaces if needed) -> lightmap bake -> meshopt +
   KTX2 compression like `job_env_a.py` -> `/content/out/stadium.glb` + any textures + `files.txt` + a
   `stadium_v3_report.json` (triangles, materials, lightmap size, bake device and time) + 4 Cycles preview renders
   (wide from the pitch, stands close, pavilion, roof underside) into `/content/out/prev_stadium/`.

## Game side (`apps/web/src/stadium.ts`, small and contained)
- Use the baked lightmap: when a stadium material has it, apply it as `lightMap` (or `aoMap`) with the right UV
  channel; make sure the batching / `mergeGeometries` keeps the second UV attribute (`uv1`) and does not merge
  meshes with different lightmaps. Keep the vertex-colour AO path as the fallback when no lightmap is present.
- Nothing else in gameplay changes. Crowd placement by raycast must still find the seat tiers (keep the stand tier
  heights roughly where they are, or update the crowd raycast constants consistently).

## Invariants
- Pitch 20.12 m, creases, outfield oval 64 x 70 m boundary rope, required stadium node names in tests stay.
- Stand meshes keep their names used by `stadium.ts` / tests; `Canopy` and `Floodlight` naming kept.
- No real brands, team names, logos or real stadium likeness. No paid assets.

## Check before you finish
- `python -m py_compile` on changed .py files; `npx tsc --noEmit -p .` (or the repo's typecheck) for stadium.ts;
  `npx vitest run tests/assets.test.ts tests/stadiumLighting.test.ts` with the current GLB.
- Report: files changed, estimated triangles / materials, lightmap slot used, anything uncertain.
