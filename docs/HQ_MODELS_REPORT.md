# HQ cricket models | Pass 6

## Throughput

The [integrated run](hq/pass6-integrated.log) includes all five items. It uses **16 three-second windows per version per tier**, eight in each order, with the same settings as the earlier runs. Throughput beat pass 4 on all three aggregate totals. Performance ran near the refresh ceiling and the reverse block was three frames behind. The [evidence index](hq/pass6-evidence.json) preserves block totals, per-clip measurements, cameras and hashes. The six broadcast PNGs are in [integrated](../test-results/hq/pass6/integrated/).

| Tier | Pass 4 frames | Final frames | Change | Pass 4 ? final triangles | Final calls |
|---|---:|---:|---:|---:|---:|
| Performance | 2,813 | 2,880 | +2.38% | 561,825 ? 424,896 | 155 |
| Balanced | 2,135 | 2,537 | +18.83% | 928,084 ? 647,160 | 196 |
| Ultra | 1,227 | 1,463 | +19.23% | 1,354,081 ? 773,693 | 203 |

The first run tested the resumed crowd and matrix changes at `a0d39d3`. The second added direct single-track sampling at `17b178e`. Both compared with `ea84feb` in Chrome on this laptop. Each cell gives total frames in twelve three-second windows at 1280 by 720, fixed render scale 0.7, daylight, camera [0, 7.5, -34] looking at [0, 0.8, 9]. Each tier ran six windows per page in the order reference, candidate, candidate, reference.

| Tier | First run, pass 4 → candidate | Second run, pass 4 → candidate | Second change |
|---|---:|---:|---:|
| Performance | 1,592 → 1,472 | 1,969 → 2,151 | +9.24% |
| Balanced | 1,246 → 1,481 | 1,369 → 1,424 | +4.02% |
| Ultra | 782 → 1,008 | 833 → 936 | +12.36% |

The [first run](hq/pass6-paired6.log) still missed Performance by 7.54%. In the [second run](hq/pass6-sampled.log) all totals cleared the reference. Balanced lost the reverse block 675 to 685. Load and refresh rate affect these results. The fixed inspection view exercises the lobby, animation and shadow pass. It skips normal foot locking and does not establish rally or webcam throughput.

The [CPU profile](../test-results/hq/pass6/profile.log) showed 982 candidate versus 742 reference self samples in updateMatrixWorld and 405 versus 174 in updateWorldMatrix. PoseBlend.apply had 44 candidate hits. Mixer activation and deactivation also appeared among the main costs. The changes skip redundant rest and scene traversals, avoid refreshing fingers for each arm adjustment, and compact off-camera seat instances. Single-action fielding and official tracks reuse their interpolants and write all transforms on each sample. Twenty clip comparisons cover forward, reverse and repeated samples against the mixer. No pose rate, shadow cadence or key data was reduced. The profile cannot assign precise GPU time to skinning or shadows, and the fixed camera does not measure switching LODs.

To repeat on the existing server, set `HQ_BENCH_DIR=test-results/hq/pass6/repeat` and `HQ_WINDOWS=8`. Redirect `node tools/hq_bench.mjs pass4 candidate candidate pass4` to a log. Run `node tools/hq_compare.mjs <log-path>` to validate the order, sample count, scale and frame totals.

## Contact and kit

For each of 32 packed clips, the [foot tests](../tests/packedPose.test.ts) sample both ankles at about 60 Hz. The run, walk and approach cycles advance 1.8, 1.32 and 1.9 m respectively. A quiet pair is within 40 mm of ankle rest height or lower and slower than 0.25 m/s. Across 2,596 such intervals the summed horizontal travel after correction fell from 263.62 to 84.79 mm. Worst single-frame drift fell from 3.87 to 2.73 mm. The lock now anchors the first quiet sample immediately, with the existing eased release. The batting pull still accumulates 28.16 mm. Full extension limits reach. Only two running intervals met this definition. The measurement excludes airborne motion, toe pivots, runtime overlays, collisions and direction changes. See the per-clip [before](../test-results/hq/pass6/contacts-before.json) and [after](../test-results/hq/pass6/contacts-after.json) arrays of sample count, raw travel, corrected travel and peak step in millimetres.

At load a 10 mm grid samples the outer leather in bind space. It tucks the trouser fronts and backs of hands below the sampled surface. The batter had 38 cloth and 75 skin violations among 1,669 samples. The keeper had 34 and 71 among 1,633. Both returned zero on recheck before merging and pad slimming. This directional test cannot exclude intersections after skinning or between adjacent fingers. The cuff has paired stitch lines and the knee roll has a darker welt.

## Decisions, coat and handedness

- The first approach presents the new ball. A successful hold before commitment signals dead ball without scoring. A timeout also signals dead ball. A manual second call with one runner home and the other less than 18 cm short can force an early turn. The scorer discounts that leg and preserves physical changes of end. Run-outs and stumpings show the TV check before out. A disallowed dismissal shows TV followed by cancellation. These use the simulator's decision, with no video adjudication or player challenge interface. The tests use controlled match states for rare events.
- An original sleeveless jacket follows the pelvis and neck. It has an open front, bound edges and armholes. At innings end the bowler approaches, the umpire gathers the panel, holds it and hands it over. The jacket follows the receiving hand. The sequence depends on the complete phase remaining visible. It uses keyed folds and IK, with no cloth simulation. Arms, pockets and hem may still intersect in extreme poses.
- The left-handed batter uses the same sampled stance, trigger, weight transfer, leave, clearance correction and hand solve. Reflection happens after foot correction and includes the whole bat. The gaze target is reflected for the solve. Bone names remain in the authored frame. Live tracked and running poses retain their separate handed controls.

