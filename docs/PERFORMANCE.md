# Pass 8 phone speed

## Baseline before edits (2d66fdc)

Chrome headless on the existing Vite server, Quick match, default automatic deliveries with no swing input, touch 390 x 844 DPR 3, Auto Performance. CDP 4x CPU throttle after match entry, 1.3 s warm-up, V8 sampling profiler around a 20 s page timer. 81 Stadium.draw calls in 20.17 s or **4.02 fps**. Consecutive four-second windows gave 3.25, 3.00, 4.50, 4.75 and 4.50 fps. A run-up draw submitted 128 calls and 501,178 triangles.

| Chrome function | Baseline sampled self ms/draw |
| --- | ---: |
| React exports.jsxDEV | 64.71 |
| (program), unattributed | 12.15 |
| updateWorldMatrix | 9.47 |
| multiplyMatrices | 8.35 |
| setProgram | 5.46 |
| updateMatrixWorld | 5.30 |
| setFromRotationMatrix | 4.92 |
| projectObject | 3.61 |
| ReactElement | 3.33 |
| refreshUniformsCommon | 2.56 |
| uniformMatrix4fv | 2.50 |
| renderBufferDirect | 2.38 |
| moveFielder | 2.34 |

Summed CDP timeDeltas by leaf function and source location divided by measured draws. Excluded the first delta (8.33 s profiler startup). The profiler brackets the timer so includes some extra work at both edges. Sampling under throttle includes scheduling delays and cannot measure GPU time. App accounted for 56.93 ms/draw directly in development JSX creation. That cost is specific to development builds. Raw local evidence in test-results/hq/pass8/before.cpuprofile and before.json (the latter includes startup in the program bucket).

## HUD and scene traversal

The same 20 s probe recorded **7.53 fps** over 153 draws (6.50, 7.75, 7.25, 7.75, 8.75). JSX creation fell to 16.78 ms/draw, updateWorldMatrix to 4.56 and multiplyMatrices to 4.61. Run-up still submitted 128 to 134 calls. See local culled.cpuprofile and culled.json. This intermediate run preceded a correction to invalidate memoized controls when mutable input values change.

The scoreboard and controls now reuse unchanged views. Phone Performance updates quiet manual HUD states every 400 ms, with immediate phase, stage and run availability changes. Delivery and flight keep the 80 ms cadence. Input, timing cursor, physics and replay stay on the simulation loop. Phone fielders outside a padded current-camera frustum skip posing and scene traversal unless carrying the ball. Static stadium batches keep their local matrices.

## Coarse-pointer Performance

Auto on touch and explicit Performance with a coarse pointer use the phone path. Balanced, Ultra and the inspection camera retain the existing LODs. Phone caps draws at 30 Hz and keeps the 120 Hz physics step, 250 ms catch-up clamp, input polling and scoring. The existing camera workload controller can cap lower. The phone pressure counter rises by two above 41 ms per draw and falls by one below 36 ms. At 24 it hides the 180-seat crowd and halves secondary animation sampling again. At four it restores normal phone detail. Wall time drives this independently of game slow motion.

The shell uses one vertex-coloured batch without individual seats or fine steelwork. The pitch and turf retain textures. The phone skin uses the long-shot index buffer and a single lit vertex-colour material per character. This loses cloth, facial and helmet detail even close up. Stumps and bails use two instanced draws. Bone-only branches skip render-list traversal but still animate. No sun map or composer runs on Performance. Outfielders beyond 12 m update poses every second or fourth draw while positions follow play. Ball carriers bypass the skip. Secondary gaze, foot locking, applause density and idle umpire sampling are reduced. Reused guard poses keep both hand sockets and bat together. Active shots, live tracking and the delivery action keep their solves. Quiet HUD updates are less frequent, with stage changes and the timing cursor still following play.

| 4x profile | Draws | Overall fps | Consecutive 4 s windows (fps) | Peak calls | Peak triangles |
| --- | ---: | ---: | --- | ---: | ---: |
| Baseline | 81 | 4.02 | 3.25 / 3 / 4.5 / 4.75 / 4.5 | 137 | 503,450 |
| HUD and culling | 153 | 7.53 | 6.5 / 7.75 / 7.25 / 7.75 / 8.75 | 137 | 503,424 |
| Phone materials and animation cadence | 240 | 11.89 | 9 / 10.25 / 12 / 13.25 / 15.25 | 41 | 115,966 |
| Pose reuse | 264 | 13.16 | 10.5 / 7.25 / 13.75 / 18.25 / 16 | 41 | 115,966 |
| With instanced wickets and bone culling | 346 | 17.22 | 13.75 / 15.5 / 17.5 / 22 / 17.5 | 33 | 115,966 |

