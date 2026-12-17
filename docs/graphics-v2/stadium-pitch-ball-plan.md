# CREASE graphics-v2: ball visibility, colour, pitch, ground and stadium plan

Researched plan from Sai (2026-12-17, sent in 9 parts and relayed whole by another session), saved with the work.
Ordered by impact: ball visibility first. Section 0 records where the actual code differs and the calls made.

## 0. Checked against the code (2026-12-17)

| Plan assumption | Code | Decision |
| --- | --- | --- |
| three.js version unknown | three 0.187.0 (Sky shader: turbidity still accepted, below r188) | Use as planned |
| White ball | Red Test ball (`Equipment_BallLeather`, red emissive 0.45, red display aid) | Red-ball branch: off-white sightscreens, brighter rim; contrast check in brightness against pitch |
| Delivery camera behind the bowler, 80-100 m, FOV 20-28 | Player bats; camera behind and above the striker (`broadcast` FOV 47 at (0,?,?); `close` FOV 42) | Keep the batter's end; apply the intent (narrower FOV, pitch in middle third, no shake before the shot) |
| Ball aid / screen minimum to build | `ballAid` display pass exists (min radius 4-7.5 px, rims, halo) but defaults ON only for camera play; touch/keyboard default `natural` | Turn it on by default for every input (agreed by Sai); retune targets |
| Trail to build | `BallStreak`: one quad, 1/30 s exposure, above 14 m/s | Replace with ring-buffer ribbon (8-12 points), one draw call |
| Tone mapping | AgX, exposure 0.96 | Compare Neutral / AgX / ACES; start Neutral 1.0 |
| Fog only past 250 m | FogExp2 0.0026-0.0035 on the whole scene: 11-24 % haze at 100-150 m (outfield) | Linear far fog from ~250 m; field never fogged |
| Pixel ratio Low 1.25-1.5 | Low renders at ratio 1, dynamic scale to 0.6 | Keep unless 1.25-1.5 holds fps (Sai) |
| Draw calls Low < 60, Balanced < 120 | Phone probe: Low 31-33, Balanced 64-68; desktop budget test 177 / 218 | Judge on the phone view (Sai) |
| Pitch dimensions | `PITCH_LENGTH 20.12`, `POPPING_CREASE 1.22`, `RETURN_CREASE_X 1.32` in packages/cricket/config.ts | Draw creases from these constants |
| Stadium mesh | Baked Blender stadium GLB (309k triangles, 15.5 MB) with crowd VAT | Prefer runtime changes (materials, AO, sightscreens, boards); rebuild only what fails the checks |

Measured before any change (`tools/ballsee.mjs`, phone 844x390, Auto tier): ball radius median 0.94 CSS px
(0.6 at release, 1.6 at the batter), brightness contrast median 1.35:1, 13 of 18 frames low contrast in Natural
mode; the "WATCH THE RELEASE" hint covers the ball's path for most of the flight.

## Ground rules
- Free and CC0 assets only. Check the licence on each asset page before downloading. No paid assets or tools.
- No Blender MCP. Blender only on Colab, and only if a step really needs it (most of this plan is code-generated).
- Opus 5.5 only. No Codex.
- Don't copy the look of any commercial cricket game. Made-up ad boards and brand names, no real logos (no IPL, BCCI,
  ICC or sponsor marks).
- Use the game's existing quality tiers: **Low** = phone tier, **Balanced** = next tier up. Ultra = Balanced plus extras.
- One commit per change. Merge only when it looks better AND holds frame rate on Low (same 4x CPU throttle probe).
  Record 6 shots + fps per step in docs/GRAPHICS_V2.md.
- Budgets: Low under ~60 draw calls, Balanced under ~120 (renderer.info.render.calls, phone view). New downloaded
  textures together under ~3 MB on Low. Pixel ratio Math.min(devicePixelRatio, 2) (Low: 1.25 to 1.5 if fps allows).

## 1. Ball visibility (first)

Why it's hard to see:
- Frame rate: 140 km/h = ~39 m/s. At 30 fps that's ~1.3 m per frame, so ~12 to 15 separate dots between release and
  bat. TV hides this with exposure blur; a game draws a sharp dot that jumps. A trail or stretch fixes this most.
- Size: a real ball is ~72 mm. From a broadcast-style camera it's a few pixels on a phone, and with antialias off it
  shimmers or vanishes.
- Brightness contrast, not colour: motion is tracked by brightness difference; a ball matching its background in
  brightness is hard to time even if its colour differs (Adie et al., i-Perception 2017).
- Background: real grounds use a dark sightscreen for the white ball, white for the red ball; lit ads behind the
  bowler are a known cause of lost catches (ESPNcricinfo, "Make the ads fade to black").

