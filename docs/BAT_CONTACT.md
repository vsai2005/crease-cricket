# Bat–ball contact (live camera batting)

This file did not exist before Stage 5.2, although earlier briefs referred to it. It describes the current implementation in `packages/cricket/livebat.ts` and `CricketGame.batSample` (`packages/cricket/index.ts`).

## One bat transform
`batToWorld` (`packages/bat-tracking`) turns each tracked bat pose into a world grip and tip. It applies the V3 root offset exactly once. Rendering calls it on the latest pose, extrapolated by at most 50 ms. Physics calls it on **every** pose, stamped with that pose's capture time. The visible bat, the hands, the collider and the contact point therefore share one geometry. Only the times differ (see Timing).

## Collider: the visible bat (`BAT_GEOMETRY`, measured from `equipment.glb`)
| Part | Size |
|---|---|
| Handle capsule (with gloves) | from the handle top (−0.12 m above the grip) to the blade shoulder (0.19 m), radius 3.2 cm |
| Blade box | 0.19–0.84 m along the bat (toe at 0.84 m), half-width 5.4 cm (Law 5: 108 mm), half-depth 3.0 cm |
| Regions | handle; upper blade; sweet spot (0.66 ± 0.08 m from the grip); lower blade; toe (last 4.5 cm); inside / outside edge (ball centre beyond the half-width; the edge facing the leg side is inside, mirrored for left-handers); back |

There is no oversized sphere. Easy mode's contact assistance (`assist`, 0.12 m, capped by `MAX_ASSIST` = 0.2 m) widens only the contact *reach* in the sweep, never the geometry. Natural mode uses 0.

## Continuous (swept) collision
For two consecutive trusted bat samples a, b:
- The grip is interpolated linearly. The blade direction is slerped, so the bat keeps its true length while rotating.
- The ball comes from the engine's recorded path, piecewise linear between fixed physics steps.
- Adaptive sub-steps keep every relative displacement under 1.2 cm. Bisection (14 iterations) then finds the **earliest** touching time, so a 35 m/s bat cannot tunnel through a 45 m/s ball.
- The bat face is **estimated**. The pose model does not measure bat roll, so when the sweet spot moves faster than 1.5 m/s across the bat the face leads that motion; otherwise it faces the bowler.
- Interpolation choice: a three-sample curve was tested against a 240 Hz ground truth (400 random arc swings at 7 poses/s). Hit/miss agreement rose only from 89.3 % to 91.8 %, while the median contact-time error grew from 1.7 to 4.7 ms. **The chord is kept.** The remaining disagreement comes from the pose rate (Stage 6).

## Response (impulse model)
- The normal impulse uses a restitution that depends on where the ball hits. It peaks at e = 0.48 at the sweet spot and falls off as exp(−((d − 0.66)/0.24)²) toward the toe and handle, with a floor of 0.18. Edges get ×0.7, the back ×0.6, and the handle 0.12.
- The effective bat mass is I/d² (I = 0.21 kg·m² about the hands), clamped to 0.3–2 kg.
- Tangential Coulomb friction (μ = 0.35) is capped at the rolling impulse. Spin changes with the tangential impulse and is capped at 300 rad/s.
- Bat speed at the contact point = grip velocity + ω × r. It is capped at 35 m/s, because faster readings are tracking noise. Exit speed is capped at 46 m/s.
- Power and direction come **only** from this collision: incoming velocity, bat linear and angular velocity, contact point, normal and face. Shot labels are feedback only. Since Stage 5.2, Easy no longer replays a classified canned shot when the tracked bat misses.

## Timing and fairness
- Every physics bat sample carries its camera capture time (`lagSeconds` = capture→now, measured per frame). The engine rewinds to the checkpoint before a late contact and re-simulates. The display blends the correction.
- Bounds:
  - samples older than **0.5 s** are 'stale' and untrusted
  - rewinds reach at most **0.6 s** back
  - an unstruck outcome waits **0.2 s** for late samples
  - finalised deliveries are never changed
- **Tracking loss (new in 5.2):** each camera frame that was processed but gave no usable bat (hands hidden, another body) inserts an untrusted marker at the last bat position (`batLost`). No contact can then be swept across the moment tracking was lost; before this, a bat reappearing on the other side of the ball scored a hit across a 450 ms gap. Pure inference stalls, where no frame was processed, stay sweepable up to **`MAX_SWEEP_GAP` = 0.6 s**. Real pose intervals measured median 107–173 ms, p95 up to 532 ms, max 705 ms; a 0.3 s cap would have blocked 3–18 % of genuine intervals.
- Low confidence: an untrusted sample (confidence under 0.6, or stale) breaks the sweep on both sides, so it cannot create contact.
- Rejected samples are counted per delivery by reason: `untrusted`, `stale`, `gap`, `lost`, `before-release`, `out-of-order` (`snapshot.debug.rejects`). Only samples inside the contact window count (release to the last contact time + 0.2 s), so a player turning to watch the ball after it passed is not told "tracking lost" for an honest miss. The HUD says "Tracking lost during the ball" when a ball was not hit and samples were rejected, so tracking loss is shown separately from a genuine miss.

## Known limitations
- At about 7 poses/s, a fast swing has one or two samples near the ball. Roughly 1 in 10 fast-swing outcomes differ from a 240 Hz ground truth in simulation. This needs Stage 6 inference speed, not a larger collider.
- Bat roll (face angle about the handle) is estimated, not measured.
- The displayed bat comes from a pose about 110 ms old, extrapolated by at most 50 ms, so on screen it trails the real hands by about 60 ms. Contact is decided at matched capture times, so the screen can show a near-touch that the physics, correctly, calls a miss.