[Profile summaries](hq/pass8-profiles.json) include stage counts, sample counts and the top 50 locations per run. The final 12,818 samples put JSX at 6.32 ms/draw, unattributed program time at 5.83, matrix multiplication at 2.66, updateMatrixWorld at 2.00, updateWorldMatrix at 1.97, rotation conversion at 1.44, setProgram at 1.23 and projectObject at 0.73. Windows count draw starts, so a draw after 20 s but before the timer fires contributes only to the overall rate. These are successive runs on a loaded laptop with different stage mixes. The changes together reduced work, but the timings cannot isolate each change. **The 30 fps target and 20 fps minimum remain unmet.** No physical phone or human camera validation was performed.

# Pass 7 performance and camera audit

## Laptop measurements

| Tier | Lobby draws in 6 s, before → after | Inspection frames in 24 s, before → after | Change | Triangles before → after | Calls after |
| --- | ---: | ---: | ---: | ---: | ---: |
| Performance | 189 → 1 | 1,342 → 1,387 | +3.35% | 424,896 → 415,909 | 155 |
| Balanced | 149 → 1 | 1,026 → 1,123 | +9.45% | 647,160 → 608,948 | 196 |
| Ultra | 90 → 2 | 606 → 779 | +28.55% | 773,693 → 727,691 | 203 |

The [raw log](hq/pass7-paired.log) records Chrome on this laptop, 1280 by 720, daylight, fixed scale 0.7 and the broadcast inspection camera at [0, 7.5, -34] looking at [0, 0.8, 9]. Each tier ran pass 6 (`92f1dc0`), candidate, candidate, pass 6, one page at a time. Each page sampled lobby draw calls for three seconds after a 1.8-second settling delay, then warmed the inspection camera for three seconds and recorded four three-second windows. A late resize or initial draw can land in the idle window. The timing loop counts animation frame intervals. Both inspection paths draw every frame and force shadow updates. The normal lobby draws on change. Timing is sensitive to laptop load, thermal state and display refresh. This test does not measure real match throughput, pose inference, power or GPU execution time.

To repeat on the existing Vite server at port 45173, run in PowerShell

```powershell
$env:HQ_WINDOWS='4'
$env:HQ_BENCH_DIR='test-results/hq/pass7/repeat'
node tools/hq_bench.mjs pass6 candidate candidate pass6
```

## Where the work went

* The lobby used to run the match loop, snapshot the engine and redraw animated players and stands at display rate. Lobby and setup now draw once on entry and on backdrop changes such as resize, handedness or quality. A lightweight visible frame callback checks for changes. Results animate at 15 fps for the jacket handover. Connected camera setup caps stadium draws at 8 fps. Hiding the page cancels the loop, pauses play and releases capture. Returning resets elapsed time and requires explicit camera reconnection.
* React used to construct a throwaway game and initial snapshot on every HUD render. Both initialize once. Full physics initializes at match start. The loop skips menu physics, replay capture and gamepad scanning. Physics timing arrays and percentile sorting run only with `?physdiag=1`. Active play keeps the fixed 1/120-second simulation step and the 250 ms frame clamp. The optional 30 fps battery saver gates draws independently of input and simulation.
* High DPI multiplies pixel work in both dimensions. The current tier limits are below. Auto chooses Performance on coarse pointers and Balanced on other devices. Explicit saved settings and the graphics URL override take precedence. Sustained overruns lower scale in 0.05 steps. Recovery waits for headroom and backs off after a failed increase. The camera workload controller can reduce resolution further, turn off spectators or shadows, and cap rendering at 24 fps.

| Tier | DPR cap | Adaptive scale | Sun map and live refresh | Crowd before frustum culling |
| --- | ---: | ---: | --- | ---: |
| Performance | 1 | 0.60 to 1, starts at 0.85 | Off | 750 |
| Balanced | 1.25 | 0.60 to 1 | 1024 squared, about 20 Hz | 3,500 |
| Ultra | 1.5 | 0.70 to 1 | 2048 squared, about 30 Hz | 36% of seats |