Changes:
1. Measure first: dev overlay / probe that projects the ball to screen and prints its pixel diameter at release,
   bounce, arrival. Target on phone landscape (~844x390 CSS px): at least 6 px at release, 10 px at the batter.
2. Render size, not physics size: keep the physics radius, scale the mesh 1.6x Balanced, 2.0x Low. Screen-space
   minimum each frame so it never drops below target px (clamp 3x).
3. Unlit material: MeshBasicMaterial (or Standard with emissive ~0.35-0.5 of base) so it never falls into shadow;
   toneMapped false on a white ball. Seam line for spin on Balanced only.
4. Fading trail: ring buffer of the last 8 to 12 positions, one camera-facing ribbon (single BufferGeometry updated in
   place, no per-frame allocation). Alpha 0.55 at the ball to 0 at the tail, width tapering to 0, only above a speed
   threshold. One draw call, Low and Balanced, a setting on by default.
5. Stretch instead of motion blur: stretch the mesh along velocity by 1 + speed*dt*k (cap ~2.5x), width unchanged.
6. Ground shadow under the ball: small dark radial-gradient quad, opacity/size by height. Low too.
7. Bounce marker: 6 to 10 sprite particles (one draw call, 0.4 s) and a short-lived darker scuff decal.
8. Background: white ball -> near-black sightscreens (#141414), never lit, no ads; red ball -> off-white sightscreens
   and a slightly brighter rim. No emissive or near-white boards behind either end.
9. Outline for lofted shots (Balanced): inverted-hull back faces, 1.08x, black. Low relies on size + trail.
10. Delivery camera: narrower FOV, pitch in the middle third, no shake until after the shot (see section 0).
11. Antialiasing: Balanced keeps MSAA; Low off is fine because the ball is bigger.

Check: probe meets px targets on Low; greyscale phone-landscape mid-delivery shot, ball is the brightest (or most
separated) small spot; brightness ratio (L_ball+0.05)/(L_bg+0.05) at least 3 against pitch and sightscreen; 10 Low
deliveries at full speed where each pitching point can be told; 4x probe fps within 1 fps of before.

## 2. Colour, contrast and grading
1. Colour spaces: renderer.outputColorSpace = SRGBColorSpace; colour/albedo textures SRGBColorSpace; normal,
   roughness, AO NoColorSpace. Check every loader path including canvas textures.
2. Tone mapping: compare NeutralToneMapping, AgXToneMapping, ACESFilmicToneMapping (ACES shifts greens to yellow,
   darkens). Start Neutral at exposure 1.0; retune lights after switching.
3. Daytime rig: one directional sun, warm white (~#fff4e5), elevation 45-55 deg, from the side of the pitch; one
   HemisphereLight (light blue sky, green-brown ground). No point lights.
4. Value hierarchy: brightest = ball and crease lines; mid = pitch and players; rich mid-dark = outfield; darkest and
   least saturated = stands, crowd, roof.
5. Light fog only for far stands (from ~250 m). Never on the field.
6. No post-processing on Low. Balanced: optional single combined pass (slight contrast/saturation, soft vignette)
   only within budget.
Check: six shots before/after; grass green (not yellow or neon), kits keep colours, sky not white; greyscale shot
separates pitch, grass, stands and ball.

## 3. Pitch
Laws: 20.12 m between bowling creases, 3.05 m wide. Bowling crease 2.64 m. Popping crease 1.22 m in front, at least
1.83 m each side of middle (popping to popping 17.68 m). Return creases 1.32 m either side of middle stump, back at
least 2.44 m. Stumps 71.1 cm, wicket 22.86 cm. Lines ~5 cm.
1. Generated pitch texture at load (canvas 2048x320 Balanced, 1024x160 Low): straw-brown mid-tone ~#b9a37a-#c4ae84,
   faint green at the edges, not near-white; blotches +/-6 %; faint Voronoi cracks 10-15 % darker; slightly lower
   roughness down the middle.
2. Wear: bowlers' footmarks around the popping crease, batters' guard marks, rough outside off stump 1-2 m in front of
   the popping crease. Optional worn layer uniform between innings.
3. Crease lines as thin quads in one merged mesh, off-white #f0f0ea, not emissive, polygonOffset.
4. Edge blend into grass over ~15 cm; the square slightly lighter, finer-mown grass.
5. Balanced only: CC0 dry-soil normal map (Poly Haven / ambientCG) at 1K, strength 0.3-0.5.
Check: crisp creases, visible footmarks, no flicker; popping to popping 17.68 m; with the red ball, the pitch clearly
darker or lighter than the ball in greyscale.

## 4. Ground and outfield
1. One CC0 grass albedo at 1K, tiled small; anisotropy min(4, max); mipmaps.
2. Kill tiling: large-scale variation noise (+/-5-8 % brightness, slight hue). Balanced may try three-hex-tiling
   (check licence).
3. Mowing stripes in shader: straight, parallel to the pitch, ~2.5-3 m, +/-8-12 % brightness, view-dependent
   (brightness = mix(dark, light, step(0, dir * dot(viewDirXZ, pitchAxis)))), fwidth edges, less contrast with
   distance. Start ~#5c8a3c / #4b7632.
4. 30-yard circle (27.43 m) as a thin dashed white ring in the same shader.
5. Wear: browner patches at run-ups and fielder spots.
6. Stand shadow on the outfield (Balanced): baked once at load; Low skips.
7. Boundary rope: TubeGeometry, radius 6-8 cm, 6 radial segments, one draw call.
8. No 3D grass blades on phones.
Check: stripes, no tile grid; turning the camera 180 deg swaps light/dark; ground = 1 draw + 1 rope.

## 5. Stadium
1. Stands as a few merged meshes (stepped profile swept around the oval), 4-8 segments, one material + small atlas.
2. Baked light without Blender: AO into vertex colours at load. Colab Blender bake as fallback.
3. Crowd: Low = painted onto seat surfaces (0 extra draws); Balanced = billboard atlas of the CC0 characters,
   3,000-6,000 instanced quads, tint/phase, bob + cheer uniform, one draw call. Darker and less saturated than the field.
4. Roof: simple canopy, thin edge, dark underside, merged.
5. Sightscreens: two, on the pitch line, plain matte (white for the red ball), no ads, never lit.
6. Boundary boards: one merged ring, made-up brands, mid-tone, not white, not emissive; plain/dark in front of each
   sightscreen.
7. Floodlights: 4-6 pylons merged; heads grey by day.
8. Sky: Low gradient dome + a few cloud sprites; Balanced Sky shader or 1K CC0 HDRI matching the sun.
9. Shadows: one tight directional shadow (~40x40 m) on Balanced, 1024; Low blob shadows.
Check: full-stadium read; stands + crowd + boards + lights + sky under ~15 draws; 4x fps holds; stadium texture
memory under ~4 MB on Low.

## Build order (one commit each)
1. Ball: px probe, render scale + screen-space minimum, unlit material.
2. Ball: trail ribbon, velocity stretch, ground shadow, bounce puff.
3. Colour spaces audit + tone-mapping comparison + light rig.
4. Sightscreens and backdrop fix + ball contrast check.
5. Pitch: generated texture, crease quads, wear, edge blend.
6. Outfield: grass, variation, mowing-stripe shader, 30-yard circle, rope.
7. Stadium: merged stands with vertex-colour AO, roof, sightscreens, boards, pylons, sky.
8. Crowd: Low painted texture, Balanced billboard atlas.
9. Balanced extras: normal detail, baked stand shadow, lofted-ball outline, HDRI.
After each: 6 shots + fps in docs/GRAPHICS_V2.md; merge only if better and fast on Low.

## Sources
- Free TV Australia OP-35 (camera positions, lux): https://www.freetv.com.au/wp-content/uploads/2019/08/OP-35-Outside-broadcast-requirements-for-cricket-Issue-4-January-2015.pdf
- Adie et al. 2017, pink ball visibility: https://pmc.ncbi.nlm.nih.gov/articles/PMC5714085
- ESPNcricinfo, Make the ads fade to black: https://espncricinfo.com/story/make-the-ads-fade-to-black-866283
- Sight screen: https://en.wikipedia.org/wiki/Sight_screen
- Creases and pitch: https://en.wikipedia.org/wiki/Crease_(cricket), https://en.wikipedia.org/wiki/Cricket_pitch
- Mowing stripes: https://turf.umn.edu/light-reflection-and-mowing-patterns
- three.js tone mapping overview: https://discourse.threejs.org/t/tone-mapping-overview/75204
- three.js mobile practices: https://discourse.threejs.org/t/what-are-your-best-practices-for-keeping-three-js-scenes-performant-on-mobile-devices/95775
- One-draw-call crowd: https://discourse.threejs.org/t/one-draw-call-massive-crowd-performance-engineering-in-three-js/89928
- Mobile crowd (Space Ape): https://medium.com/spaceapetech/crowd-rendering-on-mobile-with-unity-b14745126a2a
- Trails: https://discourse.threejs.org/t/how-would-you-implement-bullet-trails/67644
- three-hex-tiling: https://discourse.threejs.org/t/three-hex-tiling-infinite-non-repeating-seamless-texture-tiling-for-three-js/58251
- ProgressiveLightMap: https://threejs.org/docs/pages/ProgressiveLightMap.html
- Sky shader: https://github.com/mrdoob/three.js/blob/dev/examples/jsm/objects/Sky.js
- Poly Haven licence (CC0): https://polyhaven.com/license
- ambientCG (CC0): https://ambientcg.com
