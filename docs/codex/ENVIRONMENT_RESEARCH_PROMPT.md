# Deep research: rebuild the ground, pitch, stadium and lighting (research only, no code changes)

IMPORTANT: Do NOT run any terminal/shell commands (they are blocked). Use only file-reading and web search/fetch
tools. Do not edit any files. Output the full report as your final answer in Markdown.

Project: browser cricket game, three.js 0.187 WebGL2, Vite + TS, must run on an 8 GB laptop (Intel iGPU) and phones;
graphics tiers Performance / Balanced / Ultra (`?gfx=`), AdaptiveRender lowers render scale in camera play.
Assets are built headless in Blender 5.3 on Google Colab (tools/colab/*.py, tools/cricket/*.py), compressed with
gltf-transform (meshopt + KTX2). The player says the ground, pitch, stadium and lights all look unrealistic and must
be rebuilt.

Read first: docs/GRAPHICS_PLAN.md (whole file incl. Progress), docs/research/CHARACTER_ANIM_RESEARCH.md (lighting
section), docs/GPU_BUDGET.md, docs/PERFORMANCE_REPORT.md, apps/web/src/stadium.ts, surfaceDetail.ts,
stadiumDressing.ts, adaptive.ts, cameraDirector.ts, tools/cricket/stadium*.py, tools/cricket/build_all.py,
tools/colab/job_stadium_*.py, job_round4*.py, tests/assets.test.ts (budgets). Look at screenshots in
test-results/shots/ (e.g. r4-pavilion.png, jolt-check.png, ball-final-0.png, look-*.png) if you can read images.

## Questions (use the web; cite sources with links)
1. Audit: list every concrete reason the current outfield, pitch, square, boundary, stands, roof, pavilion,
   floodlights, sky and lighting look fake, with file:line, ordered by what matters most at our cameras (batting
   view 3-6 m behind/side of striker; broadcast 10-30 m; replays).
2. Real reference: how a real international ground looks and measures — pitch (20.12 m x 3.05 m strip, colour,
   cracks, wear/footmarks, crease paint width 50 mm, rolled stripes), the square, outfield mowing stripes and their
   widths, rope/boundary boards, sight screens, stands/tiers/roofs, floodlight towers vs LED ring roofs; day vs
   day-night lighting (lux levels, colour temperature).
3. How commercial cricket/sports games build it (Cricket 24/26 Big Ant, EA FC/FIFA stadiums, MLB The Show) and what
   transfers to WebGL: grass (shell/fin grass, card grass, parallax/POM, detail normal + macro variation, mowing
   stripes via anisotropic/directional roughness), pitch material (PBR scan textures), crowd impostors, baked
   lighting/lightmaps + AO, light probes, reflection probes, shadow approaches (CSM, tight frustum, contact shadows),
   tone mapping (AgX/Neutral), bloom on floodlights, fog/atmospheric perspective, TAA/FXAA/SMAA on phones.
4. Free assets with web-OK licences (CC0/CC-BY) for grass, soil/clay pitch, concrete, seats, metal; HDRIs (Poly Haven,
   ambientCG); any CC0 stadium kits. Flag paid / account-only / non-commercial.
5. Performance plan per tier for 8 GB laptop iGPU and mid phones: draw calls, triangles, texture memory, shader cost;
   which effects go on which tier.

## Deliverable
A ranked rebuild plan in phases (each: what to build, where — Blender-on-Colab asset vs three.js runtime — files to
change, assets + licences, budget per tier, risk, and how to verify with our tools: tools/assetcheck.mjs,
tools/ballshot.mjs (the ball must stay readable on the pitch!), tools/pavshot.mjs, perf probes). Keep gameplay,
pitch dimensions, boundary (64 x 70 m oval, `BOUNDARY` in config) and ball visibility unchanged. Note conflicts with
the character/lighting research and resolve them. Note what needs a human eye check.
