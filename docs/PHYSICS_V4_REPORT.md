# Physics V4 report (Sai's 8-step plan), 2026-12-12

Branch `feature/physics-v4` (from `feature/graphics-v3`). One commit per step; all physics / engine tests green after
each. Jolt (already in packages/cricket/jolt.ts since Physics V3) is the rigid-body engine; no packages were added.

## How it was measured

`tools/physbaseline.ts` (run: `node --experimental-transform-types --import ./tools/ts-resolve.mjs tools/physbaseline.ts 300`):
- Launch check: a ball struck straight down the ground from the batter at 22 / 26 / 30 m/s and 5-45 deg (carry,
  total distance, rope reached).
- 300 seeded deliveries on club with keyboard-equivalent strokes, through the real engine (Jolt wicket world, stroke model), one long
  game: shot, power and timing (+-120 ms) from a fixed seed. About 92-100 of the 300 are leaves (swing() refused the
  stroke: out of reach or outside the timing window), so each run is ~200 strokes; the seeded plan is identical in
  every run, so the steps compare like for like. This replaces 300 strokes through tools/playfeedback.mjs in
  the browser (about 2 hours on this laptop for the same engine); results are in docs/physics/*.json.

| After | 4s | 6s | Wickets (bowled / lbw / caught / run-out) | Runs per ball | Exit speed median / p90 (m/s) |
| --- | --- | --- | --- | --- | --- |
| baseline | 23 | 19 | 86 (49 / 13 / 22 / 2) | 0.98 | 26.2 / 32.8 |
| 1 drag | 28 | 21 | 74 (41 / 13 / 18 / 2) | 1.06 | 26.3 / 35.2 |
| 2 swing | 35 | 19 | 79 (46 / 9 / 21 / 3) | 1.09 | 25.8 / 34.5 |
| 3 bounce | 31 | 21 | 70 (39 / 9 / 21 / 1) | 1.11 | 25.5 / 35.0 |
| 4 Magnus | 27 | 21 | 73 (43 / 9 / 19 / 2) | 1.06 | 25.5 / 35.1 |
| 5 bat | 27 | 21 | 73 | 1.06 | 25.5 / 35.1 |
| 6 loop | 27 | 21 | 73 | 1.06 | 25.5 / 35.1 |
| 7 laws | 27 | 21 | 73 | 1.06 | 25.5 / 35.1 |
| 8 fielders | 27 | 21 | 74 (44 / 9 / 19 / 2) | 1.05 | 25.5 / 35.1 |

Steps 5-7 do not change these keyboard strokes: keyboard play uses stroke.ts's face (step 5 is the live camera bat),
step 6 is rendering / collision shape, and step 7's edge cases (a bail falling back, a six over the rope that comes
back) did not occur in these 300 balls. Launch check after step 1: 26 m/s at 5-15 deg no longer reaches the rope
(74-78 m), 25 deg and up does; 30 m/s at 35 deg carries 62.2 m (65.9 m before).

## What was already there (code vs the plan's description)
- Drag, wind, Magnus, swing and reverse swing, and an impulse bounce existed (Physics V2 / V3); the plan's steps became
  refinements of them. The live bat (livebat.ts) already had a free-body effective mass, position-dependent
  restitution and Coulomb friction (mu 0.35), and its rebound already peaked 16 cm from the toe.
- The engine already ran a fixed 1/120 s accumulator and Jolt CCD for the wicket and bat.
- Fielders already planned intercepts, dived, rolled catches on the seeded RNG and solved throws with a drag
  correction.

## Small decisions (Sai asked for this list)
1. Baseline and per-step numbers come from the engine-only tool (same engine, seconds instead of hours).
2. Step 1: keyboard strokes' bat speeds x1.04 to compensate the higher drag, the loft x1.08 more so a perfectly timed
   full-power loft (~34 deg) still clears the ~78 m straight rope. Camera strokes are not retuned (measured bat speed).
3. Step 2: per-ball Cs drawn last in the delivery plan (earlier random draws keep their order); 15 % band up to 0.35
   (new) / 0.45 (old); the seam-angle factor peaks at 17.5 deg and is gone by ~44 deg; a laminar fade below Re ~1e5;
   swing test balls carry a seam bowler's backspin; seeded-over tests now allow a wide / no-ball.
4. Step 3 "(est.)" values tuned so the calibrated 130 km/h good-length fixture (within 10 % of Physics V2) still holds:
   - k = 0.4 (plan 0.35): with 0.35 the post-bounce spin was ~20 % high even at the lowest plan friction;
   - e_n kept at the calibrated 0.43-0.6 (plan 0.30-0.45 sent a good-length ball through at shin height, 0.34 m);
   - mu: hard / flat 0.25, green 0.22 (just under the plan's 0.25), slow 0.35, damp 0.4, dry 0.55;
   - seam deviation turns the friction by up to 12 deg x (0.5 + moisture) (plan 3 deg gave 0.6 of the calibrated
     0.96 m);
   - the V3 speed / steepness refinements of e_n and mu are kept as modifiers;
   - pitch wear grows to 1 over 40 overs; footmarks grip up to 60 % harder.
5. Step 4: C_L = 0.8 S capped at 0.32; spin decay 1.5 %/s; spin variations at 20 + 5 x skill rev/s.
6. Step 5: the edge rule replaces the geometric corner normal on the face side, in the analytic sweep and the Jolt
   CCD path (Jolt's mesh normal is kept for the back of the blade).
7. Step 6: the 0.25 s frame cap is in the app's render loop (headless callers still fast-forward); render
   interpolation is in new snapshot fields (ballRender, ballOrientationRender) because snapshot.ball must stay the
   authoritative ball at the snapshot time (camera bat timing); wicket constants moved to config.ts.
8. Step 7: a bail is "completely removed" when more than 1 cm below its seat or 6 cm off home; a stump is out of the
   ground when leaning over 25 deg or its base moved 5 cm; contact with the boards beyond the rope counts as landing
   beyond it.
9. Step 8: OAC hands over to the exact intercept 1.3 s before the catch (from 10-12 m off, OAC alone ended 0.5-1.8 m
   away); OAC gains: depth 12, lateral 3; a fielder within 1.5 m of the rope can leap 0.4 m; a parry sends the ball
   back in at 5 m/s, 3.5 m/s up; one-bounce throws pitch 4-12 m short; throw solutions are cached on quantised inputs.

## Browser check after step 8
tools/overcheck.mjs (over completes, reset OK, no page errors), tools/playfeedback.mjs 6 club (verdicts, no fielders on
the pitch at release, the visible held ball 11.5-11.8 cm from the hand), and e2e game.spec + graphics-budget.spec: all
6 passed (the six-ball over now also fits its 120 s budget: the 0.25 s frame cap runs the game in real time here).

## Open from the bug pass
The soft look of the low follow cameras in play: the drawing buffer stays at full resolution in every phase and no CSS
filter or transform is applied, so it is in the rendered image: most likely texture filtering at grazing angles (ground
anisotropy was raised to 8x balanced / 2x performance in the bug pass); not proven.

## Not verified here
- The Law 19.5 parry and the boards rule have no scripted engine scenario test (they are covered by the boundary
  decision unit tests and by code review only).
- Live camera play with the new bat normal and the 0.25 s frame cap needs a human test.