The [camera and hash index](../test-results/hq/pass6/frames.json) covers 16 matching pairs of stills and motion sheets. The [local evidence folder](../test-results/hq/pass6/) contains `before` and `fitted` for kit, `decisions-before` and `decisions-after` for signal routing, `plain` and `final` for the handoff, and `jacket` and `final` for left-handed strokes. The decision images inject snapshot decisions. The handoff camera places the recipient in reach. These are controlled render probes. The coat sequence advances 240 ms per cell, the other sheets 80 ms. Earlier coat labels used the ordinary 80 ms interval.

| Installed GLB | Bytes before and after | Triangles before and after |
|---|---:|---:|
| Batter | 5,998,772 | 60,140 |
| Bowler | 5,705,096 | 46,444 |
| Keeper | 5,945,784 | 62,748 |
| Outfield LOD | 3,628,176 | 14,015 |
| Umpire | 5,707,464 | 45,760 |
| Equipment | 912,648 | 17,178 |
| Stadium | 15,548,132 | 309,059 |

The jacket adds 1,972 runtime triangles. No GLBs changed and no Blender or Colab job ran. The [manifest](../assets/manifest.json) and [licence record](ASSET_MANIFEST.md) cover the existing MakeHuman Community, Quaternius, ambientCG and Poly Haven CC0 assets. All additions are original code and geometry. Human live-camera acceptance remains open.

## Pass 6 verification

TypeScript, lint, production build, asset audit, 11 Python asset tests and all four focused bowler action tests passed. Vitest ran with two workers and passed 974 tests with nine skipped. Vite warned about large chunks. The graphics, clearance and grip specs ran individually with one worker. The [graphics run](../test-results/hq/pass6/graphics-budget.log) recorded 155, 196 and 203 calls at scales 0.8, 0.7 and 0.7. [Clearance](../test-results/hq/pass6/batClearance-final.log) and [grip](../test-results/hq/pass6/grip-final.log) sampled 31 positions per hand for stance, eight shots and leave. The worst socket error was 0.759 mm on the pull. Minimum sampled blade clearance was 0.068 mm right and 0.085 mm left, using simplified leg capsules. The mirrored stroke comparison covers pelvis, spine, head, feet, hands and bat toe within 0.1 mm, excluding free-running idle frames. An initial JSON import error and a dev-server reload interrupted the first two spec attempts. Both reruns passed.

## Pass 5 archive

## Movement references studied before implementation

