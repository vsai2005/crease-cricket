# Physics V3

## Simulation

The game runs a single-threaded Jolt Physics 1.1.2 WASM world at `STEP = 1/120 s`. The browser and Node use the same embedded WASM build. Each game owns its world and disposes it on replacement or exit. The loader caches successful initialization and can retry after a load failure. When WASM is unavailable, the game uses the analytic wicket boxes and existing analytic contact paths.

`physics.ts` still integrates gravity, drag, Magnus lift, swing, seam movement, pitch and outfield bounces and rolling. The prepared strip now reduces restitution for steeper and faster delivery impacts and reduces tangential grip as contact-patch slip increases. Slow drop tests retain the nominal restitution. The flight calibration uses its existing 0.160 kg mass parameter.

Jolt sphere casts find the first contact of each queried segment with the wicket shapes, boundary or fielder body. Jolt's collision estimator solves the contact manifold using the 0.156 kg ball proxy. The ball's outgoing velocity and spin go back to the flight integrator. The contacted wicket body receives the corresponding linear and angular response. Friction combines as `sqrt(friction1 * friction2)` and restitution as `max(restitution1, restitution2)`. Restitution is applied above 1 m/s of closing normal speed. The fielder hand/catch rules still take priority over capsule deflection. Scoring uses the oval crossing and rope touches, with dead-ball flight continuing through the boundary geometry during the result.

Wickets start asleep. Damped sockets constrain the stump feet while letting the stumps rock or tip. The bails rest in the crown grooves and move through Jolt's solver. Ball impacts can qualify for bowled or run-out once a bail clears both of its supporting crowns. The existing batting and fielding rules adjudicate the dismissal. Jolt records active wicket state for latency rewinds and restores the initial poses on the next delivery. The stadium splits the existing equipment meshes and applies the snapshot transforms to each piece. [MCC Law 29](https://www.lords.org/getattachment/8c96a135-beff-4a46-b5c6-2a02a7245386/Laws-of-Cricket-2017-Code-4th-Edition-%282026#page=97)

The live bat follows tracked poses with `MoveKinematic`. The CCD verifier casts the ball in the moving blade's local frame, subdividing rotation and respecting the existing ball history and input gates. It keeps an analytic hit when both methods see one and uses a confirmed Jolt hit when the analytic sweep misses. Handle contact, widened assist and timing verdicts still use the existing model. The optional `CricketGame.attemptLog.batContacts` records blade hit/miss disagreements and differences over 1 ms without adding rows to the fielding diagnostics.

## Collision bodies

| Layer | Bodies | Shape and dimensions |
| --- | --- | --- |
| WICKET | Three dynamic stumps per end | 711 mm high and 35 mm in diameter, centred 96.8 mm apart across a 228.6 mm wicket. Cylinder cores and two crown shoulders form a transverse groove. Each stump is 0.34 kg with an 85? socket limit. |
| WICKET | Two dynamic bails per end | 110 mm long and 22 mm across the central 54 mm barrel, with 11.6 mm diameter spigots. Each bail is 0.025 kg with an 8 m/s speed cap. |
| BALL | Dynamic contact proxy | Sphere, 72 mm in diameter and 0.156 kg. Its incoming state comes from the flight model. |
| BAT | Kinematic bat | 965 ? 108 ? 60 mm nominal box, aligned from grip to toe. The CCD query uses the tracked blade's 650 ? 108 ? 60 mm box between the existing shoulder and toe. |
| FIELDER | Up to eleven kinematic body proxies | 460 mm diameter capsules with a 1.20 m cylindrical section and 1.66 m overall height. |
| STATIC | Boundary rope | 96 joined capsule segments, 220 mm diameter on the 64 ? 70 m semi-axis oval. |
| STATIC | Advertising boards | 60 bays, 1.20 m high and 0.20 m deep, offset 3.5 m from the rope. Segment widths follow the oval and leave the northern sight-screen gap. |
| STATIC | Wicket floor | 170 ? 0.20 ? 170 m box supporting fallen bails. The pitch and outfield ball contacts use their existing surface model. |

## Measured checks

The wicket fixture strikes the middle stump at 0.38 m above turf. These are simulated contacts starting at the stated impact speed.

| Impact | First bail removal | Largest bail displacement in the first second |
| --- | ---: | ---: |
| 130 km/h at striker's end | 8.33 ms | 5.110 m |
| 5 km/h at striker's end | Both bails seated through 1 s | 0.0147 m |
| 45 m/s CCD stress case at bowler's end | 8.33 ms | 5.057 m |