* Camera cuts that change the shadow box refresh it immediately. Ultra previously allocated 4096 squared shadows. Reducing seat counts cuts vertex animation texture fetches and per-camera seat filtering while retaining the existing instancing and distance meshes. Performance and camera play bypass the postprocessing composer. Balanced uses medium SMAA. Ultra keeps high SMAA and half-resolution ambient occlusion, dropping the additional 4x multisample buffer. These choices trade spectator density, shadow sharpness and edge quality for less work.
* The [asset audit](../tools/hq_audit.py) checks KTX2 headers and complete mip counts on all 66 surface textures across the seven HQ GLBs. The grass shader reuses the packed normal map for blade luminance, changing the fine colour treatment. The renderer still needs the HDR environment, generated data textures, VAT and render targets. Compressed file bytes cannot predict resident GPU memory.

## Camera ownership

The game creates the preview only in camera setup and camera play. Enable and Reconnect dynamically load `packages/motion/free.ts`. Its start method owns the video-only media request, attachment, playback, pose engine and frame callbacks. Manual begin, navigation out of camera mode, control changes, completion, hide and unmount invalidate outstanding requests. A late grant stops every track. The separate Motion Lab creates a controller and enumerates devices on its own page. Only its Start button calls `packages/motion/index.ts`, the second media request and playback site. Both controllers release tracks, pause and detach video, and close inference on hide or stop. The pose engine runs MediaPipe in a worker or local fallback after capture starts. The phone bat link carries motion samples without opening a camera.

The camera browser test instruments Chromium fake media, checks manual play over three deliveries, then tests lobby, settings, hidden tab and page hide exits. Unit tests mock capture and inference to check late grants and cleanup. A downloaded offline model does not imply a running camera. Human webcam accuracy and permission behaviour on physical phones still need validation.

## Portrait and memory

[Setup](hq/pass7-phone-setup.png), [ready](hq/pass7-phone-ready.png) and [delivery result](hq/pass7-phone-play.png) show the final 390 by 844 viewport. Chrome emulated touch, DPR 3 and 4x CPU throttling. The initial two-column selectors clipped text and the timing panel covered the result. Portrait now uses wide selectors and places the result alongside the bowler controls. All six default batting controls had visible, unobstructed centres and measured at least 56 CSS pixels in each dimension. The test tapped the joystick, Loft and pitch, checked the delivery started, counted zero draws during simulated hide and resumed play.

| Stage | JS heap used after GC (MiB) | Backing storage (MiB) | Three geometries / textures | Drawing buffer |
| --- | ---: | ---: | ---: | --- |
| Lobby | 18.5 | 299.8 | 45 / 63 | 390 by 844 |
| Setup | 19.6 | 299.8 | 45 / 63 | 390 by 844 |
| Ready | 27.9 | 316.1 | 54 / 78 | 234 by 506 |
| After delivery | 30.1 | 316.1 | 59 / 79 | 234 by 506 |

The [test logs](hq/pass7-verification.json) include both runs. The four-second play samples measured **3.34 and 3.84 draws/s** with battery saver enabled. Performance reached the 0.60 scale floor and remained slow under this throttle. A 30 fps cap cannot guarantee 30 fps. These are short development-server probes on a throttled laptop. Chrome's backing storage includes external buffers. Neither that counter nor the JS heap measures total device RAM or GPU bytes. No long-session leak, battery, thermal or physical-phone test was performed.

## Offline and checks

The generated worker still hashes the built assets, reloads them on installation, replaces previous game caches and matches versioned requests by pathname. The dynamic camera chunk, worker, lite model and vision WASM remain available offline. Excluding ten unused stadium source PNGs removes 12,084,655 bytes from the install list. The sources remain in the asset inventory. The offline tests exercise generated worker handlers with a simulated cache and offline network.

The full two-worker Vitest run passed 977 tests with nine skipped. The Python asset suite passed 11. The three standalone graphics-budget samples recorded 182, 223 and 230 calls at adaptive scales 0.8, 0.9 and 0.9. These samples are separate from the fixed-scale table above. Clearance, grip, camera and portrait specs passed sequentially on the existing server. The largest sampled socket error was 0.759 mm. Vite still warns about large game and physics chunks.

# Pass 9 streaming and start-up (Claude)

