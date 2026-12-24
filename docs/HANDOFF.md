# Resume context

## The look of the big games · 24 December 2026 · feature/premium-graphics

Tags `checkpoint-6.0` on. The owner asked for the level of Cricket 26 and Dream Cricket: "this looks like children game". Judge every round beside
their published screenshots, by numbers where possible (mean colour, spread, brightness), on the phone setting first. What made the difference:

- **Colours, measured** (6.0, 6.1): kits in one dark dye with invented sponsors (`render/teamKit.ts`), a pale even pitch (185, 170, 133 on the
  screen), used strips beside it (`surfaceDetail.ts`), stands half as bright as before and dark towards the back of each tier
  (`render/crowdPeople.ts`), white floodlights instead of blue ones, a strong sun with little fill. Screen furniture in dark navy and brass.
- **Tailoring** (6.1, `render/kitFit.ts`, done once at load): `takeIn` only 5 % at the waist, `straightLegs` (trousers fall straight and break over
  the boot), `carriage` (longer neck, sloping shoulders; `faces.ts` takes `NECK_LIFT` off again because faces are painted by place).
- **Hands** (6.1): fingers bend about x, only thumbs about z (`rig.ts`). Every closed hand used to fan out sideways.
- **Standing** (6.1): feet 27 cm apart, forearms hanging (`close=`, `hang=` in `tools/retarget_bvh.mjs`).
- **Match ground** (6.1): an LED wall that shows one sponsor at a time and FOUR, SIX, WICKET (`render/boards.ts`), printed stumps
  (`render/stumps.ts`, wood with a red ball).

- **Speed** (6.2): phone setting 11.9 → 9.4 ms a picture on the owner's laptop (graphics chip only). The pitch is painted once into a picture by its own
  shader (`render/phonePitch.ts`, 1.7 → 0.5 ms); the crowd has a matt material and no empty quads over people who sit (2.5 → 1.5 ms). Phones start at
  1.7 pixels per CSS pixel instead of 1.5 for it.