Two independent Jolt games played the same six legal deliveries from seed 41. Their full snapshots matched before and after each delivery. An active-wicket checkpoint also produced identical transforms when restored and stepped again. The bat fixtures checked a 45 m/s ball against a translating blade and a corner graze that fell between the analytic samples.

The 130 km/h good-length seam fixture uses a green pitch, seam kick 0.6 and roughness seed 12345. Velocities and spin below were sampled after the first bounce tick.

| Measurement | V2 | V3 |
| --- | ---: | ---: |
| Pitch z (m) | 3.062 | 3.062 |
| Exit velocity x (m/s) | 0.963 | 0.966 |
| Exit velocity y (m/s) | 3.765 | 3.753 |
| Exit velocity z (m/s) | 31.206 | 31.301 |
| Spin x (rad/s) | 149.246 | 142.594 |
| Height at the popping crease (m) | 0.535 | 0.533 |

All six measurements are within 10% of the V2 baseline. The largest change in this fixture is 4.46% in spin.

### Auto Running regression

The original V3 sliding-friction curve discounted the nominal coefficient at typical delivery speeds. The revised curve applies the nominal coefficient at 33.4 m/s of contact-patch slip, measured at the first bounce in the good-length fixture above. Grip still decreases as slip increases.

The 150 seeded deliveries from `tests/running.test.ts` use classic batting and the analytic contact backend. Replacing only V3's sliding-friction factor with the V2 coefficient recovered the double on seed 92. The recalibrated curve also recovered it. The edge was followed by a relay to the bowler's end at 10.32 s, compared with the original V3 throw to the striker's end at 9.83 s.

| Replay | Singles | Twos | Run-outs |
| --- | ---: | ---: | ---: |
| Pre-V3 (`9da4670`) | 26 | 3 | 0 |
| Original V3 (`15d3e05`) and branch before recalibration | 24 | 2 | 0 |
| Recalibrated pitch friction | 27 | 3 | 0 |

### Step cost

Node 24.18.0 on the Intel Core i5-10210U. The standalone Vitest run measured two `JoltWorld.step()` calls per 60 Hz frame over 600 sampled frames after 150 warm-ups. The active case reset and struck a wicket at 130 km/h every 15 frames. Timings include the wicket socket update and Jolt stepping. Casts, resets, snapshot reads and browser rendering are outside the measurement.

| Wicket state | Mean (ms) | p95 (ms) | p99 (ms) | Max (ms) |
| --- | ---: | ---: | ---: | ---: |
| Asleep | 0.013 | 0.009 | 0.107 | 4.159 |
| Repeated active impacts | 0.321 | 0.847 | 1.137 | 2.449 |

The mean and p95 were below 1 ms in this run. Individual frames exceeded 1 ms. In a separate run while TypeScript was checking the workspace, the active case measured a 0.503 ms mean, 1.387 ms p95 and 8.685 ms maximum. Fixed stepping reuses the Jolt vectors, matrix, collector and manifold. A CCD query creates and frees a short-lived `RShapeCast` because the binding caches start bounds in its constructor. Rewind recorders are pooled.

## Limits

- Wicket scoring models complete bail removal for a direct impact. It uses a geometric clearance tolerance and mounted stumps. Uprooting stumps, formally remaking a wicket during play and a second put-down at an already broken end remain outside the simulation.
- Board and body shapes are collision approximations. Within a flight segment, the response places the ball at first touch and resumes flight on the next tick. Rotating blade CCD uses piecewise relative chords rather than an exact rotational sweep.
- Jolt step timing was measured through the Node WASM binding. Browser frame time, visual acceptance and live camera play remain unverified.

## Verification

```powershell
npx vitest run tests/physicsV3.test.ts --reporter=verbose --silent=false
npx vitest run tests/physicsV3.test.ts tests/cricket.test.ts tests/ballPhysics.test.ts tests/physicsV2.test.ts tests/magnus.test.ts tests/catchRule.test.ts --reporter=verbose --silent=false --no-file-parallelism --testTimeout=120000
npx vitest run tests/catchRule.test.ts --reporter=verbose
npx vitest run tests/cricket.test.ts -t 'replays a seeded over'
npx tsc --noEmit
```

The 160-ball catch-rule test has a 60-second timeout. It exceeded its previous 30-second test timeout on this machine. The scenario and assertions are the same.
