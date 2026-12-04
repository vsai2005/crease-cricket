# Foot locking

## Contact model

The tracker estimates contact separately for each foot. It starts each foot
in the planted state and seeds its ground level from the first usable sample.
Lift is the height above that foot's learned ground, with a minimum of zero.

- A released foot plants when lift stays below `FOOT_LIFT_OFF` (0.035 m)
  and speed stays below `FOOT_SPEED_OFF` (0.3 m/s) for `FOOT_DWELL_MS` (100 ms).
- A planted foot releases when lift exceeds `FOOT_LIFT_ON` (0.06 m)
  or speed exceeds `FOOT_SPEED_ON` (0.7 m/s).
- Both transitions require a tracked sample.
- Speed comes from changes in lightly filtered `OneEuro3` positions.
  The speed calculation weights depth displacement by 0.35.

## Ground and lock

- At landing, the tracker locks the foot at its landing position.
- The ground estimate moves halfway toward the landing height (blend 0.5).
  The estimate stays constant while the foot is planted.
- The planted output uses the lock for horizontal position and the learned
  ground for height.
- If horizontal drift exceeds `FOOT_RELOCK_M` (0.15 m), the lock moves 20%
  of the way toward the tracked position per tracked frame.
- On release, the output blends from the lock to the tracked position over
  `FOOT_RELEASE_BLEND_MS` (150 ms).

## Camera mapping

`RootEstimator.toCamera` maps the ankles and hip midpoint to metres relative
to the reference pelvis. It uses the root estimator's raw camera model for
the current frame. The feet and root share that frame without lag from root
filtering. The foot speed filter runs after this mapping.

- `FOOT_MIN_VIS` is 0.55. Ankles below that visibility are treated as hidden.
- `ANKLE_MIN_DROP` is 0.35 m. An ankle less than 0.35 m below the hip
  midpoint is treated as hidden when that midpoint is available.
- Real MediaPipe inference on a rendered avatar reported an ankle at knee
  height. The height check rejects that kind of detection.

## Occlusion

`JointTrack` keeps the last reliable position during occlusion. The state
depends on the time since the last reliable sample.

- `tracked` means the current sample is reliable.
- `estimated` means the sample is missing for less than 250 ms.
- `unavailable` covers gaps from 250 ms to less than 1000 ms.
- `lost` starts at 1000 ms or when there is no reliable sample to hold.

## Rendering and weight distribution

- Tracked feet supply ankle targets for leg inverse kinematics (IK).
  Held targets remain usable in `estimated` and `unavailable` states.
- If a foot has no target or is `lost`, it uses the bat-driven stance.
- Two-bone IK preserves thigh and calf lengths and points the knees forward.
  The bat never moves to accommodate a foot target.
- `BodyState.weight` projects the pelvis onto the horizontal line between
  the foot positions and clamps the value to the range from 0 to 1.
  A value of 0 is over the left foot, and 1 is over the right foot.
  The value is 0.5 when the foot positions are nearly coincident and `null`
  when the root or either foot position is missing.

## Recorded checks

`tests/bodyFeetIdentity.test.ts` contains 15 tests written independently
using the contract. They found four defects that were fixed.

- Speed noise triggered releases.
- Foot positions drifted during crouches.
- The ground estimate ratcheted while planted.
- The player identity check used an incorrect time window.

Real MediaPipe inference on a side-on rendered avatar ran at about 6 to 8
poses per second. The front (left) ankle was tracked in 51 of 91 poses and
planted in 14. The back ankle was tracked in 25 of 91 poses and never planted.
The front leg often hid the back ankle in that view.

## Limitations

- Side-on framing often occludes the back foot.
- Monocular ankle depth is weak. The tracker down-weights MediaPipe's
  relative z.
- Real-human foot-contact accuracy remains unmeasured. It requires a live
  human camera test.