Measured with `node tools/phone_probe.mjs "http://127.0.0.1:4173/?probe=1"` on the **production build** (`npm run build`, `vite preview`), real GPU (ANGLE D3D11 on the Intel UHD, not SwiftShader), 390 x 844 touch, DPR 3, 4x CPU throttle. Earlier pass 8 figures came from the Vite dev server (development JSX cost) with SwiftShader in the Playwright config, so they understate a phone build. Runs on this loaded laptop vary by several seconds; figures are single runs.

| Production, 4x throttle | Before pass 9 | After pass 9 |
| --- | ---: | ---: |
| Lobby interactive (Quick match) | 26.1 to 28.9 s | **4.1 s** |
| Start button ready (stadium and players loaded, shaders compiled) | about 26 to 29 s (same gate) | 22.4 to 28.6 s |
| Main-thread time inside the first draws (CPU profile, dev server) | 12.8 s, 9.2 s of it blocking shader links | 5.5 s, 2.3 s blocking |
| Gameplay draws/s (12 s window) | 19.2 (worst second 9) | 17.3 to 20.8 (worst second 8 to 13) |

Changes:

* The lobby no longer waits for the 3D world. Quick match opens setup straight away; only the start button waits (labelled "Preparing the stadium…").
* Shaders compile with `renderer.compileAsync` before the world is shown, so the driver links programs in parallel instead of freezing the first draw. The profile showed 34 to 36 programs and `onFirstUse` as the largest single cost.
* The crowd (crowd.glb, seats, VAT) streams in 1.2 s after the match world is ready and attaches to the LOD system through `setCrowd`; play never waits for it. Player LODs and the phone path still install before the first draw so phones do not compile and then discard the full materials.

Not done: the phone flat material and shadow variants still link on first draw (about 2.3 s main-thread under throttle); runtime meshopt simplification of player LODs (about 2 s throttled) could move offline into the GLBs; a phone texture tier; GPU-resource disposal when leaving a match (the game keeps one world for the session). The 30 fps / 20 fps-minimum phone target is still unmet in this emulation and needs a real phone to judge.

## Speed round, 23 December 2026 (`checkpoint-3.10`)
Measured on the Intel HD 6000 laptop. "Phone" is a phone-sized page in Chrome on that laptop, slowed down four times. **No
real phone has been measured.** "Before" is the version on the website that night (`d69833c`).

**First visit, phone page, 10 Mbit/s:** 32.3 MB and 35 s before; 21.9 MB and 24 s now. Performance loads a 5 MB stadium
without the single seats (`tools/slim_stadium.mjs`), and the offline copy keeps the files a first visit already fetched. The
part everybody must download went from 36.1 to 20.8 MB.

**Phone page in play, finished builds, settled at 30 pictures a second, taken in turns, laptop otherwise idle:**

| | Before (4 runs) | Now (4 runs) |
|---|---|---|
| Pictures a second | 29.1-29.7 | 28.9-29.6 |
| 95 % of the gaps are under | 36.0-36.6 ms | 40.8-46.0 ms |
| Work for one picture (median) | 13.7-14.8 ms | 16.0-17.7 ms |
| Picture size | 759-844 pixels wide | 1266-1350 pixels wide |

So practically the same frame rate at about 2.6 times the pixels, with slightly less even gaps. Without the slow-down the page now
draws up to 60 pictures a second; the version before stopped at 30. On the development server six runs in turns gave 404
pictures (before) and 420 (now) in 14 s.

**A computer on Performance** now draws the way phones do: the same players, crowd, turf and shadows, each in one call.

| | Before (3 runs) | Now (3 runs) |
|---|---|---|
| Draw calls | 135 | 39 |
| Triangles | 465,000 | 215,000 |
| Work for one picture (median) | 8.6-10.3 ms | 5.7-6.8 ms |

Webcam play on Auto uses this setting too; the body tracking then runs about twice as often ([numbers](CAMERA_SWING.md)).

The first four, six or wicket of a session no longer stops a slow phone for up to 95 ms: the big screen's letters are
prepared while the game loads.

### After the movement round (`checkpoint-4`)

Finished builds, four alternating runs each, 4x CPU slowdown, phone-size window, Performance, 14 s of play. This is a slowed-down laptop, not a real phone.

