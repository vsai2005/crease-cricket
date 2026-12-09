# Deep research: realistic cricket characters and animation (research only, no code changes)

Project: browser cricket game, Vite + TypeScript + three.js (WebGL2), runs on an 8 GB laptop and phones.
Read first: docs/GRAPHICS_PLAN.md, docs/MAKEHUMAN_BATTER.md, docs/ASSET_MANIFEST.md, docs/BLUEPRINT.md,
apps/web/src/stadium.ts, apps/web/src/rig.ts, apps/web/src/poses.ts, tools/cricket/human_batter.py,
tools/cricket/human_players.py, tools/cricket/anim_*.py.

Current state: MakeHuman/MPFB bodies on our own game skeleton, loose whites, procedural helmet/pads, KTX2 + meshopt
compressed GLBs (batter ~40k triangles, budget 45k), built headless in Blender on Google Colab. Animation = procedural
IK poses plus hand-keyed clips (bowl, run-up, six batting shots, fielders, keeper, umpires) played by a three.js
AnimationMixer, with the live batter driven by webcam pose tracking (MediaPipe). Players say the characters still look
"toy-like" / plastic and the motion looks stiff.

## Research questions (use the web; cite sources with links)
1. Why characters look toy-like: list the concrete causes (proportions, skin shading/SSS, materials/roughness, cloth
   folds, hair, eyes, lighting/tone mapping, silhouette, animation weight) and which matter most at our camera
   distances (batting view ~3-6 m, broadcast/replay views ~10-30 m).
2. Best realistic character pipeline for the WEB within our budgets (free / open licences only, commercial-use OK):
   MakeHuman/MPFB vs Character Creator / MetaHuman (licence limits for web!), Ready Player Me, VRoid, Mixamo bodies,
   scan-based CC0/CC-BY assets; baked normal/AO maps from a high-poly sculpt, cloth wrinkle maps, texture sizes, LODs.
3. three.js shading for skin and cloth: MeshPhysicalMaterial (sheen for cloth, subsurface approximations, clearcoat
   for helmet), ACES/AgX/Neutral tone mapping, environment lighting, shadow quality, what the costs are on phones.
4. Animation upgrade options: free mocap libraries (CMU, Mixamo, ActorCore free, Rokoko free packs, cricket-specific
   mocap if any), video-to-mocap tools (e.g. FreeMoCap, MediaPipe/4D-Humans/WHAM-style offline) to capture cricket
   actions from footage we own, retargeting to our skeleton in Blender, motion matching / blend trees / IK foot
   locking / additive layers in three.js, secondary motion (cloth, pads, helmet straps), and how commercial cricket
   games (Cricket 24/26, Big Ant; EA Cricket 07) do it.
5. Blending procedural/webcam-driven batter motion with keyed clips without stiffness (layered IK over clips,
   inertialization, root motion).

## Deliverable
A ranked plan: the top 8 improvements by (visual gain / effort), each with: what to do, which tool/asset/licence,
expected triangle/texture/frame-time cost, risk, and how to verify it in our repo (which file / tool). Separate lists
for "characters" and "animation". Flag anything that needs money, accounts, or a licence that forbids web use.
Do not edit any files. Output the full report as your final answer in Markdown.
