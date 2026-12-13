# Graphics V3 report (Sai's 10-step plan), 2026-12-12

Branch `feature/graphics-v3`. One commit per step. Measured with `tools/gfxbaseline.mjs`: a fixed broadcast view
(debug camera at 0, 7.5, -34), 1280 x 720, headless Chrome on the laptop's Intel UHD GPU. It records
`renderer.info` for the whole frame (calls, triangles, textures) and the median / p95 rAF interval over 4 s.
Frame times on this laptop vary by about +-8 ms from run to run, and more while a Colab job polls in the background.
The draw-call and triangle counts are exact.

## Commits

| Step | Commit | What |
| --- | --- | --- |
| 1 IBL | a3f8e40 | PMREM HDRI as scene.environment (0.8 day / 0.4 night), hemisphere lowered (previous session) |
| 2 Post | ccee8be | postprocessing + N8AO chain behind PostChain (previous session) |
| 3 Shadows | 1c1c82c | tighter, shifted shadow box; small props cast none; N8AO double-draw fix |
| 4 Baked light | 20faced | Cycles AO + sun-visibility lightmap; outfield hole fix; crowd on real seats |
| 5 Turf / pitch | 73cdfcb | variation / roughness map, ultra detail normal and rope grass, pitch wear and footmarks |
| 6 Characters | fc12276 | MeshPhysicalMaterial kit / skin / hair, body contact shadows, one shadow proxy per character |
| 7 Crowd | 1fdd745 | Blender-baked VAT idle + cheer, per-instance phase / excitability / look, shared reaction |
| 8 Ball | fad478a | velocity streak above 14 m/s; motion blur + depth of field in replays only |
| 9 Sky | 422addd | sky + IBL turned to the key light; dark night sky, blooming floodlight panels |
| 10 Adaptive | 184600f | dynamic render scale 0.7-1.0 before tier drops; e2e draw-call budget check |

Step 4 landed after step 10. Its Colab bake ran in the background, and it had to be rebuilt once after the outfield
hole was found (see step 5).

## Measurements (broadcast view; calls / triangles / textures / median ms / p95 ms)

| Tag | Tier | Day | Night |
| --- | --- | --- | --- |
| s2 (after step 2) | performance | 196 / 600,087 / 87 / 17.8 / 43.4 | 27.5 / 47.9 |
| | balanced | 299 / 1,039,741 / 116 / 33.5 / 69.1 | 41.5 / 68.2 |
| | ultra | 438 / 1,822,279 / 126 / 84.9 / 107.4 | 87.9 / 108.0 |
| s3 before the fix (old session) | ultra | 453 / 1,910,239 / 108 / 71.6 / 107.8 | 78.2 / 111.8 |
| s3 (step 3) | performance | 196 / 600,087 / 69 / 27.7 / 63.1 | 27.3 / 56.8 |
| | balanced | 294 / 1,038,357 / 98 / 37.8 / 70.7 | 36.1 / 71.7 |
| | ultra | 301 / 1,505,404 / 105 / 81.1 / 153.1 | 69.9 / 143.3 |
| s5 (step 5) | performance | 196 / 600,087 / 69 / 29.7 / 65.4 | 27.2 / 62.8 |
| | balanced | 294 / 1,038,357 / 99 / 37.1 / 73.5 | 45.8 / 72.9 |
| | ultra | 309 / 1,548,604 / 106 / 77.8 / 162.7 | 307 calls, 86.5 / 431.8 |
| s6 (step 6) | performance | 196 / 600,117 / 69 / 27.9 / 46.2 | 28.6 / 60.1 |
| | balanced | 241 / 1,038,387 / 100 / 44.4 / 71.2 | 48.2 / 74.3 |
| | ultra | 256 / 1,548,634 / 107 / 79.8 / 159.4 | 254 calls, 69.2 / 118.2 |
| s7 (step 7) | performance | 196 / 642,417 / 70 / 29.2 / 52.3 | 30.6 / 66.1 |
| | balanced | 241 / 1,151,187 / 101 / 48.7 / 73.3 | 32.4 / 71.2 |
| | ultra | 256 / 1,819,354 / 108 / 71.5 / 133.3 | 75.0 / 142.5 |
| s8 (step 8, live) | performance / balanced / ultra | same counts as s7; 29.3 / 46.7 / 93.1 ms | 24.2 / 49.7 / 80.9 ms (ultra p95 530) |
| s9 (step 9) | performance / balanced / ultra | same counts as s7; 23.2 / 50.7 / 72.8 ms | 31.2 / 44.7 / 82.2 ms (ultra p95 539) |
| s4 (step 4, crowd 80 % of seats) | performance | 205 / 997,274 / 72 / 32.6 / 69.9 | 34.9 / 67.7 |
| | balanced | 250 / 2,064,044 / 103 / 54.6 / 89.0 | 53.0 / 84.9 |
| | ultra | 265 / 4,362,501 / 110 / 124.4 / 228.5 | 105.9 / 541.6 |
| s4b (shipped: crowd 45 % ultra, 5000 balanced) | performance | 205 / 997,274 / 72 / 27.5 / 60.3 | 28.9 / 64.3 |
| | balanced | 250 / 1,878,044 / 103 / 51.5 / 99.9 | 48.4 / 75.3 |
| | ultra | 265 / 2,887,521 / 110 / 93.9 / 504.9 | 263 calls, 97.6 / 141.5 |