| Build | Frames a second | Middle frame gap | Slowest 5% of gaps start at | Script work, middle | Draws | Picture drawn |
| --- | --- | --- | --- | --- | ---: | --- |
| `checkpoint-4` | 29.4 / 29.7 / 29.6 / 29.4 | 33.4 ms | 41.2 to 43.7 ms | 15.8 to 17.2 ms | 40 | 1266 to 1434 px wide |
| Live site (`d69833c`) | 29.6 / 29.4 / 29.4 / 29.1 | 33.3 ms | 36.7 to 41.4 ms | 14.2 to 15.3 ms | 34 | 759 to 801 px wide |

The rate is the same: under this slow-down both settle at 30 a second. The slowest frames are about 4 ms longer than on the live site, at roughly three times the pixels.

### After the look and speed round (23 December 2026)

"Before" is `9da0684`, "now" the finished build of this round. Phone-size window (844 x 390, sharpness 2), Performance setting, this
laptop. **No real phone was measured.**

**The same frames, drawn by both builds** (`tools/drawcost.mjs`: a spell of play is recorded once and drawn again by each build, in
turns; every frame keeps its best time):

| Milliseconds for one frame | Before | Now |
| --- | ---: | ---: |
| Whole frame, waiting for the graphics chip (`WAIT=1`): mean / slowest 5 % from | 21.0 / 25.2 | 16.3 / 19.3 |
| Processor only: mean / slowest 5 % from | 8.0 / 11.5 | 5.4 / 7.7 |
| Balanced on the same window, whole frame: mean | 42.8 | 38.7 |
| Balanced on a computer (1280 x 720), whole frame: mean | 40.0 | 38.4 |

**Real play** (`tools/playprobe.mjs`, two runs each in turns, 10 s):

| Processor slowed down | Frames a second, before | Now | Script work, middle, before | Now |
| --- | --- | --- | --- | --- |
| 2 times | 48.9 / 48.4 | 56.9 / 56.9 | 14.1 / 14.1 ms | 9.1 / 7.4 ms |
| 4 times | 32.0 / 32.5 | 32.0 / 31.8 | 16.7 / 15.2 ms | 11.9 / 11.3 ms |

At 4 times both builds stay at the steady 30 a phone is held to (`PhoneRate`), so the gain there is room to spare, not more pictures.
One frame went from 40 draws and 219,000 triangles to 34 and 147,000.

What did it:

- **Only what is in view is sent to the chip** (`render/ring.ts`). The stands and 21,000 spectators are kept in order round the ground, twice
  over, so the arc in view is one run and still one draw. About 2.4 ms.
- **The sky is painted last**, only where nothing hides it (`render/lateSky.ts`; on every setting since the next round). About 0.9 ms.
- **Grass without reflections** on Performance (`phoneTurf`). A formula fitted to the full material gives back the light they added; the mean
  colour differs by less than .001. About 0.75 ms.
- **Bones that did not move are not worked out again** (`render/stillBones.ts`), and nothing is uploaded for a player standing still.
- **All players share their materials** (`Coats` in `render/onePiece.ts`); a bat is one draw; the ball in the bowler's hand has 800 triangles, not 6,500.

Tried and left out, no gain on this laptop: drawing the players before the grass, and simpler shaders for the pitch and the crowd.

### After the television ground (23 December 2026)

Row 15 of the plan added the roof's shadow, ribbons, lit rooms, shine on the players and clouds. Three finished builds in turns: `9da0684`,
the look and speed round above, and this one. Same laptop and method. **No real phone was measured.**

| Milliseconds for one frame | `9da0684` | Look and speed round | Now |
| --- | ---: | ---: | ---: |
| Performance, phone window, whole frame: mean / slowest 5 % from | 22.1 / 26.1 | 17.1 / 22.0 | 18.4 / 23.6 |
| Performance, phone window, processor only: mean / slowest 5 % from | 8.9 / 15.3 | 6.8 / 12.0 | 5.8 / 9.7 |
| Balanced on a computer, whole frame: mean / slowest 5 % from | 42.2 / 48.1 | 39.2 / 45.4 | 39.2 / 45.8 |

Real play, Performance, processor slowed down 2 times, two runs of 8 s each: 53.1 / 49.8 frames a second on `9da0684`, 57.5 / 56.1 now.

The new picture costs the graphics chip about 1.2 ms a frame on Performance, a quarter of what the round before had saved. The roof's shadow is drawn once,
while the game loads; the ribbon is one draw.
