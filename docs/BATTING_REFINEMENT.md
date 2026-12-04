# Batting refinement (Stage 5.2)

## Reported problems
The batting engine did not feel accurate enough, and bat–ball interactions needed refinement.

## Investigation (evidence, not guesses)
| Suspected cause | How it was checked | Finding | Action |
|---|---|---|---|
| Bat lags the hands during swings | Synthetic swings: filtered bat tip compared with an unfiltered estimate of the same frame (`tests/batFilter.test.ts`); then real MediaPipe inference of a still (rendered) body | **Real.** One Euro beta 0.5 / 0.4 left the tip **17.5 cm** behind at 7 poses/s and **34.5 cm** at 30 poses/s mid-swing. | Beta 6 / 5 was tried first. It fixed the lag, but on real inference it raised the still-body sideways tip spread from 2.80 to 4.66 cm. **Final: 3 / 2.5.** Lag is 9.0 / 15.0 cm, and the real still-body spread is 2.81 cm, the same as before. All swing-detection and false-swing tests pass. |
| Easy mode hits decided by the shot label | Code inspection (`main.tsx` `onSwing` → `engine.swing`) | **Real.** When the tracked bat missed, Easy replayed a canned shot. Direction came from the classified label and power from gesture intensity, not from the contact. | Removed: classification never strikes the ball. Easy keeps the physical, bounded 0.12 m contact reach. |
| A bat "teleports" through the ball after a tracking gap | Deterministic test: two samples 450 ms apart on opposite sides of the ball | **Real.** It scored a hit. A first fix (no sweep across gaps over 0.3 s) was rejected: real pose intervals on this laptop have p95 up to 532 ms, which would have blocked 3–18 % of genuine intervals. | **Final:** every processed frame without a usable bat sends an untrusted marker (`batLost`), so tracking loss breaks the sweep at any interval. Pure inference stalls stay sweepable up to `MAX_SWEEP_GAP` = 0.6 s (max measured 705 ms). Rejections are counted only inside the contact window (`tests/batLost.test.ts`). |
| Tracking loss looks like a missed shot | Code inspection | **Real** (UX): there was no way to tell. | Rejected samples are counted per ball by reason. The result line says "Tracking lost during the ball". Diagnostics list the counts. |
| Straight-line (chord) interpolation between pose samples | 400 random arc swings against a 240 Hz ground truth at 7 poses/s | **Mostly a pose-rate limit.** The chord agrees on hit/miss 89.3 % of the time; a three-sample curve agrees 91.8 % but triples the median contact-time error (1.7 → 4.7 ms). | **Kept the chord**, since no net gain was measured. The fix belongs to Stage 6 (pose rate). |
| Collision geometry, regions, impulse physics | Code review, the existing contact tests, and a Codex-written contract suite with a seeded stress test (`tests/batting52.test.ts`: 21 tests, 1,600 sweeps plus 48 engine deliveries) | **2 real defects:** a separating ("graze") contact still pushed the ball and raised its speed relative to the bat (×1.40 in 12 of 1,309 contacts); the exit-speed clamp could overshoot 46 m/s by float rounding. **2 contract errors in the brief to Codex**, corrected with reasons in the test: incoming speed at the batter (drag slows a 40 m/s release to 36.8 m/s), and separation measured in the pre-impact bat frame (the bat recoils with its effective mass) | Graze push removed (no impulse when separating); clamp has margin. Stress now: max exit 46 m/s, worst bat-frame speed ratio exactly 1 (no energy gain), every contact separating |
| Performance | Node timing | Bat pipeline 0.02 ms per pose (0.06 ms with full body); sweep 0.9 ms median / 1.4 ms p95 per sample; engine step 0.05 / 0.66 ms | No bottleneck |

## Tests
- `tests/batting52.test.ts` (21, Codex from the §46/§47 contract) covers:
  - sweet spot, toe, handle and geometric edges
  - sweet-spot energy transfer
  - stationary block and slow defensive movement
  - fast off-side and leg-side swings, partial and interrupted swings
  - scoop, lofted drive (with a variable launch angle) and horizontal pull
  - face angles
  - fast and spin deliveries
  - 7 Hz continuous collision
  - 30 and 60 cm misses
  - duplicate prevention
  - left/right symmetry
  - unclassified contact (a shot label alone never hits)
  - stale, untrusted and gap rejection
  - root translation, crouch and rotation
  - render-rate independence (30, 60 and 144 Hz)
  - Easy assist bounds
  - the stress run (1,600 sweeps and 48 engine deliveries)
- `tests/batFilter.test.ts` (2): swing lag and stationary jitter limits for the new filter.
- Existing suites pass unchanged (`liveBat`, `batContact`, `batTracking`, `motionV3Batting` and the rest).

## What did not change
- The V2 body-relative tracking, both hands, auto-calibration, Compact/Full, Easy/Natural, free-bat practice.
- The V3 full-body beta. It stays off by default, and the known up-to-13 cm root-depth re-settling (Stage 5) is **not** masked by any collider change. It is left for Stage 5.3.
- The collider geometry, restitution, friction, the swept collision method, latency rewind bounds, rules and scoring.

## Contact feedback
- Audio already distinguished clean contact from an edge.
- The shot card shows contact region, timing (ms early or late), estimated bat speed, exit speed and direction. Values are labelled "est." or "simulated" where they are estimates.
- Tracking loss is now reported per ball.

## Motion Lab / diagnostics
- `?physdiag=1` draws the engine's exact bat collider (trusted or untrusted), the ball collider, contact point, normal, bat velocity and exit velocity, and lists contact time, region, restitution and effective mass. In free-bat practice the Motion Lab's "Bat collider" toggle shows the same collider.
- New: rejected-sample counts, and bowling timing and type.
- Frame-by-frame contact stepping was **not** added. Replays and the physics diagnostics are the current tools.

## Remaining known defects and limits
- Pose rate (about 7/s on the dev laptop) bounds fast-swing accuracy. Stage 6.
- Bat roll is estimated, not measured.
- The on-screen bat trails the hands by about 60 ms while contact is judged at matched capture times (see `BAT_CONTACT.md`).
- The filter trade-off is tuned on synthetic noise. Real-camera jitter should be checked in the human test, and beta revisited if a still bat shakes visibly.
- Full-body beta: root depth can re-settle by up to 13 cm while standing still (Stage 5.3).