- [Batting biomechanics review, University of Canberra](https://researchsystem.canberra.edu.au/ws/files/5520362/Are_current_coaching_recommendations_for_cricket_batting_technique_supported_by_biomechanical_research.pdf) and [Discovery coaching manual, batting](https://www.discovery.co.za/microsites_za/vitality_schools/web/linked_content/pdfs/for_coaches/cricket_coaching_manual.pdf#page=17). Start balanced with flexed knees and both eyes tracking the release. The head can translate with the stride. Keep its orientation quiet through impact. Move into the drive, shorten the defensive finish, take the cut and pull back and across, and lower the base for the sweep. Let the loft finish high and withdraw the blade on a leave.
- [Worthington et al., fast bowling](https://pubmed.ncbi.nlm.nih.gov/22813926/) associate faster deliveries with a quicker approach, straighter front knee and delayed bowling arm. Preserve the bound, back-foot contact, front brace and trunk flexion in that order. [Devon Cricket, spin framework p. 10](https://www.devoncricket.co.uk/userfiles/Pathway/Talent%20Development%20Framework.pdf#page=10) stresses gathering toward the target and carrying rotation through the pivot. Use less momentum for medium pace. The 15 degree extension and 150 degree landing checks are project constraints.
- [NZC advanced coaching, p. 55](https://play.nzc.nz/sites/default/files/2024-09/NZC_E-Manual_Interactive_ADV%20DEV%20UPDATED.pdf#page=55), [WA assessment, p. 12](https://k10outline.scsa.wa.edu.au/__data/assets/pdf_file/0011/196724/Physical-Education-Performance-Assessment-Support-Material-Cricket.PDF#page=12) and [Discovery, keeping](https://www.discovery.co.za/microsites_za/vitality_schools/web/linked_content/pdfs/for_coaches/cricket_coaching_manual.pdf#page=38). Slips start low with relaxed hands. Ring fielders attack ground balls and move through the pickup toward the throw. At the boundary get under the flight, present a cup and absorb the ball once. Keep gloves low when standing up to spin, rise with the bounce and bring the secured ball back to the bails.
- [ICC clause 2.13](https://www.icc-cricket.com/news/mens-t20i-match-clause-2-the-umpires) and [ICC playing handbook, TV referral](https://images.icc-cricket.com/image/upload/prd/enmmskjf15uc5b8q6o4l.pdf#page=139). Distinguish an upright index for out from an open raised hand for bye and two raised arms for six. Sweep across the chest for four. Extend one arm for no-ball and both for wide. Touch a raised knee for leg-bye and the near shoulder for short run. Cross and separate wrists low for dead ball, touch opposite shoulders for revocation, present the new ball overhead and trace a TV rectangle for referral. Leave a readable hold for the scorers.

These sources informed the motion design. No imagery, motion data or likenesses were imported.

## What changed on feature/hq-models

The starting point was `ea84feb`. The changes use the existing character meshes, clip timelines and named joints. Three.js applies the extra poses after sampling and before grip and ground correction. There was no Blender job, Colab VM or asset installation in this pass. All five packed files stayed below 6,000,000 bytes.

| Character | Bytes before and after | Triangles before and after |
|---|---:|---:|
| Batter | 5,998,772 | 60,140 |
| Bowler | 5,705,096 | 46,444 |
| Keeper | 5,945,784 | 62,748 |
| Outfield LOD | 3,628,176 | 14,015 |
| Umpire | 5,707,464 | 45,760 |

The [manifest](../assets/manifest.json) and [licence record](ASSET_MANIFEST.md) still apply. The MakeHuman Community system assets and Quaternius rig are CC0 1.0. The project owns the procedural kit details and animation adjustments. The new-ball signal reuses the match ball. The unchanged asset counts above exclude instances and shadow draws.

### Matched views

The [local gallery](../test-results/hq/pass5/index.html) contains 48 pairs. Each pair includes a still and a 16-frame sheet for each version. The [camera file](../test-results/hq/pass5/cameras.json) fixes the target and camera position. The [index](../test-results/hq/pass5/frames.json) records the two stages and four SHA-256 hashes for each view. All 192 files decoded and passed size and contrast checks. Run `node tools/hq_pass5.mjs review` to sample the current build on port 45173. The gallery builder uses the retained stage directories. The PNG buffer is 520 by 700 with a square projection. The gallery and comparison sheets restore the square aspect.

![Batter face and grille, keeper pads, bowler, slip, umpire, boots and glove rolls. Before left and after right.](hq/pass5-models.jpg)

The most visible portrait change is the darker steel grille. The shell has a sharper highlight. Glove tips end in flatter caps, and the upper keeper strap sits closer to the guard. Outfield sleeves lose their fabric normal map over exposed arms. Stubble varies by slot. The nape edge, lips, eye sockets, compressed folds near the knees and waist, and sole welts have small local adjustments. Shoulder and pad silhouettes are still angular. The fielders share one face mesh and short sleeves still use the tapered garment surface.

![Seven motion comparisons. Each pair shows earlier frames above and revised frames below.](hq/pass5-motion.jpg)

The pairs show the trigger, medium delivery, leave, high catch, leg-bye, TV referral and ready-to-run-to-pickup transition. Each column advances 80 ms. Full sheets run from 0 to 1,200 ms, so longer actions can continue beyond the sheet. The harness directly samples the render methods, without real-time playback, scoring, live camera input or a simulated match. The low and high targets are controlled pose probes. The movement comparisons use the preceding stage, with an idle stand for previously unavailable signals, a guard for leave and the pace clip for medium.

### Motion decisions and remaining gaps

1. **Stances.** Shoulder loading and a second lift overlay the existing side-on stance, bent knees and tap. The hand solve follows the trigger. The keeper presents both gloves and reaches farther forward for spin. The simulation still controls how close the keeper stands. Square leg scans across the crease. The end umpire leans in to watch. The run-up adds a stride-driven shoulder rhythm.
2. **Bowling.** Fast and medium use different timing between back and front contacts, with less arm and trunk load at medium pace. Spin adds a stronger pivot and opposite wrist rolls. The adjustments return to the calibrated pose at release. Medium shares the pace base. The new tests sample the augmented arms at 240 Hz and check the baked knee at plant. They exclude the live world-space ankle correction.
3. **Batting.** Forward or rearward trunk movement follows the existing stride. The head keeps its sampled orientation during the extra turn. The shoulder finish differs for drives, cut, pull, sweep, defence and loft. A manual leave lifts and withdraws the bat from a back-foot preparation. These are right-handed clip refinements. Left-handed procedural and camera-driven batting retain their existing paths.
4. **Fielding.** The reach uses the incoming ball and then the recorded catch or collection location. The hands close and give once. A high take extends the legs. A held ball sits between the middle knuckles during a two-handed take and follows the throwing hand thereafter. The ready, chase, dive, pickup, throw and stumping poses have extra trunk movement or grip changes. Run-outs reuse the timed throw. Existing capped yaw, ball tracking and backpedal behaviour remain. Reach limits can still separate the ball and gloves, especially after a dive. The checks do not establish a clean take on every possible trajectory.
5. **Officials.** Twelve signals use hand targets, finger shapes and timed holds. Match outcomes drive four, six, out, wide, no-ball, bye and leg-bye. Dead ball, short run, new ball, cancel and TV can be shown through `showUmpireSignal` or inspection. A routine end of play does not automatically warrant a dead-ball gesture. No new umpiring decisions or scoring rules were added. Idle gestures flex the counter thumb, smooth a shirt pocket and touch the brim. There is no separate coat, garment transfer or mechanical clicker simulation.
6. **Transitions.** Takes and pickups blend over 65 ms, runs, bowling, dives and throws over 105 ms, umpire calls over 125 ms and returns to ready over 210 ms. Most other changes retain 160 ms. A near-straight knee borrows the previous bend plane. The lock eases off as a foot leaves its anchor. The blend sheet shows a fixed-root transition. It cannot prove zero sliding during every running stride. Human live-camera acceptance remains open.


### Performance and verification

| 1280 by 720 | Scale | Calls | Rendered triangles | Median frame time |
|---|---:|---:|---:|---:|
| Performance | 0.85 | 154 | 468,203 | 16.7 ms |
| Balanced | 0.7 | 194 | 928,084 | 16.9 ms |
| Ultra | 0.7 | 201 | 1,354,081 | 49.9 ms |

The [graphics-budget spec](../test-results/hq/pass5/final-graphics-budget.log) measured 99 calls of Ultra headroom. In separate three-second windows at fixed scale 0.7 the [baseline](../test-results/hq/pass5/perf-before.log) measured 16.7 / 16.7 / 16.7 ms and 180 / 180 / 180 frames. The [first repeat](../test-results/hq/pass5/perf-after.log) measured 16.7 / 16.8 / 33.2 ms and 141 / 119 / 111 frames. The first repeat was slower.

I ran both versions in the same headless Chrome session, one page at a time, with fixed scale 0.7, daylight and the same broadcast camera. The comparison reads the source snapshot at `ea84feb` through Vite and uses the same installed GLBs. All but one of the paired three-second windows had a 16.7 ms median. The middle Pass 5 window in the reverse run measured 16.8 ms. Counts show the variation that the median hides.

| Trial | Order | Pass 4 frames | Pass 5 frames |
|---|---|---|---|
| [Initial](../test-results/hq/pass5/pair.log) | 5 then 4 | 150 / 144 / 147 | 128 / 123 / 131 |
| [Bone updates and crowd](../test-results/hq/pass5/optimized.log) | 4 then 5 | 153 / 141 / 147 | 127 / 141 / 153 |
| [Culling bounds](../test-results/hq/pass5/cull.log) | 5 then 4 | 156 / 157 / 173 | 149 / 153 / 176 |
| [Final distance level](../test-results/hq/pass5/distance.log) | 4 then 5 | 150 / 143 / 173 | 124 / 128 / 172 |
| [Final reverse](../test-results/hq/pass5/reverse.log) | 5 then 4 | 147 / 145 / 155 | 129 / 121 / 141 |

**Performance throughput remains below the target.** Across the two final comparisons Pass 5 delivered 815 frames to Pass 4's 913, about 10.7% fewer. These are requestAnimationFrame counts on this laptop. They do not isolate CPU and GPU costs or predict other devices. A [discarded ready-pose cache experiment](../test-results/hq/pass5/cached.log) delivered 375 versus 441 frames and was removed. [Saved measurements and camera metadata](hq/pass5-evidence.json) accompany the images.

The extra rotations now update ancestor chains on demand. Shared conservative culling bounds avoid recomputing bounds from posed vertices. Performance skips the new outfielder beard shader at load, uses a lower-index spectator mesh from field cameras and simplifies players beyond 24 m. Crowd density, pose frequency, near geometry and the broadcast camera stay the same. The extra level can visibly switch during zooms. The final fixed-scale scene submits 93,622 fewer triangles, with the same 154 calls.

To repeat the comparison on the existing server, set `HQ_BENCH_DIR=test-results/hq/pass5` and `HQ_PERFORMANCE_ONLY=1` and run `node tools/hq_bench.mjs pass4 candidate`. Swap the arguments for the reverse order. The benchmark uses the lobby overlay and fixed camera. It does not measure a full rally.

### Final checks

TypeScript, lint, the production build, the packed asset audit and all 11 Python asset tests passed. Vite warned about minified chunks larger than 1,000 kB. Vitest with two workers passed 915 tests and skipped nine, including passing coverage for the original bowler limits, the four runtime delivery variants, foot locks, pose transitions, grip IK and seeded fielder facing. The three Playwright specs ran separately with one worker. All five tests passed. [Clearance](../test-results/hq/pass5/final-batClearance.log) included stance and [grip](../test-results/hq/pass5/final-grip.log) covered the same nine actions as clearance, with 31 samples each. Both now include cut, back-foot defence and leave. These tests cover sampled capsules and sockets. They cannot establish photorealism, zero surface intersections or live-camera accuracy. The [check status](../test-results/hq/pass5/status.txt) and logs are local.

---

# HQ cricket models · pass 4

## Broadcast performance

The comparison uses the same laptop, headless Chrome, daylight, 1280 × 720 viewport, fixed 0.7 render scale and the graphics-budget camera at (0, 7.5, −34) looking at (0, 0.8, 9). Each entry contains three consecutive three-second requestAnimationFrame medians in milliseconds. Frame counts are in parentheses. A 60 Hz display rounds many different workloads to 16.7 ms.

| Tier | main · eb1e2c2 | Pass 3 · 7ddf6ef | Pass 4 · 85e4c4d |
|---|---|---|---|
| Performance | 16.7 / 16.7 / 16.7 (180 / 180 / 180) | 16.7 / 16.7 / 16.7 (180 / 180 / 180) | 16.7 / 16.7 / 16.7 (179 / 180 / 180) |
| Balanced | 16.7 / 16.7 / 16.7 (158 / 159 / 156) | 16.7 / 16.8 / 33.3 (155 / 117 / 102) | 16.8 / 16.8 / 16.7 (120 / 125 / 134) |
| Ultra | 50.0 / 50.0 / 50.0 (63 / 61 / 63) | 66.7 / 66.7 / 66.7 (43 / 46 / 47) | 50.0 / 33.5 / 33.5 (67 / 67 / 74) |
| Balanced repeat | 33.3 / 16.8 / 16.9 (110 / 120 / 117) | — | 16.7 / 16.7 / 16.7 (135 / 139 / 143) |
| Ultra repeat | 50.0 / 50.0 / 50.0 (58 / 63 / 61) | — | 33.4 / 33.4 / 33.4 (75 / 78 / 82) |

**Ultra improved consistently.** The median of the three window medians fell from 66.7 to 33.5 ms, then measured 33.4 ms against 50.0 ms on main in the paired repeat. Calls fell from 262 to 201 and triangles from 2,959,789 to 1,354,081.

**Balanced met the median target in the paired repeat.** The initial pass 4 run measured 16.8 ms against the earlier 16.7 ms reference. In the paired repeat it measured 16.7 ms against 16.9 ms on main. Across both sets of three windows the branch delivered 796 frames against 820 on main. The repeat supports median parity, but sustained throughput parity is uncertain. Balanced fell from 255 to 194 calls and from 1,993,512 to 928,084 triangles. Performance held 16.7 ms throughout and dropped from 215 to 154 calls and from 1,054,176 to 561,825 triangles.

The baseline paired main and pass 3 in tier order. The finished branch ran separately with the same harness. A final paired repeat reversed the order, running the candidate first and main second in one Chrome session. [All 48 windows](hq/pass4-timings.json) include scale, calls, triangles and frame counts. Run `node tools/hq_bench.mjs main candidate` on the 45173 dev server to repeat the comparison. It reads the pinned Git tree into an ignored folder, loads the reference modules through Vite and intercepts all seven changed GLBs. No branch switch is involved. [Baseline](../test-results/hq/pass4/base.log), [LOD trial](../test-results/hq/pass4/lod.log), [final](../test-results/hq/pass4/after.log) and [packed mesh survey](../test-results/hq/pass4/survey.log) are local.

### Where the work went

The full keeper grew from 39,822 to 62,748 triangles and from nine to fourteen material groups. Each of two batters gained 10,488 triangles. Counting the bowler, both umpires and the nine slightly lighter outfielders, that adds 42,294 skinned triangles before shadows. The HQ branch submitted 56,902 more rendered triangles on Performance and 115,468 more on the shadowed tiers in the reference view. The extra passes amplify geometry cost. The character textures still peak at 2048 px, with about 4 MB more compressed image data across the five files. The matches already used merged meshes, shared clips, a single shadow proxy per caster and no outfielder sun shadows.

The new distance levels reuse vertex buffers, skin weights and crowd animation coordinates. Meshoptimizer from the installed Three.js package builds smaller index lists once per shared model. Beyond 16 m the renderer skips eye, trim and strap groups and simplifies the remaining surfaces. The sun uses the simplified indices even for near actors. Inside a 45 m ground radius the spectators use fewer triangles at the same seating density. The number of fielders and animation updates is unchanged. Two Basis workers handle texture loading and are released when loading ends. No change to dynamic resolution or frame sampling drives the comparison.

With only the geometry changes, the three Balanced windows were 33.3, 16.7 and 16.7 ms. Ultra measured 50.0, 33.5 and 33.5 ms. These results support reducing geometry and material submissions. They do not isolate GPU time per shader or distinguish thermal throttling from other system load. The crowd reduction offsets costs shared with main.

## Protection and fit

![Keeper pad, keeper gloves and batting grip, pass 3 left and pass 4 right](hq/pass4-guards.jpg)

The lower guard stays pinned to the calf. Between 405 and 570 mm bind height a smooth blend moves the crown, straps and buckles toward the thigh, up to 72% thigh influence. A decoded Keep_Rise test compares the left and right crowns to rigid attachment at both endpoints. Glove fitting narrows the rolls around each finger axis and shortens and tapers the cuffs on both rigs. Middle-finger thickness drops by 24% and cuff height by 16% in the sampled sections. Grip joints and bat geometry are unchanged.

## Outfielders

![Slip pair and close view of the reshaped hat, before on the left](hq/pass4-squad.jpg)

Nine stable slots vary stature from 95.5% to 106.5% and build from 93% to 109%. The existing skin tints also drive the forearm colour. Three sleeve lengths, longer or shorter hair at the nape and three banded sun hats distinguish the silhouettes. The hat uses the cap crown and a widened lower ring. The sleeve tapers into an exposed forearm because the LOD has no arm beneath it. These variations use the existing material groups. In the fixed view the LOD trial and final squad both submitted 154, 194 and 201 draws respectively.

The [saved cameras](../test-results/hq/pass4/cameras.json) and [25 frame hashes](../test-results/hq/pass4/frames.json) cover the local [baseline](../test-results/hq/pass4/baseline/), intermediate [pads](../test-results/hq/pass4/pads/) and [hands](../test-results/hq/pass4/hands/), and [final views](../test-results/hq/pass4/final/). Each paired crop uses identical camera coordinates and bounds. Idle motion can shift the pose. All model edits happen on the existing licensed meshes at load or draw time. No new sources, packed file changes, Blender runs or Colab sessions were needed.

## Verification and limitations

TypeScript, ESLint, the production build, 11 Python asset tests and the GLB audit passed. Vitest with two workers passed 905 tests and skipped nine. Vite warned about minified chunks over 1,000 kB. All five Playwright tests passed, one spec at a time with one worker. The standard graphics-budget run recorded Performance at 16.7 ms (scale 0.9), Balanced at 16.7 ms and Ultra at 33.5 ms (both scale 0.7). The bat-clearance and grip specs passed their sampled tolerances. See [verification logs](../test-results/hq/pass4/verify/) and the [paired repeat](../test-results/hq/pass4/pair.log).

The strap edge can look sharp in a deep crouch. Fingertips remain rounded, and sampled grip sockets cannot rule out surface intersections. Close-ups still reveal cloth detail on the exposed forearms and a squared hairline. The slips share the ready animation. Hard LOD transitions can pop, especially during camera cuts, and distant eyes lose detail. Human live-camera acceptance remains open.

---

# HQ cricket models · pass 3

The clearest close-up changes are the visible eyes on the umpire and slip fielder, cleaner cap edges and more distinct glove fingers. From the match camera the differences are smaller. The fielders share a team palette, with different caps, shoulder panels and sleeve bands. The boot shadows and highlights are easiest to see in the detail views.

![Fielders in orange, boot contact, helmet, red ball and match view, before on the left and after on the right](hq/pass3-ground.jpg)

### How to read the comparisons

Each row uses the same saved camera on both sides, with the earlier frame on the left. The browser captures use 960 × 720, a 36° vertical field of view, Ultra daylight and fixed render scale. Idle motion can change the pose slightly. The match sheet compares the fitted characters before and after the rendering changes, except for the orange team row. That row starts at the pass 2 baseline because the intermediate capture reverted to whites. It also includes the portrait changes.

The [local gallery](../test-results/hq/pass3/index.html) includes the full baseline and final sets, [camera coordinates](../test-results/hq/pass3/cameras.json) and [frame hashes](../test-results/hq/pass3/frames.json). All 192 indexed PNGs decoded and passed a contrast check. They include 35 Colab Cycles views of the five fitted character masters at 432 × 432, two samples each. These show the rest meshes before meshopt and browser shading. Both saved Colab stop logs confirm termination. The comparison sheets and inventory are committed. Full-resolution frames and logs stay in the local results folder.

### Footwork and guards

The straight drive, cover drive and forward defence have shorter front steps. All nine batter clips were rebaked. At 42% progress, the distance between foot bones fell from 1.088 to 0.989 m on the straight drive and from 1.164 to 1.068 m on cover. These are three-dimensional separations, including the width of the stance. The idle base remains about 0.396 m.

![Straight and cover drives before and after the shorter step](hq/pass3-stride.jpg)

The pad crowns curve back toward the knee. Blending the upper guard into the thigh lets it follow flexion while the bottom stays attached to the shin. Running `node tools/hq_guards.mjs` on the packed meshes found 575 blended vertices per batter pad with a peak thigh weight of 0.52. The keeper had 2,395 left and 2,400 right, peaking at 0.37. The sweep and crouch use the baseline and guard-stage meshes.

![Sweep and keeper crouch before and after guard weighting](hq/pass3-guards.jpg)

### Faces, hands and fit

The portrait pass changed temple and jaw width, chin, nose, brow, ears and skin colour by role. The eye area deforms with the face. Restoring the umpire UVs and removing the opaque lens on the outfield LOD brought back visible irises. These five rows start at the baseline.

![Batter, keeper, bowler, umpire and slip portraits](hq/pass3-faces.jpg)

The next pass narrowed the glove shell between fingers, tapered bare fingertips and aligned the piping with individual finger creases. The rows compare the portrait and hand stages.

![Keeper gloves, batter grip and bowler fingers](hq/pass3-hands.jpg)

The fit pass inset hidden chest skin, kept the shirt and trousers joined and extended the cropped hair edge inside the cap. The rows compare the hand and fitted stages.

![Cap edge, bowler hair, batter shirt and keeper crouch](hq/pass3-fit.jpg)

### Match rendering

The fielding shirts reuse their fabric shader and texture maps. Three trim patterns and four cap colours vary by slot without adding geometry or logos. Neighbouring spectator bays favour different colours. One instanced draw handles body, nearby sole and ball shadows. With sun shadows enabled, the ball contact fades out by 0.7 m. Detailed helmets use a clear coat. Lower leather roughness sharpens the highlight while retaining the existing scuffed hemisphere. The bat, ball and stadium GLBs are unchanged.

### Packed assets and licences

| GLB | Pass 2 bytes | Pass 3 bytes | Pass 2 triangles | Pass 3 triangles |
|---|---:|---:|---:|---:|
| Batter | 5,987,472 | 5,998,772 | 60,140 | 60,140 |
| Keeper / fielder | 5,926,776 | 5,945,784 | 62,748 | 62,748 |
| Bowler | 5,704,972 | 5,705,096 | 46,444 | 46,444 |
| Umpire | 5,707,392 | 5,707,464 | 45,760 | 45,760 |
| Outfield LOD | 3,628,128 | 3,628,176 | 14,995 | 14,015 |
| Equipment | 912,648 | 912,648 | 17,178 | 17,178 |
| Stadium | 15,548,132 | 15,548,132 | 309,059 | 309,059 |

The [pass 3 inventory](hq/pass3-inventory.json) counts each mesh once and lists texture dimensions, compression, clips and SHA-256 hashes. The bat contributes 5,210 triangles and the ball 6,528. Removing 980 triangles from each of nine outfield instances saves 8,820 triangles in the measured broadcast view before any changes in visible shadow instances.

No new external sources were introduced. The MakeHuman Community system pack and Quaternius Universal Base Characters rig are CC0 1.0, including the sources used for the outfield LOD. The existing ambientCG ground scans and Poly Haven skies are CC0. The kit patterns, equipment, mesh adjustments and animation changes are original project work. See the [licence record](ASSET_MANIFEST.md) and [source URLs, authors and hashes](../assets/manifest.json).

### Final checks on 41fc3d2

TypeScript, ESLint, the production build, the packed asset audit and all 11 Python asset tests passed. Vitest ran with two workers and reported 902 passed and 9 skipped. Vite warned that some minified chunks exceed 1,000 kB. The three Playwright specs ran separately with one worker each. All five browser tests passed. The [local verification folder](../test-results/hq/pass3/verify/final/) contains the logs and separate HTML reports.

The minimum sampled blade clearance was 0.29 mm in stance, within the test's 5 mm tolerance. The largest bottom-hand error was 0.73 mm on the pull against a 20 mm limit. Both specs sampled 31 positions for each of straight, cover, pull, sweep, defend and loft. Clearance also sampled stance.

| Broadcast tier | Calls before → after | Triangles before → after | Scale before → after | Median ms before → after |
|---|---:|---:|---:|---:|
| Performance | 215 → 215 | 1,062,996 → 1,054,176 | 0.8 → 0.7 | 16.7 → 33.2 |
| Balanced | 255 → 255 | 2,002,312 → 1,993,512 | 0.7 → 0.7 | 16.8 → 33.3 |
| Ultra | 262 → 262 | 2,968,589 → 2,959,789 | 0.7 → 0.7 | 33.5 → 66.6 |

All three 1280 × 720 budget runs were slower than the saved baseline. Ultra stayed 38 calls below 300. To check Performance at equal resolution, a second comparison used one Chrome session, the same broadcast camera, fixed scale 0.7 and three consecutive three-second windows per build. The browser loaded the earlier stadium and character material code and five GLBs from `485f0ac`, then the installed `41fc3d2` files. Both versions recorded 16.7 ms in all three windows. Frame counts were 157, 146 and 156 before and 180, 176 and 175 after. This repeat showed no Performance median regression. Timing varied between runs, and the Balanced and Ultra slowdowns remain unconfirmed at sustained load. See [the fixed-scale log](../test-results/hq/pass3/verify/final/compare.log).

### Remaining limitations

The slips still share a body and ready pose. Caps and helmet fittings have hard edges, the glove rolls remain bulky and the cover stance is still wide. The keeper pads can look rigid in a deep crouch. The boot contact is a soft approximation, and the red ball stays bright for visibility. A matched still cannot establish collision-free motion. The browser checks sample specific strokes and use simplified leg volumes and grip points. Human live-camera acceptance remains open.

## Pass 2 archive

The left image in each comparison is the end of pass 1. The right image uses the shipped pass 2 assets and shaders. Cameras match, though the idle rock, sky and exact frame can vary. Studio strips show the separate Colab Cycles masters in rest pose, **before** the eye-shell removal, shirt tuck, keeper correction, compression and game shading. Use the browser images to judge the final look.

![Broadcast comparison](hq/game.jpg)

## 1. Audit and installed budgets

The pass 1 close-ups showed white eyes, speckled brows, high shoulders, overexposed mitts and repeated kits. At broadcast distance the outfield stripes and the pitch transition mattered more than pores or individual stitches. The changes below concentrate on those two distances.

| Installed GLB | Before bytes | Final bytes | Before triangles | Final triangles | Clips |
|---|---:|---:|---:|---:|---:|
| Batter | 4,322,520 | 5,987,472 | 49,652 | 60,140 | 9 |
| Keeper / fielder | 4,555,680 | 5,926,776 | 39,822 | 62,748 | 13 |
| Bowler | 4,275,964 | 5,704,972 | 41,408 | 46,444 | 3 |
| Umpire | 4,429,980 | 5,707,392 | 44,672 | 45,760 | 7 |
| Outfield LOD | 3,628,128 | 3,628,128 | 14,995 | 14,995 | shared |
| Equipment | 313,908 | 912,648 | 8,998 | 17,178 | — |
| Stadium | 18,639,456 | 15,548,132 | 307,443 | 309,059 | — |

Counts sum the unique mesh primitives once per GLB. Instances, shadows and postprocessing change the frame totals. The [packed inventory](hq/inventory.json) includes each image dimension, byte count, mesh, animation, required extension and GLB hash. Run `python tools/hq_audit.py` to check the installed hashes, compression and budgets.

## 2. Equipment

The 5,210-triangle bat replaces the 1,322-triangle model. The section loft keeps the physics pivot, 965 mm length, 108 mm width, 64 mm maximum section and 40 mm edges. A 45-rib grip overlaps the exposed cane. The dark toe uses the rubber material. The rear sticker is unbranded. Willow colour, normal and roughness use 1024² maps with bent grain and knots. Grip relief uses 512² maps.

![Willow and grip comparison](hq/bat.jpg)
![Bat studio views](hq/studio-bat.jpg)

Both balls use one 6,528-triangle mesh, previously 2,236. The 36 mm physics radius remains unchanged. The rolled seam rises 0.32 mm and the six rows of 64 loops reach 0.44 mm above the sphere, giving a maximum envelope of 72.88 mm. Quarter joins, pores and asymmetric wear use 512² maps. The game tints the leather and retains its distance visibility treatment.

![Red ball comparison](hq/ball.jpg)
![Red ball studio views](hq/studio-ball.jpg)
![White ball comparison](hq/white.jpg)
![White ball studio views](hq/studio-white.jpg)

## 3. Batter and keeper

The Colab rebuild retains the joint names and adds skinned protection, insteps, fasteners, cuffs and stem guards. The low stance retains a 39.6 cm foot span. The sampled straight-drive backlift peaks at 0.18 progress. At 0.42, the stride is 108.8 cm across the feet, down from 120.7 cm. The stride still looks long from the side.

![Batter comparison](hq/batter.jpg)
![Batter studio views](hq/studio-batter.jpg)
![Bowler-end stance](hq/stance.jpg)
![Straight drive at contact](hq/drive.jpg)

The keeper has short guards and padded, webbed mitts. The packing step lowers each clavicle by 0.32 radians and counter-rotates the upper arm to retain palm orientation. A smooth release returns to the baked pose through the rise. Over 61 samples per clip, the crouch head joint sits 136–144 mm above the shoulders versus 85–92 mm immediately before correction. Wrist spacing drops from 210–217 mm to 181–189 mm. Both versions finish the rise at 1,020 mm wrist height. [Decoded measurements](hq/keeper.json) come from `node tools/hq_keeper.mjs` with the previous packed keeper as the optional reference.

![Keeper comparison](hq/keeper.jpg)
![Keeper studio views](hq/studio-fielder.jpg)

The gloves use a matte finish, muted cuffs, darker piping and filtered leather grain. The bind-space mask separates the keeper's pads from the gloves even though they share a material. The fingers read more clearly in sunlight. The mitts still have rounded fingertips and the pad tops can look angular when the knees spread.

### Fabric and faces

The 2048² garment normal and cream colour maps carry the main cloth detail. On the full models, bind-space folds at the elbow, armpit, waist and knee modulate colour, roughness and the posed normal. The weave fades with pixel coverage and the gradient is limited at grazing angles. Trousers are slightly darker than shirts. The extra garment treatment is selected at load for Balanced and Ultra, with the batter shirt also detailed on Performance. Outfield LODs retain simpler fabric.

Removing the opaque lens island exposes the textured iris. Glossy eyes, blended brow and lash cards, socket shading, warmer cheeks and fingertips supplement the 2048² skin colour. Stubble density varies by role, from light on the batter to strongest on the bowler. This is a material setting. There is no new customization menu. The shared facial base, hairline aliasing and occasional clothing intersections are still visible close up.

## 4. Bowler and umpire

The bowler uses a leaner, more muscular build, a contrasting wristband, lacing, soles and studs. Run-up, pace and spin clips were rebaked. The umpire uses an older, heavier build, wide brim, shirt pockets, buttons and a counter. The clasped hands largely hide the counter. The seven umpire clips remain in the packed file.

![Bowler comparison](hq/bowler.jpg)
![Bowler studio views](hq/studio-bowler.jpg)
![Bowler release](hq/delivery.jpg)
![Umpire comparison](hq/umpire.jpg)
![Umpire studio views](hq/studio-umpire.jpg)

## 5. Fielders

The earlier fielding change in `2f8f112` remains in place. The simulation separates torso yaw from travel, limits rotation to 540°/s and favours ball bearing during chases. Backpedalling and lateral steps follow distance travelled. Nine outfielders share the lighter mesh and use the full file's clips. The still shows the slip pose. Seeded tests cover chase facing.

![Slip ready pose](hq/slip.jpg)

## 6. Ground

The new 160-segment outfield has a 14 mm rise near the edge. The 2048² mowing atlas widens passes from 2.8 to 4.4 m and fades them into an oval collar. The fine grass scan uses warped coordinates. The baked maps provide the boundary fade and dry cracks, avoiding duplicate shader effects. Warm clay, landing gouges and crease wear affect the 1024 × 2048 pitch maps. The simulation still adds local footmarks. Painted lines remain geometry. The installer replaces the playing surface in the V3 stadium and retains its stands and 4096² lightmap. The shell remains meshopt compressed. Replacement surface primitives use ordinary accessors. The install starts from the V3 file to prevent repeated appends.

![Pitch and boundary detail from the ground pass](hq/ground.jpg)
![Ground studio views](hq/studio-ground.jpg)

## 7. Packing and verification

The Colab CPU job builds PNG-backed Blender masters, bakes the clips and encodes KTX2 textures. The local character pipeline runs `tools/colab/fit_hq.py`, then `node tools/strip_glb.mjs input.glb output.glb` with `--keeper` only for the full fielder, and installs through `tools/colab/install_assets.py`. The strip step removes redundant channels and keys and packs meshopt buffers. The filtered skin roughness mip is 512². Skin normals remain 1024² except on the keeper, where retaining the 512² mip chain saves 737,040 bytes. The LOD is unchanged. Repacking all four full characters and equipment from the saved inputs reproduced all five installed SHA-256 hashes.

### Sources

The [licence record](ASSET_MANIFEST.md) and [machine-readable manifest](../assets/manifest.json) record source links, authors and hashes. MakeHuman Community's CC0 system pack supplies the human assets and Quaternius Universal Base Characters supplies the CC0 rig source. The ground uses ambientCG Grass001 and Ground037 under CC0 1.0. Existing Poly Haven skies are CC0. Equipment, additional geometry, finishes and animation work are original project work. No team branding or player likeness was used.

### Checks on the installed files

TypeScript (`npx tsc --noEmit -p .`), ESLint, `npm run build` and all 11 Python asset tests passed. Vite warned about chunks above 1,000 kB. `npm test -- --maxWorkers=2` ran Vitest with 901 passed and 9 skipped. This includes the bowler elbow and knee checks and grip IK. Playwright ran one spec at a time with one worker. Bat clearance and grip passed, as did all three graphics tiers.

| 1280 × 720 broadcast | Calls before → after | Triangles before → after | Median ms before → after |
|---|---:|---:|---:|
| Performance | 205 → 215 | 997,274 → 1,062,996 | 33.3 → 16.8 |
| Balanced | 243 → 255 | 1,910,860 → 2,002,312 | 50.0 → 33.4 |
| Ultra | 250 → 262 | 2,877,137 → 2,968,589 | 66.7 → 33.5 |

Each sample spans three seconds at render scale 0.7. Performance drew 65,722 more triangles and 10 more calls. Its measured median did not regress in this run. Timing depends on machine load and frame scheduling, so these samples cannot establish a sustained speedup or parity across devices. Ultra has 38 calls of headroom below 300.

The Colab job completed with no failed stages. The CLI confirmed session termination. All 150 indexed PNGs decoded and passed a flat-image check, including the 50 Cycles frames. The [local evidence gallery](../test-results/hq/pass2/index.html) links the full-resolution browser angles, pose pairs, detail crops and studio views. Local logs are in `test-results/hq/pass2/verify`. The comparison sheets, inventory and keeper measurements in this document travel with the branch. No human live-camera acceptance was performed.