Other numbers:
- Shadow pass on ultra (tools/shadowcost.mjs, 4096 map, 26 casters, 230k caster triangles): about 7.5 ms.
- Step 8 replays add 13 calls (motion blur + depth-of-field passes); live play adds none.
- Step 10, dynamic scale on (tests/e2e/graphics-budget.spec.ts): performance 196 calls, balanced 241 at about
  33 ms, ultra 256 at about 50 ms; all at render scale 0.7 on this GPU. Ultra runs 70-80 ms at scale 1.0.
- Ultra p95 shows an intermittent ~0.5 s hitch in some runs (s5, s8, s9, s4 night; s4b day). This is open: it is in
  the bug / performance pass.

## Where the code differed from the plan's description

- Step 1: addSky already did PMREM -> scene.environment (done in the previous session).
- Step 3: CSM was not used. The previous session's note says one 4096 pass costs 6.6 ms on this GPU; this session
  measured the whole shadow pass at about 7.5 ms. CSM was not prototyped in this session: cascades re-draw the
  casters once per cascade, so it was judged over the ~2 ms budget, and the plan's fallback (a tighter shadowHalfSpan
  box) was taken. The rise to 453 calls / +88k triangles was not the shadows. N8AO's transparency passes hide
  objects with `visible = old && material.transparent && ...`; on a merged character `material` is an array, so
  `visible` became `undefined` (not false) and three.js drew every merged character a second time.
- Step 4: the Blender pipeline and the game-side lightmap shader already existed (commit bda475d); the shipped
  stadium.glb was the older, unbaked build. GLTFLoader sets aoMap.channel from occlusionTexture.texCoord, so no
  loader change was needed. The stadium builder dropped the outer grass band (0.75 -> 1.0 of the oval): a hole from
  ~52 m to the rope where the sky showed through as a grey strip. Fixed and rebuilt.
- Step 5: ground textures were already KTX2 in stadium.glb (grass colour 2048, pitch 1024 x 2048). The grass normal
  map is still 512 px. The ultra detail normal re-samples the same grass normal at 1/7 of the tile size, rotated.
  The pitch already had its own material (Stadium_Pitch).
- Step 7: the crowd was already one InstancedMesh with per-instance shirt colours.
- Sound: commentary already existed (commentary.ts, speech synthesis); bat and crowd sounds existed as one-shot
  noise bursts.
- Physics plan: Jolt is already in the code (packages/cricket/jolt.ts, commit 15d3e05).

## Small decisions (Sai asked for this list)

1. Step order: step 4 committed after step 10 (long background bake, plus a rebuild for the outfield hole).
2. Shadows: a single 4096 map on ultra (kept), normal bias unchanged (no acne at the tighter box); batting views use
   a 13 m half span centred 2 m toward the striker, wide views 26 m.
3. N8AO transparency-aware mode off (no transparent object in the scene writes depth).
4. Turf: a variation / roughness map generated on the device (no new download); grazing reflectance F90 0.3; ultra
   detail normal re-uses the grass normal; anisotropy at the GPU maximum on ultra.
5. Footmarks: one shared fixed layout (packages/cricket/footmarks.ts) drawn in the pitch shader, not decal meshes
   (keeps ultra under 300 calls); the physics will read the same layout.
6. Rope grass: 16 frustum-culled chunks x 1800 three-blade tufts, ultra only, no shadow.
7. "Players only" physical materials also cover the two umpires; cloth sheen is off on Performance.
8. One shadow proxy per character (a layer only the sun's shadow camera sees): balanced 294 -> 241 calls,
   ultra 309 -> 256.
9. Crowd VAT: positions only (normals from the seated pose); 270 vertices x 48 frames (3 s idle, 1 s cheer, 12 fps);
   reaction strengths: six 1.0, four 0.8, dismissal 0.9.
10. Crowd on real seats: ultra 45 % of 22,656 seats, balanced 5000, performance 1500 (80 % cost 124 ms on ultra).
11. Ball streak: from 14 m/s, length = speed x 1/30 s (max 2.2 m), all tiers. Replay motion blur (8 taps, capped at
    4 % of the screen) and depth of field (focused on the ball) on balanced and ultra only.
12. Sky: rotated so its brightest point sits at the key light's azimuth (day ~0 deg, night 168 deg); night backdrop
    0.35; floodlight lens emissive 9 at night.
13. Dynamic scale: budget 60 fps (the frame cap in camera play), 0.05 steps, 1 s to step down, 4 s to step up
    (doubling to 64 s after an overshoot), vsync-aware. It never changes the player's quality setting outside camera
    play; in camera play it is tried before the pose-driven tier drop.
14. Budgets: no 2.5 MB checks were left; a 12 MB check now covers batter, bowler, fielder, fielder LOD and umpire.
15. Tooling: validate_assets reads meshopt-compressed GLBs (counts and ranges); install_assets refreshes statistics
    for every GLB (the stale character counts had broken the Python asset test); Playwright writes to
    test-results/playwright (it was wiping the graphics tools' results).