- **Television** (6.2): sponsor cushions along the rope (`render/ropeCushion.ts`; the file's rope is left out), a sweep into and out of replays
  (`.tv-wipe`, `WIPE_COVERS` in main.tsx: the cut falls while it covers the screen), a title card at the start of a match, girders under the roof.

- **Cricket put right** (6.3): the owner saw that the batter held the bat wrongly, "and there are so many things like that". Every situation was filmed
  moment by moment (`tools/film/play.mjs` finds one in a real match and draws its recorded frames) and looked at as a cricketer would:
  - *The hold* (`battingGrip.ts`): both hands were on the handle the wrong way round, thumbs to its top, and the wrists folded by up to 170 degrees.
    `bakedTopGrip` still reads the bat out of the recorded strokes; `gripFrame` then sets the hands as batters do (Vs in line). What the recording leaves
    open (elbows, slant, roll of the bat in the finish) is solved once by `tools/arm_style.mjs` into `render/armStyle.json`. `rollArm` in `rig.ts` turns
    solved arms the way elbows bend. `tools/film/wrists.mjs` prints the bend of both wrists: keep them under about 70 degrees.
  - *Contact*: for a higher ball the body comes up (`riseWith`, `STANDS` in `meetBall.ts`), not only the arms.
  - *The bowler* steps through and runs it off (`render/runOff.ts`). *Run-outs and stumpings*: hands to the bails (`render/whipBails.ts`).
    *Catches*: `comesDown`, `under`, `runsFacing` in `render/fieldAim.ts`. *LBW*: `render/padUp.ts`. After "bowled" the ball goes on (`runOn`, packages/cricket).
- **Kit and heads of real players** (6.4): what still said "toy" was clothing. Everything is done to the wardrobe while loading (`stadium.ts` loadModels), in
  this order: `untuck` (the shirt hangs over the trousers, `HEM`), `shorten` (sleeves end above the elbow, `SLEEVE`), `matchHelmet` (round dome, neck guard,
  grille arms), `plainBuckles`, `barber` (short back and sides), `headgear` (parts of cap and hat), then the tailor and the fittings, then `sewCollar`
  and `offArm` (sleeves stand off the arm). Printed things are painted by place, never by picture: `kitCrest` in `teamKit.ts`, `HELMET_GLSL`, `CAP_GLSL`.
  The fabric's picture has the markings of whites; dyed kit leaves them out (`kitWeave`). The colours of a face sit where `FACE` in `faces.ts` says, read from
  the modelled heads: they used to be 12 mm too high. Parts of the helmet that share the pad straps' material rise with the neck (`carriage`).
  `tests/kitTailoring.test.ts` dresses the real files and measures all this. Pictures: `tools/film/men.mjs` (anyone, any side, any light).
- **An evening match** (6.3): `?tod=dusk`, the third time of day (`matchTime.ts`, `SUNSET` in `stadiumLighting.ts`, sky from `tools/dusk_sky.mjs`).

When the front page's look changes, run `node tools/lobby_poster.mjs` (dev server on) and put the new size and fingerprint in `assets/manifest.json`.

## People, not toys · 24 December 2026 · feature/premium-graphics

Tags `checkpoint-5.7` to `checkpoint-5.17`, one subject each. The owner asked: players look like toys, the batter who is out raises his
hand, the celebration, the blurred background, and "more like this". What did it:

- **Movement recorded from people** (5.13, 5.14): `tools/retarget_bvh.mjs` puts recordings of the Carnegie Mellon database on the skeleton,
  `tools/match_moves.sh <folder with the BVH files>` rebuilds `public/assets/anim/match_moves.json`. Standing, walking, jogging, running, five
  celebrations, a sad walk. The strides' metres it prints belong in `render/gait.ts`. Look at a recording before using it: some have knees that snap.
- **Bodies** (5.13, 5.14): heads 5 % (not 16 %) over the model, `refit` in `render/kitFit.ts` (neckline, collar, chest, hips), shoulders that
  drop where arms hang, soft shade of limbs on each other (`render/bodyShade.ts`), shallower folds, navy trousers.
- **Bat meets ball** (5.15): `render/meetBall.ts`. The match decides contact 1.1 m in front of the stumps' crease; the stroke used to be drawn where
  he stood, a metre from the ball. Drawing only. `tests/e2e/batMeetsBall.spec.ts` measures every stroke for both hands (3 to 6 cm).
- **Fielders finish** (5.16): a diver gets up before he throws, a catcher draws the ball in. Haze towards the sun is a third of what it was.
- **Camera and screen** (5.14, 5.17): the close batting camera is the default; it looks over a keeper who stands up. Buttons leave the picture
  during cutaways and after the ball.
- No blur anywhere: `render/farBlur.ts` is gone on purpose.

To look: `tools/film/` (dev server on 45173): `stroke.mjs`, `fielding.mjs`, `live.mjs` film real balls moment by moment; `rigstrip.mjs` draws the
skeleton in two seconds without a graphics card. Never run two Chromes at once here, nor anything heavy beside the browser tests: a test
that waits for a ball then fails for want of time.
Speed on the owner's laptop, phone setting: 10.4 ms a picture before, 11.5 ms now (the close camera). Nothing has run on a real phone yet.

## Television ground · 23 December 2026 · feature/premium-graphics

Roof, ribbons, lit rooms, crowd in team colours, shine on the players, clouds, score bar: [row 15](PRODUCTION_PLAN.md#a-television-ground-row-15).
The stands' details are written once in `render/standDetail.ts` and used twice: by the phone's single stadium mesh (`render/phoneLods.ts`)
and by the stadium's own materials. The tone curve takes about 4 % off dark colours: a material without reflections must add it back
(see `render/onePiece.ts`), or navy turns royal blue.

## Look and speed round · 23 December 2026 · feature/premium-graphics

Colours, icons and ball redrawn; less work for every frame. See [row 14](PRODUCTION_PLAN.md#a-calmer-look-and-faster-frames-row-14) and the last
part of [PERFORMANCE.md](PERFORMANCE.md). To measure speed use `tools/drawcost.mjs` on two finished builds; `playprobe` is noisier.
To look: `tools/lookshots.mjs`. `apps/motion-lab` (a test page) still has the old colours. Next: a real phone.

## Night of 23 December 2026 · feature/premium-graphics

Start with [the owner's list](PRODUCTION_PLAN.md#the-owners-list-night-of-23-december-2026): one row per part, with its checkpoint tag
and state. Each part is one commit. Ready to try, not proven: webcam play ([CAMERA_SWING.md](CAMERA_SWING.md)) and the phone as a bat
([PHONE_LINK.md](PHONE_LINK.md)). Speed numbers and what still needs a real phone: [PERFORMANCE.md](PERFORMANCE.md).
The phone link's helper is `api/`. The website finds it only when the Azure workflow has `api_location: "api"`.
`python3 -I tests/test_assets.py` has 5 errors in this checkout: `assets/originals/athlete.blend` is not here.

## Merged game · 2026-12-22 · feature/premium-graphics

Camera batting (feature/camera-batting d02cd7a) and controls v3 with match length (a2c6439) are joined in 7fd4452. Continue
from here, not from the two older branches. Choices made in the merge: full body is the default movement, desktop Balanced
keeps its 0.8 minimum sharpness (`scaleFloor` in main.tsx), and the camera quality tiers apply to the match LODs.
Checks: type check, lint and build pass; Vitest 1,156 passed, 9 skipped; browser tests 16 of 18 in the full run, during which the
laptop slept for two minutes; the other two passed when run again.
Next: [the production plan](PRODUCTION_PLAN.md). It lists what is missing before release, in order.
Known and already live: publishing an update reloads the page during a match (`controllerchange` in main.tsx).

## Premium graphics · 2026-12-19 · feature/premium-graphics

Start with the [Phase 0 measurements](GRAPHICS_V2.md#premium-graphics--phase-0--2026-12-19).
Use Node 24.16.0, one Vitest worker and serial Chrome runs. The original ten Quaternius files were
restored locally from the pinned mirror. Manifest verification still needs the other ignored originals.
Use Blender only on Colab. The CPU smoke test succeeded and the VM stopped. The baseline GLBs are
in Git at 094bcbc. The shared player files are staged by tools/share_players.py from that commit.
Their production GPU and offline checks passed. See docs/graphics-v2/premium/shared/low.jsonl.
Phase 1 is done (shared maps, High phone setting). The owner rejected the Phase 2 sample batter and asked for everything to look
photorealistic. The [realistic rebuild](GRAPHICS_V2.md#premium-graphics--realistic-rebuild--2026-12-19) replaced it: light, turf, batter
(grip, stance, strokes, kit), all other players, crowd and the sun on the stands.
Speed is settled on the laptop: Low is not slower, High is equal on the median and 3 % lower on the mean, within noise.
OPEN: the owner's look at it, a real phone, and the pavilion and concrete, which now look plainest.
Sources: tools/colab/job_premium.py, job_squad.py, job_people.py, job_stadium_sun.py, job_turf.py; install with tools/install_premium.py and
tools/install_match.py. Solved cloth is cached on the VM by file hash.
Joined with main 845a17f on 2026-12-19: see [the merge notes](GRAPHICS_V2.md#joined-with-main-845a17f). render.yaml builds the website from main.
tools/colab/premium_bake.py is an unused earlier draft, left uncommitted. Nothing has run on a real phone yet.


Development is now direct Claude Code work, not the multi-agent queue. The queue is paused, the watchdog is not started by Start-Cricket.bat, and the dashboard/supervisor only dispatch agents when `CREASE_ENABLE_AGENTS=1`. Automation code, DB, logs and worktrees (automation/runs/) are preserved.

Read AGENTS.md, docs/BLUEPRINT.md, docs/CHECKLIST.md (live status), docs/TEST_REPORT.md (measured results), docs/HUMAN_TEST.md (pending human gate).

Rebuild characters: `blender --background --python-expr ...build_all.run_all(['animations','lod'])` (see tools/cricket/build_all.py). Runtime animation is procedural IK in apps/web/src/rig.ts and poses.ts; GLB clips in batter/bowler/fielder.glb are no longer used at runtime. Dev-only inspection: `window.__arena.debug` plus tools/shoot*.mjs and tools/perf*.mjs against `npm run dev` on port 45173.

Zero additional spending; no Colab sessions used. OS autostart stays disabled.

## Realistic players (2026-12-12, branch feature/players-v1) - LATEST
Sai's plan: docs/PLAYERS_PLAN_QUEUED.md. Done: step 1 checks (10ca7e2: tools/playershots.mjs, glbsizes.mjs,
render/boneAngles.ts), step 2 proportions + kit (d5b5cd1: render/proportions.ts, ~7.5 heads, wrists 6.3-7.2 cm,
Settings > Kit), step 3 grip (9cf0cdc: render/gripIk.ts CCDIKSolver bottom hand, tests/e2e/grip.spec.ts, 0.13 cm).
Step 4 decision: no free cricket mocap is licensed for a shipped game (CMU/cgspeed BVH is free incl. commercial but has
no cricket; Bandai Namco is NC-ND; AMASS research-only), so cricket strokes stay hand-keyed in tools/cricket/anim_bat.py
(baked on Colab by tools/colab/job_batclips.py); CMU only where a generic motion fits. Step 4 to do: stance feet 50 ->
40 cm (STANCE lz 0.30 / rz -0.20), trigger step, new Shot_cut and Shot_backdefend clips (engine shot types come with the
batting controls, docs/BAT_CONTROLS_QUEUED.md). Backlift already turns the blade toward second slip.
Then steps 5-8, then the batting controls (read Sai's Doc first: https://claude.ai/artifact/HwtGS6t77ZXxbkW21WFLzT).
Known probe flaw: playershots' backlift search reused one pose (strokes do animate: gripframes shows 59-66 cm toe travel).

## Physics V4 (2026-12-12, branch feature/physics-v4)
Sai's 8-step physics plan done (b6ba021 baseline .. c234237 step 8); docs/PHYSICS_V4_REPORT.md has the per-step numbers
and decisions. Measure: `node --experimental-transform-types --import ./tools/ts-resolve.mjs tools/physbaseline.ts 300`.
Next: Sai's realistic players plan (docs/PLAYERS_PLAN_QUEUED.md). Branches are local only (not pushed).

## Graphics V3 + sound + menu (2026-12-12, branch feature/graphics-v3)
Sai's graphics plan is done, one commit per step: 1 IBL (a3f8e40), 2 post chain (ccee8be), 3 shadows (1c1c82c), 4 baked
stadium light (20faced), 5 turf/pitch (73cdfcb), 6 characters (fc12276), 7 crowd VAT (1fdd745), 8 ball streak +
replay blur/DoF (fad478a), 9 sky (422addd), 10 adaptive scale + draw-call check (184600f). Then sound (0bc5e98) and menu /
scoreboard polish (3ae5cfb). Measure: `node tools/gfxbaseline.mjs <tag>` (dev server :45173, `?dscale=0` built in),
`npx playwright test tests/e2e/graphics-budget.spec.ts` (ultra < 300 calls). Colab: tools/colab/gfx.sh (GFX_SESSION=bake
GFX_GPU=L4 for Cycles); if its poller loses the connection, read /content/job.log and `colab download` /content/out by hand.
Next: bug + performance pass, then the physics plan (docs/PHYSICS_PLAN_QUEUED.md; Jolt is already in packages/cricket/jolt.ts).

## Session 2 state (2026-12-03)
All independently executable prototype items are done (see docs/CHECKLIST.md): perf merge, celebration/run/ball-in-hand, kit details, sky/floodlights, a11y roles, Quick match/Practice naming. Only human webcam acceptance (docs/HUMAN_TEST.md) remains, plus optional premium Blender/Colab work, crowd detail, catch/throw animations and a real-GPU p95 frame-time measurement.
Run e2e against a running dev server: `CRICKET_E2E_URL=http://127.0.0.1:45173 npx playwright test`. Debug views: tools/shoot6.mjs (window.__arena.debug incl. outcome/runT), tools/shoot7.mjs (desktop + landscape mobile).

Session 3: catch/throw/dismissal/finger-grip added (apps/web/src/poses.ts poseCatch/poseThrow/poseDismissed/poseFielderRun; rig.grip; stadium.ts updateFielding). Probes: tools/shoot8.mjs, shootgrip.mjs, playchase.mjs, playover.mjs (need `npx vite --host 127.0.0.1 --port 45173`).

Motion SDK V2 (2026-12-04): camera play uses packages/motion/free.ts (FreeMotionController) -> packages/bat-tracking (body frame, BatTracker, AutoCalibration, SwingIntent, batToWorld) -> engine batControl 'live' (packages/cricket/livebat.ts) and stadium setLiveBat/poseBatterLive. Legacy MotionController (stance pipeline) is kept for its tests only. URL knobs: ?delegate=cpu|gpu, ?budget=0, ?diag=0. Probes: tools/v2probe.mjs, tools/v2perf.mjs (need a y4m fake camera; never commit personal images).

## Stage 5 (Motion V3 + pitch indicator): implementation complete 2026-12-04, human gate open
Baseline tag `stage5-baseline`. Codex (gpt-6.2-sol, high, `-s workspace-write`) was used at the user's request for contract-written tests and two doc drafts. Every Codex diff was reviewed and stayed confined to its files.
Read docs/MOTION_V3.md first, then ROOT_TRACKING, FULL_BODY_RETARGETING, FOOT_LOCKING, PITCH_INDICATOR and PERFORMANCE_REPORT.
Body tracking: setting or `?body=off|balanced` (**default off**; Full body is beta because real-inference depth re-settles by up to 13 cm on a still body); FreeTracker option `body`. Dev globals: `window.__motion`, `window.__arena`.
Probes:
- `tools/makeavatarvideo.mjs <out.y4m>`: privacy-safe fake camera; never commit the video
- `tools/v3perf.mjs <y4m>` with `BODY=off|balanced`, against the HTTPS preview on :45174
- `tools/v3trace.mjs <y4m>`, against the dev server on :45173
- `tools/shootmarker.mjs`, against the dev server on :45173
Environment gotcha: OneDrive can turn synced files into cloud reparse points. Playwright then reports "No tests found" for `tests/e2e/game.spec.ts`. Fix: copy the file out and back in (identical bytes).
Next: the human test (HUMAN_TEST.md, Stage 5 section). Then tune the thresholds from real recordings: foot speed, depth noise, identity jump.

## Stages 5.1 / 5.2 (2026-12-04): implemented, human gate open
Baseline tag `stage5.1-baseline`. Read `docs/BOWLING_REFINEMENT.md`, `BATTING_REFINEMENT.md` and `BAT_CONTACT.md`.
Key knobs:
- `RUN_UPS` and `bowlingTimeline` (`packages/cricket/bowling.ts`)
- engine options `readablePace` and `runup`
- `BALL_GAP` (`main.tsx`)
- `MAX_SWEEP_GAP` (engine)
- bat filter beta in `BatTracker`
Probes:
- `tools/shootbowl.mjs` (bowler timeline, jumps)
- `tools/shootmarkercam.mjs <y4m>` (marker in camera play, desktop + phone)
Next:
- the human test
- tune the run-up, settle time and readable pace from real play
- Stage 5.3: root-depth stabilisation
- Stage 6: pose rate and latency, which bound fast-swing accuracy (about 1 in 10 outcomes differ from ground truth at 7 poses/s)

## Stages 5.3 / 6 (2026-12-04): implemented, human gate open
Tags: `stage6-baseline` (before). Commits: `98cc6c6` (5.3), `4bbf79f` (6), plus the documentation commit.
Read `MOTION_OPTIMIZATION.md`, `MODEL_BENCHMARKS.md`, `LATENCY_ARCHITECTURE.md`, `ROOT_TRACKING.md` (Stage 5.3 section) and `MOTION_BENCHMARKS.md`.
Key code:
- `LatestFrameGate` (`packages/motion-core`)
- `FreeMotionController.watchFrames` and `stats` (`packages/motion/free.ts`)
- `DepthGate` (`packages/body-tracking/track.ts`)
- Stadium render knobs (`renderKnobs`)
- pose-engine options (`urlEngineOptions`)
Benchmark-only models: `public/models/pose_landmarker_{full,heavy}.task`. They are gitignored and excluded from the PWA. Re-download them from storage.googleapis.com/mediapipe-models if needed.
Measuring:
1. Generate the avatar clips: `tools/makeavatarvideo.mjs`, with `STILL=1` for the still clip.
2. Start the dev server: `npx vite --host 127.0.0.1 --port 45173`.
3. Run `HEADED=1 node tools/pipeprobe.mjs <clip> 20 "<query>"` or `tools/posebench.mjs`.
Do not edit app source while a probe runs: Vite's hot reload reloads the page.
Next:
- Human test on the MacBook Air and a phone, recording the Pipeline diagnostics row.
- Stage 7: choose the render scale, model and delegate per device from measured pose rate. The knobs already exist.
- A fresh-frame or latency trade-off, if human feel prefers lower age over rate.
- Root depth below 15 cm needs better evidence (visible feet or a second depth cue).

## Premium gameplay refinement (2026-12-04): implemented, human gate open
Fixes, each with evidence and a regression test:
- **Fielders drifting onto the pitch after ~4 balls.** The auto field changes when the last 4 balls produce 7+ runs (`presetFor`). `relocate()` handed out the new spots by list order, `start()` snapped fielders there, and their steering target still pointed at the old spot, so they walked across the square during the run-up. Now the next plan is chosen at the result. Spots go to the nearest fielders, every target resets to home, and stragglers keep walking during `ready` (no 6 s snap). Test: `tests/fieldReset.test.ts`.
- **A throw taken on the full counted as a catch.** A throw resets the bounce count, so the bowler or keeper "caught" drives that had bounced. This was 54 of 120 well-timed keyboard straight drives. Fix: the `possessed` flag. Test: `tests/catchRule.test.ts`.
- **Keyboard drives went to the same spot every time.** Straight and cover drives were also lofted. Fix: drives start level-to-down, and the ball's line at contact turns the stroke (`applyLine`).
- **Bowling hand vs release.** The hand was 37 cm below the engine's 2.1 m release. The release pose now braces up with a straight arm. The ball sits in the fingers. `Stadium.calibrateBowler` sizes the bowler to the release height (render only; `__arena.releaseFit`).
- **Batting verdict.** New file `packages/cricket/verdict.ts`. The engine emits a `verdict` event from contact evidence or, for a miss, after the live grace window. Possible verdicts: perfect, clean, early, late, edge, defended, miss, tracking lost, left. The HUD flash and impact sounds come from that event. Commentary (`apps/web/src/commentary.ts`) uses on-device speech synthesis and has a Settings toggle.
Probes (dev server on :45173):
- `tools/playfeedback.mjs`: keyboard over, verdict flashes, field at release
- `tools/releaseprobe.mjs`: hand vs ball at release
- `tools/batalign.mjs <abs y4m>`: drawn bat vs collider in camera play
Open:
- Human camera test of feel, verdicts and commentary.
- Keyboard lofts and pulls timed perfectly almost always go for six at club level (balance not tuned).
- With the auto field, cover drives find the cover/mid-off gap until the plan changes.

## Advanced gameplay and motion refinement (2026-12-04): implemented, human gate open
- Boundary = the stadium's rope (64 x 70 m oval, `BOUNDARY` in config). The old 43 m painted line made almost any clean loft a six. Deep fielders stand 5 m inside the rope. A six brings deep fielders into the auto field.
- Keyboard strokes go through the bat-ball impulse model (`packages/cricket/stroke.ts`). Perfect loft over full innings: 60 % six, 12.5 % caught (was 96 % six).
- Bowling: reverse-swing crossover 40.5 m/s for a new ball, longer bouncer/short lengths, off-break line, cutter spin, length sequencing.
- Depth: second cue from the feet's ground contact, fused in `DepthGate` (both cues must agree). Out-of-sample real inference: still 0.0 cm (old 12.5 cm), small steps median 3.2 cm (old 14.3 cm). Tests: `tests/depthFusion.test.ts` with fixtures in `tests/fixtures/` (rendered-avatar landmarks only).
- Limits: a level camera is assumed (a 6 degree pitch overstates steps by 17-30 %); foot locking and hidden feet are unchanged; full body stays beta and off.
- Tools: `tools/recordpose.mjs` records real-inference frames for offline replay; makeavatarvideo `SMALL=1` makes a small-step clip.

## Bat-ball timing synchronisation (2026-12-04): implemented, human gate open
Merged Codex `feature/adaptive-ball-visibility` (846f918, 523f052) with no conflicts. Fixes:
- **Drawn ball lagged the authoritative ball by one step.** It was interpolated between ticks, 8.3 ms behind (~20 cm at 25 m/s). `CricketGame.ballAtNow` fixes it. A bat crossing the drawn ball at 15-25 m/s now registers 20/20 (was 0/20).
- **Visible bat.** `BatTracker.sampleAt` now eases toward the latest pose (30 ms) instead of a fixed 50 ms extrapolation. Tip error against the real-time position, on real-inference swing recordings: median 16-26 cm (was 23-30 cm).
- **Stale poses.** `postInferenceAgeLimit`: 1.6 x the device's median age, 250-450 ms (was a fixed 450 ms).
- **Implausible bat jumps** (chord > 55 m/s) are now untrusted and counted as reject reason 'implausible'.
- **Frame pairing measured** (`stats.skewCallback` and `stats.skewMedia`, `tools/pipeprobe.mjs`): callback-level skew 0 ms. Owned-frame capture was not added.

## Sim V3.2 + Stage 8A overnight run (2026-12-05) — CONTINUATION CHECKLIST
Branch `feature/sim-engine-v2` (simulation). Stage 8A goes on a separate branch `feature/graphics-8a` cut from the
final V3.2 commit. Do not push or deploy.
- [x] A1 motion recording/replay (`npm run motion:replay`, MOTION_FILE=...) — 29f19be
- [x] A2 camera miss explained by measured-bat closest approach — d438b39
- [x] A3 bat-only batter reach solve / planted guard / hip-led turn (tools/ikprobe.mjs) — 4d034d0
- [x] A4 drawn-bat prediction sweep: no lead is best (documented in playout.ts) — 4451eb6
- [x] D1 batalign contact-gap metric — 368d3aa
- [x] B1 outfield grass drag (provisional) + throw-in ETA fix — 49a3d94
- [x] B2 off-centre twist (long-axis inertia) — a836807
- [x] B3 release mechanics / crease use / new-batter tactic — 21a0fa2
- [x] C1 possession sync (ball in hand 11-12 cm), throw-release blend, smooth dives — 126c0c0
      (reaction/accel/reach values reviewed, unchanged; sliding stops / foot grounding not changed)
- [x] D verification: 601 tests, lint, build, e2e 3/3, pipeprobe 15.7 poses/s 95/151 ms, served — d4f176c
      Contact gap not measured live (0 contacts with the avatar clip); proxy = recording sweep 28-50 cm moving bat.
      Launch check (standard outfield): 22 m/s off the bat 62 m, 26 m/s 75 m, 30 m/s 85 m.
- Not done in V3.2: depth/occlusion recovery, anatomical limits, bat-face estimation (A); aero, pitch friction/
  restitution, spin transfer (B).
- [ ] Stage 8A on feature/graphics-8a: visual direction, stadium, grass/pitch, characters/kit, lighting/sky/crowd,
      broadcast cameras, Performance/Balanced/Ultra tiers tied to AdaptiveRender; screenshots in test-results/shots
  - [x] 8A-1 graphics tiers (Settings > Graphics, `?gfx=`) tied to AdaptiveRender — b9f38b0
  - [x] 8A-2 atmospheric sky + prefiltered sky environment — 38bb84c
  - [x] 8A-3 ground detail (surfaceDetail.ts), seat/ad-board tones, crowd on tiers, kit materials — 8492acb
  - [x] ball visibility after 8A-3: `node tools/ballshot.mjs <tag> [gfx]` (dev server :45173); ball readable on the pitch
  - [x] 8A-4 live big screen (stadiumDressing.ts), floodlight glow on the lamp heads, slate royal seats — b9d500b
        (the blue bands were Stadium_SeatRoyal, found with `tools/pickmat.mjs`; the ad board was already navy)
  - [x] 8A-5 broadcast replay (side-on from square leg through the slow-motion contact, cut to follow) and a boundary
        celebration shot; replay clips start 1.2 s before contact; batting camera unchanged — a9c92df
        (tests/cameraDirector.test.ts, probe `tools/celebrate.mjs`)
  - [x] 8A-6 keeper gauntlets + leg guards on the bones; batter shirt / trousers / pads in distinct whites — bed4383
  - [x] verification 2026-12-05: 605 unit tests, lint, build; e2e 2/3 (see below); ballshot: ball readable on the pitch (ball-final-0.png); HTTPS :45174
        (`npm run mobile`) serves the 8A build
  - Draw calls / triangles (Balanced view, headless): Performance 152 / 267k, Balanced 218 / 456k, Ultra 218 / 629k
        (before 8A-4: Balanced 201 / 453k). Use `?gfx=performance|balanced|ultra` (`low` is not a URL value).
  - Pose pipeline, same session and same avatar clip, headless (`tools/pipeprobe.mjs`): 8A 10.5 / 12.1 / 11.8 / 9.7
        poses/s vs sim-v3.2 12.5 / 11.2 / 11.8; age p50 114-130 vs 116-133 ms. Overlapping; a cost of up to ~7 % is
        not excluded. Both settle on the 'minimal' adaptive tier. The 15.7 recorded overnight is not reproducible on
        this machine today, for either build.
  - e2e "six-ball over" fails its fixed 120 s budget on this machine at sim-v3.2, 5f004d5 and 8A alike (it passed
        overnight): ~24 s per ball. `tools/overcheck.mjs` runs the same flow with a longer budget: 8A completes in
        130 s, 6 deliveries, resets, no page errors. The test was left unchanged.
  - Not done:
    - lighting / shadow retune: sun, hemisphere and fill lights and exposure are unchanged since before 8A (only the
      floodlight glow moved in 8A-4)
    - pavilion: the merged stand geometry encloses the ground, so a pavilion means cutting into a stand section
      (procedural is possible); deprioritised behind the screen, cameras and kit
    - character geometry (faces, hair, gear shapes), new floodlight tower geometry, crowd detail beyond 8A-3
    - keeper pads are rigid and partly sink into the trousers in a deep crouch
  - Behaviour change: boundary / wicket replays of long hits now run up to ~11 s (was 5.5 s); the next ball waits for
    the replay (K skips). Camera play settles on the 'minimal' tier on this laptop, so most 8A detail shows in
    keyboard play or on faster devices.
  Session interrupted once (laptop off) after 8A-3; resumed 2026-12-05. Kage skills (MIT) were read as reference
  only, not installed (they ship scripts).

## Playability V4 (2026-12-05) — branch feature/playability-v4 (cut from feature/graphics-8a, tag playability-baseline)
First real-person camera test (laptop webcam): could not see the ball, missed every swing, picture blurred, batter
shook a little, no forward/back movement (Bat only mode), stop-bowler gesture did not fire, slight lag.
Order: P1 ball + picture -> P3 bowler geometry (changes every delivery, so before batting balance) -> P2 fair batting
-> P4 camera movement -> P5 physics subset. Each phase: regression tests that fail on the old code, tag
playability-pN, HTTPS preview rebuilt (`npm run mobile`, laptop Wi-Fi IP 192.168.1.26 on 2026-12-05), human test.
- [x] P1 ball readability + sharp picture (human test pending)
  - Cause: camera play always settled on the 'minimal' tier (render scale 0.33, ~420x240) because this laptop never
    reaches 14 poses/s; and the ball aid switched OFF within ~4 m of the crease, leaving a ~1 px 3D ball at the bat.
  - Fix: SCALE_FLOOR 0.6 (adaptive.ts; savings now from crowd, shadows, frame cap), aid shrinks to the TRUE size near
    the bat instead of switching off (ballAid in ballVisibility.ts), blob shadow under the ball when shadows are off,
    'close' batting camera (default in camera play; Settings > Batting camera; keyboard keeps 'broadcast').
  - Camera play, fake avatar camera, `tools/ballcam.mjs` (red ball pixels as an equivalent diameter, 1280x720):
    before: release 6.8 / mid 6.8 / bat 2.3-3.4 px at scale 0.33; after: release 6.4-6.9 / mid 6.8 / bat 7.7-8.1 px
    at scale 0.6. Pose rate (same session): headless 11.8-12.5 poses/s; real GPU (HEADED) 10.9 / 12.1 vs 12.6 old.
  - Regression tests: tests/adaptive.test.ts (never below the floor), tests/ballVisibility.test.ts (never off near
    the bat, true size). Dev-only `window.__freeze` stops game time for probes (main.tsx).
  - Gotcha: a second Vite server sharing node_modules (baseline worktree junction) invalidates the running server's
    optimized-deps cache ("Failed to fetch dynamically imported module ... rapier"); restart the dev server.
- [x] P1 independent review (Antigravity Neon High, read-only via a diff file; `--mode plan` cannot run git): 5
  findings, all verified and fixed in 07a8874 (tier applied on entry, fade sum, rim order, blob height, freeze draw).
- [x] P3 bowler geometry (human check pending)
  - Release side was mirrored (right-arm over released at x -0.20 on the leg side) and the drawn bowler ran through
    the non-striker's stumps (pelvis x 0.01); the hand was 0.35 m ahead of the crease, so the drawn front foot landed
    0.59 m over the line on every ball. Fix (bowling.ts): bowlerSideX; body 0.6 m from middle stump, hand 0.25 m to its
    right; release = front foot centre - RELEASE_BEHIND_FOOT (0.31, rig measured), heel 13-28 cm behind the line;
    an overstep carries the hand with it. Non-striker on the other side (running.ts makeRunners, x -1.45 * side).
  - tools/bowlerpath.mjs (all phases): bowler >= 0.56 m from the stumps throughout (run-up, follow-through,
    walk-back), release hand +0.35, front foot ankle 0.10 m behind the crease, non-striker >= 2.0 m from the bowler.
  - tests/bowlerGeometry.test.ts (all bowlers x arm x side x crease x jitter; 4000 deliveries): fails on the old code.
  - Release is ~0.7 m further from the batter than before (the old point was physically ahead of the front foot).
- [x] P3 review fixes 6fb23d2: follow-through and bowler home use bowlerSideX; a batter left at the bowler's end
  walks to the non-striker's side during the result phase. Not fixed: left-arm bowlers would be drawn with the
  right-arm action (no profile uses left-arm or around yet).
- [x] P2 fair batting (human test pending)
  - Timing bar (apps/web/src/timingBar.ts): spans release -> contact; gold = exactly the 'perfect' swing times, light
    gold = 'good' (tests/timingBar.test.ts checks it against classifyTiming); marker updated every frame. The old
    bar included the run-up: its gold began ~280 ms before contact (a guaranteed miss), at 80 ms steps.
    `tools/goldswing.mjs` (swing as the marker enters gold, club): 6/6 contacts, no edges, Perfect/Clean verdicts.
  - Stroke height bands (Codex gpt-6.2-sol high, reviewed; stroke.ts STROKES.heightBand): straight/cover/defend
    0.25-1.05 m, pull 0.7-1.6, sweep 0.1-0.6, loft 0.2-0.5 (half-volley). Perfect timing at normal heights is no longer
    an edge. Balance (200 seeded club deliveries, perfect timing): loft six 84 % (single-height model before: 71 %;
    a 0.25-1.05 band gave 92 %), straight drive 47 fours / 0 caught (was 64 / 13 caught). Tune from human play.
  - Easy assist (livebat.ts sweepContact/assistedFace): a real contact wins; an assisted near-miss beside the blade
    is met on the face instead of glancing off an edge to the keeper. batting52 #20 updated accordingly.
  - Codex sandbox note: `codex exec -s workspace-write` cannot create git's index.lock in a linked worktree; take its
    diff and commit it yourself.
  - catchRule test can exceed its 30 s timeout under full-suite load on this laptop (passes alone).
- [x] P2 review fixes 830e53a (interval-start assist path, no clean hit behind the blade, assisted touch waits while
  the ball is still closing, label follows physics).
- [x] P4 camera movement, part 1 (human test pending)
  - Stop gesture: one hand just above the head (STOP_ABOVE_NOSE 0.05 torso; was 0.25) held 300 ms (STOP_MS; was 400;
    inspection keeps 400). The camera-play HUD now says how during the run-up (it said nothing before).
  - Full body tracking is the default (storage key crease.bodyMode.v4; the old key stored 'off' on every first visit).
    Still avatar (tools/batterjitter.mjs, STILL clip): spread pelvis 48 -> 0 mm, head 49 -> 20 mm, hand 64 -> 28 mm
    (Bat only poses the whole body from the bat, so bat jitter shook the batter: the "shaking" in the human test).
    Pose rate unchanged (avatar clip, 2 runs each): 9.5 / 9.8 off vs 9.2 / 9.6 balanced poses/s.
  - Lateral steps move the batter (pelvis x -0.29..-0.58 over the avatar clip). Forward / back is still weak: a 0.5 m
    camera dolly moved the pelvis ~0.08-0.12 m. DepthGate deliberately ignores < 15 cm without visible feet (still
    wander); do not loosen it from synthetic clips. NEXT: a real landmark recording of the player stepping forward and
    back (tools/recordpose.mjs, stays on the device) to tune DepthGate.
  - Dev gotcha: editing app source while tools/makeavatarvideo.mjs renders reloads the page and kills the render.
- [x] P4 review fixes e00fff6: stop palm at the top of the head (STOP_ABOVE_NOSE 0.15, elbow tolerance 0.1, hidden
  fingers only when clearly above the head, 0.3); body mode stored only on a player change; hint hidden after the
  commitment point.
- [x] P5 physics subset
  - Magnus lift from the spin component perpendicular to the flight (Codex gpt-6.2-sol, reviewed; physics.ts,
    tests/magnus.test.ts). Air drift had swamped the turn off the pitch, which often went the wrong way. Good length,
    30 seeds, cm toward the right-hander's off side (post-bounce turn): off-break +1.8 -> -4.1, leg-break -0.6 -> +6.1,
    googly -1.8 -> -5.9, off-cutter +0.4 -> -4.7, leg-cutter +0.7 -> +5.1 (now all the right way); air drift off-break
    19.5 -> 8.0, leg-break -21.1 -> -8.4; swing deliveries unchanged.
  - Keeper depth for pace up to 15 m (was capped at 7 m: fast 6.7 m); slip cordon and gully level with the keeper
    (were 5.5-6.5 m, in front of a keeper standing back). Edged swings vs pace (pro, 400 balls): caught 31 -> 19,
    byes 12 -> 6. Balance point to watch in play: fewer catches behind.
  - Not done (later phases): pitch wear / footmarks, three stumps + bails, bounce friction model, Hawk-Eye / DRS.
- [x] P5 independent review (Antigravity): no findings.
- [x] Final verification 2026-12-05 (playability-p5 + this note): 641 unit tests, lint, build; e2e mobile settings +
  camera permission pass; tools/overcheck.mjs: an over of 7 deliveries completes in 154 s and resets, no page errors
  (the fixed 120 s e2e over budget still fails on this laptop at every commit, see Stage 8A). Camera play
  (tools/ballcam.mjs): stadium scale 0.6, ball near the bat 7.7-7.9 px. tools/bowlerpath.mjs: bowler >= 0.56 m from
  the stumps, front foot behind the crease. tools/goldswing.mjs (club): 6/6 clean or perfect contacts.
  HTTPS preview rebuilt (`npm run mobile`).
- Human gates still OPEN (never marked from synthetic data): the player's camera test of P1-P5 on the laptop
  webcam; then one landmark recording of stepping forward / back (tools/recordpose.mjs) to tune DepthGate (P4).
- Phone-as-bat (Phase 2B of the audit plan) is deferred at the player's request.
- [x] Keeper cap corrected to 10 m (was 15): this engine's edges off pace first bounce a median 12.8 m behind the
  stumps, so a 14.3 m keeper let 33 of 43 edges fall short (caught 41 old field -> 27). At 10 m: 9 of 33 short,
  caught 37, byes 5 per 300 edged pro deliveries.

## Realistic batter (2026-12-05) — branch feature/batter-human (from feature/playability-v4)
The player asked for a "perfect human batter" and chose MakeHuman. The batter is now a MakeHuman (MPFB) body with a
real face, loose cricket whites, gloves, a procedural helmet (shell, peak, ear guards, grille) and the equipment pads,
on the UNCHANGED game skeleton (tools/cricket/human_batter.py; source, licences and rebuild steps in docs/MAKEHUMAN_BATTER.md).
- Fitting: MPFB game_engine rig posed bone-by-bone into the game rest pose, baked, mesh moved by weight-blended joint
  offsets (limbs 3-6 cm, spine interpolated pelvis -> neck), skinned with MPFB weights (head -> Head).
- Gotchas found: aggressive decimation shredded the face (hero budget 45k triangles, tests/assets.test.ts
  BATTER_MAX_TRIANGLES; batter 40.5k); MPFB materials export as alphaMode BLEND (eyes through eyelids, shirt shards in
  game) -> opaque / MASK; parts must have identity transforms because stadium.ts mergeSkinned binds with the first
  mesh's bind matrix; stadium.ts no longer tints textured kit and skips its procedural grille when the model has one.
- Verified: asset tests 21/21 (21 incl. CC0 + MakeHuman source), 641 tests, lint, build; ikprobe hand-to-grip
  identical to the old batter (median 0 cm); pose rate unchanged within noise; screenshots via tools/batterlook.mjs.
- Not changed: the bowler and fielders keep the Quaternius "superhero" body, so they look different from the batter.


## Checkpoint 2026-12-06: camera playability (Playability V4 follow-up)

Branch `feature/batter-human`, pushed to GitHub `vsai2005/crease-cricket` (private). Render Blueprint `render.yaml`
(static site from this branch; the user connects it in the Render dashboard).

Done (commits 2d9f0ec .. 8a2b401):
1. Camera pipeline: 60 fps request; frame pixels captured at the video-frame callback with their timestamp (skew fix);
   one blurred/lost frame inside a continuing swing is bridged (BLUR_BRIDGE).
2. Swing to hit (Easy): recognised swing strikes by timing at its peak, lag-corrected; live windows x1.5.
3. Timing test (camera check screen): beat calibration -> `crease.swingOffset.v1`; auto timing fix in play.
4. Beginner (camera default): auto-hit window -0.6 s .. +0.4 s (coyote time), no reach check, crawl pace 36-47 km/h,
   slow motion 0.5x near the bat, swing-now ring, miss reasons ("too early by N s"...), smaller swings count.
5. Pace ladder (Beginner/Easy), release tick, gold timing marker, hit glow, early/late in ms.

Evidence: full vitest 667 passed / 1 skipped; lint clean on changed files; tools/beginnerprobe.mjs (fake camera):
game-time rate 0.48-0.55 near the bat, ring visible, no page errors. NOT yet validated with a human on a real camera.

Next: Free-Style (phone as bat) research + plan in docs/FREESTYLE_PLAN.md, then its phases 1-2.

## Free-Style (phone as bat) phases 1-2: LAN prototype (2026-12-06)

Plan and research: docs/FREESTYLE_PLAN.md.
- `packages/phone-link/protocol.ts`: message validation (untrusted input), deviceorientation -> quaternion, bat
  direction in game frame (calibrate = point the phone at the screen), NTP-style clock sync, gyro swing detector.
- `packages/phone-link/relay.ts`: dependency-free WebSocket relay (RFC 6455 text frames) on the Vite dev / LAN preview
  server at /phone-link?room=NNNN&role=phone|game (vite.config.ts plugin). Limits: 4-digit rooms, 4 peers/room,
  64 rooms, 512-byte messages, masked unfragmented frames, 240 msg/s per socket. Not in the static Render build.
- `phone.html` + `apps/phone/main.ts`: phone page (iOS permission from the tap, 120 msg/s cap, wake lock, Calibrate).
- `apps/web/src/phoneBat.ts` + main.tsx: camera check card "Use phone as bat (beta)" shows room + URL; a calibrated
  phone with samples in the last 300 ms drives the bat direction (grip from the camera, else the neutral grip) and the
  swing timing (gyro peak -> swing-to-hit); camera swings/bat samples are ignored meanwhile.
- Tests: phoneLink (orientation mapping, validation, clock sync, swing detector, game link), phoneRelay (real sockets,
  room isolation, bad requests, frames, RFC accept value). Full vitest 683 passed / 1 skipped.
- tools/phoneprobe.mjs (fake camera + SIMULATED phone): calibrated, bat direction followed the phone, 2/2 deliveries
  perfect via phone swings, lag 17-43 ms, no page errors. NOT yet tried with a real phone.

How to try: `npm run mobile`, open https://<wifi-ip>:45174 on the laptop, Camera -> camera check -> "Use phone as bat
(beta)", open the shown URL on the phone (same Wi-Fi, accept the certificate warning), Start, point at the screen,
Calibrate. Next: phase 3 (heading drift fusion with the camera, bat-face angle, QR pairing).

Review fixes (same day): GripFollower glides the 10 Hz camera grip under 60 Hz phone samples (latest-grip jumps were
rejected as impossible accelerations, test reproduces it); phone samples are queued and handed to the engine after
each update (each at its own capture time); engine.inputTimeScale scales the implausible-movement limits during the
Beginner slow motion (real swings were rejected there; test reproduces it); auto timing fix skipped for phone swings;
phone page 5 s connect hint (iPhone Safari may refuse the self-signed cert: prefer Android Chrome); "no phone relay"
message on the hosted site. Full vitest 689 passed / 1 skipped. Phone probe: 2/2 perfect, implausible near contact 0.
Known: "out-of-order" rejects while game time is paused (camera tracking pause) are harmless.

## Checkpoint 2026-12-06 (night): Physics V2 + iPhone link (NOT committed: user asked for no git prompts; commit
## and push when they are back: `git add -A && git commit && git push origin feature/batter-human`)

Committed earlier tonight: 404b640 (iPhone HTTPS fallback), 4241ad0 (swing shapes the shot), b24631a (contact warp).
Uncommitted on disk since b24631a:
- Physics V2 step 3: measured swings mistimed move the contact +-15 cm along the blade and up to 3.5 cm off the
  centre line (physics takes the pace off: >25 % for a badly mistimed swing). Test: physicsV2 tuning.
- Step 4: impactFeel.ts (hit-stop 45-100 ms, camera kick by exit speed, edge bat shudder, phone buzz on Android),
  reduced-motion respected. Test: impactFeel.
- Step 5/6: shot lab (tests/shotLab.test.ts): 60 varied Beginner swings. Found and fixed: (a) late Beginner swings
  were LBW (coyote replay struck after the pad contact; now strikes before it: engine padT), (b) too many catches
  (12%): Beginner lift guidance stronger, Beginner mistiming x0.6. Now (120 swings): 0 LBW, 3 % caught, 28 % fours.
- Affected suites: 303 passed.
Next: realism research + plan (fielding, catching, keeping, running) in docs/REALISM_PLAN.md, then implement.

## Realism loop (docs/REALISM_PLAN.md). Uncommitted (no git until the user is back).

Iteration 1 (fielding), measured with tests/zz_matchlab.test.ts (N=150, club):
- Baseline: ~1 dive and ~1 misfield per ball; ground stops ~62 %; throws fumbled repeatedly at the stumps.
- Root causes fixed: (1) ground fielding was penalised as "low ball" (catch rule) -> height rule split by catch / ground;
  difficulty ~ stretch^2; (2) dives planned at dying balls -> dive only when the ball is still > 8 m/s; (3) throws
  coming in were dived at and fielded as ground balls -> taken standing with catch skill; (4) "stretch" was the ball's
  distance on entering reach (a ball straight at a fielder = full stretch) -> sideways closest approach; (5) fielder
  accel 4.5 -> 5.5 m/s^2 (10 m sprint ~1.9 s). CricketGame.attemptLog for diagnostics.
- After: routine stops 91-96 %, stretching 72-75 %, dives 50-57 %, throws taken 97 %, catches 57-69 % (most chances are
  full-stretch dives; regulation catches are rare in random-swing labs). Fours 21-26 % remain: driven by the lab's hard
  swings (35+ m/s exits go for four 8/9 - physically right). Fielding/running/catching suites: 455 passed.

Iteration 2 (running): phantom-run bug fixed; batter call estimate calibrated to fielders' real gather time; non-striker
backs up after a hit and returns on "No!"; fielding standard by difficulty; harder return catches; Beginner running
partner judges well. Labs: `LAB=1 npx vitest run tests/lab_match.test.ts | tests/lab_run.test.ts`. Full suite: 62
files passed (labs skipped by default). Details: docs/REALISM_PLAN.md iteration 2.

Iteration 3 (bowling line): default line moved from on off stump to the corridor (practice machine just outside off);
left-alone dismissals 53-78 % -> 8-38 %; tests/lab_bowl.test.ts (LAB=1). Full suite 708 passed.

Iteration 4 (phone link): automatic reconnect on both ends (calibration kept); pairing QR on the camera card
(packages/phone-link/qr.ts: dependency-free QR encoder, byte mode, level M, versions 1-6; tests/qr.test.ts decodes
it scanner-style: format bits, Reed-Solomon, text round-trip, published capacity/format tables); in-play phone badge
(rate, or "camera bat" when idle/reconnecting). tools/iphoneprobe.mjs: paired + calibrated, QR screenshot OK.

Iteration 5 + end of realism loop: Easy mistiming x0.8 / lift cap 18; realistic-input lab: fours 13 %, 0.90 runs/ball,
catches 79 %. Benchmarks table and an honest rating vs the best cricket games are in docs/REALISM_PLAN.md (overall
gameplay realism ~4 -> ~7; bat-ball 3 -> 7.5). Remaining gaps listed there (human validation first).
Preview server (npm run mobile) was stopped by Claude Code for low memory at ~03:05; restart it when needed.
Nothing tonight is committed after b24631a: commit + push when the user is back.

Round 2 iteration 1: keeper takes 85 % -> 97 % (standing intercepts preferred over dives; keeper takes with gloves);
sixes verified (lab_six). Fielding suites 486 passed.
Round 2 iteration 2: skied catches settled at chest height (49/80 attempted, 84 % held; was 9 attempts at 2.4 m).
End of round 2 (2026-12-06): keeper 97 % takes, skiers 84 % settled, field visuals screenshot-checked
(tools/fieldshot.mjs). Full suite 712 passed, tsc clean. Rating ~7.3 overall (docs/REALISM_PLAN.md). Remaining items need a
human play-test or large features. Still uncommitted (no git per user): commit + push when they are back.

Round 3 iteration 1: player bowling engine (requestDelivery + AI batter, packages/cricket/aiBatter.ts), labs
lab_bowlmix / lab_playerbowl, tests/playerBowling.test.ts. Full suite 716 passed. UI next.
Round 3 iteration 2: bowling UI (setup "You play", BowlPanel.tsx, keys 1-5 / ZXCV / A D / Space). Browser check pending
memory.
Round 3 iteration 3: directional keyboard batting (arrow keys aim / loft / ground, keyAim.ts). Browser checks pending
(low memory).
Round 3 iteration 4: captain's field (setField + panel row), AI batter respects good length (realistic economy).
Round 3 iteration 5: run-risk cue (engine runRisk + HUD pill next to Run / Stay); SAFE 6 % vs DANGER 68 % run-outs.
Round 3 iteration 6: contextual commentary (deliveryInfo in snapshots; ball / fielding / chase lines).
Round 3 iteration 7: quick pick-up-and-throw + direct hits from the ring (29 % hit rate), lab_throw.
Round 3 iteration 8: footwork (charge, key F) + stumpings; AI batter charges spin. Full suite 727 passed.
Round 3 iteration 9: batters dive for the crease on tight runs (running.ts DIVE_REACH). Full suite 727 passed.
Round 3 iteration 10: wagon wheel + innings stats on the results card (shotDir in history). End of round 3: overall ~8
(details in docs/REALISM_PLAN.md). Presentation 6.5 needs visual work (browser + human), blocked by low memory.

## Mirror batter (2026-12-06) — docs/MIRROR_PLAN.md, commits 0b3631f / f32cfab / ea901bf
Player request: the game batter copies the player (forward / back / sideways), the camera uses the whole webcam picture,
ball a little faster.
1. Full view: Chrome crops a 16:9 webcam to the 640x480 asked for. packages/motion/cameraMode.ts re-applies the
   sensor's native aspect from getCapabilities (16:9 -> 640x360; 4:3 stays). Model input keeps 240 rows (427x240 wide).
   Previews follow the video aspect. MotionDiag "Pipeline" row shows e.g. "640x360 30 fps (16:9, full view)" or CROPPED.
   Not verifiable with the 640x480 y4m clips: unit tests only (tests/fullView.test.ts).
2. Forward / back: the torso-length cue wandered +/-10 cm, so DepthGate ignored < 15 cm and a 0.5 m dolly moved the
   batter 0.08-0.12 m. Now `bodyDistance` (root.ts) fits all core image landmarks to MediaPipe's world landmarks
   (PoseFrame.world, passed through the worker): real inference still sd 2.5 cm (torso 10 cm wander); BodyDepth
   (track.ts) follows 1:1 above a 6 cm sticky deadband, holds during swings / quick pose changes. Live (v3trace,
   avatar clip): 0.5 m dolly -> 0.45-0.5 m; still clip drawn pelvis spread 0.3 mm (batterjitter); 10 / 20 cm steps
   read 12-13 / 22-23 cm (replay). Frames without world landmarks keep the old torso + DepthGate path.
   Rejected (measured): per-joint perspective correction with world z (still drift 7-12 cm), smoothed world z.
   Known: a lean straight toward the camera reads a few cm nearer (10 deg -> ~7 cm); the avatar clip's lateral step
   also reads ~0.2 m in depth with both cues (clip artefact suspected, not investigated).
   Offline replay: recordpose.mjs now records `world`; recordings are in the job tmp, never committed.
3. Pace: crawl 12-15 m/s (43-54 km/h), gentle 15-19 m/s (54-68 km/h).
Human gate OPEN: real webcam (diag row says full view?), step forward / back / sideways and watch the batter, ball pace.

## Round 3 loop, iteration 11 (2026-12-06): PARTIAL (usage limit)
LBW ball-tracking panel + run-rate score bug added (apps/web/src/BallTracking.tsx, main.tsx, style.css, lbw.ts fields).
Typecheck clean; no tests or screenshot yet. Uncommitted (the loop forbids git). Next: tests/ballTracking.test.ts, a
screenshot, then continue the loop (presentation 6.5 is the lowest area).
The Graphics V2 plan (docs/GRAPHICS_PLAN.md) is waiting for the user's "go".

## Graphics V2 G0 (2026-12-06): Colab Blender pipeline + compressed assets. See docs/GRAPHICS_PLAN.md "Progress".
Colab VM "gfx" is kept RUNNING for the next jobs (`tools/colab/gfx.sh stop` when Graphics V2 is finished).
R3 iteration 11 (LBW ball tracking + score bug) completed with tests (docs/REALISM_PLAN.md).
Uncommitted: the loop forbids git.

## Graphics V2 rounds 1-3 (2026-12-06), all built with Blender on Colab (docs/GRAPHICS_PLAN.md "Progress")
- Done: compressed assets (31.4 -> ~10.5 MB first load); realistic pads, helmet grille, padded white gloves; realistic
  pitch; MakeHuman bowler + fielders (whites, caps); MakeHuman-based crowd (139 triangles, tinted shirts);
  hands on the handle in every frame, drive and pull (ikprobe 0.0 cm). Full suite 753 passed / 9 skipped.
- Workflow: `tools/colab/gfx.sh up | job <job.py> <out> | stop`, then `python tools/colab/install_assets.py <out>`.
  Jobs: job_all.py (stadium + characters), job_players.py (MakeHuman bowler / fielders), job_crowd.py.
- Not done: stadium shell (roof, pavilion), baked lighting / tone mapping, fully seated crowd pose, deeper pads,
  crowd.glb manifest entry. Presentation rating stays 7 until those land (docs/REALISM_PLAN.md).
- Uncommitted: the loop forbids git. The Colab VM was stopped at the end; `gfx.sh up` re-creates it (~3 min).
