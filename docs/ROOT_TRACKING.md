# Root tracking (Motion V3)

`packages/body-tracking/root.ts` (`RootEstimator`) estimates where the player stands in the room, from one ordinary camera. It is independent of the V2 bat coordinates, which stay body-relative.

## Camera model

Image units are image heights, with x multiplied by the aspect ratio. A body at distance Z appears at **s = f / Z** image units per metre, where f = 0.5 / tan(vfov / 2) and vfov = 50° by default.

## Cues

| Quantity | Estimate | Not fooled by |
|---|---|---|
| Lateral X | (hip-mid x − image centre) / s. Exact for a pinhole camera at any distance. | Distance changes |
| Depth Z (torso) | f · 0.5 m / torso image length. The torso vector is rebuilt in perspective from the shoulder–hip relative z (a point dz nearer looks (1 + dz/f)× further from the centre), then a median of 5 rejects spikes. | Turning, knee-bend crouching, leaning toward or away from the camera |
| Depth Z (ground) | Planted ankle image height follows y = yh + K / Z. The horizon yh and constant K are learned online by regressing planted-ankle y on 1/Z_torso over calm, upright frames. The fit is trusted after 20 samples spanning at least 0.25 m of depth. Blended 65 % ground and 35 % torso. | Leaning, crouching |
| Height Y | −(hip-mid y − yh) / s relative to the reference. The reference is recomputed with the **current** horizon, so learning the horizon cannot shift the height. | Stepping (once the horizon is learned) |
| Shoulder offset (for the bat) | Pelvis plus the perspective-corrected torso vector | – |

`toCamera(point)` maps any landmark of the same frame through the same raw model. The feet use it, so the feet and the root share one frame without filter lag.

## Output and mapping

Offsets from the reference, in camera-frame metres: `pelvis`, `shoulders`, the `distance`, `scale` / `stableScale`, the `confidence` and state, the `cue` used, the `horizon`, and the edge warning (left / right / top / bottom / near / far).

`toWorld` (`body-tracking/index.ts`) is the single mapping into the game: world x = −camera x, world z = +camera z. The pelvis is clamped to `PLAY_SPACE` (x ±1.0, z −1.3…+0.45 m, crouch 0…0.55 m), and the physical-to-game scale is 1:1. The bat offset is the clamped root plus the bounded shoulder-minus-pelvis displacement. The engine receives the striker body position (pads and LBW) and, while the striker is set, the crease position: the rearmost tracked foot, or the pelvis + 0.3 m. That means stepping out of the crease makes stumping possible under the existing rules.

## Measured (synthetic 3D person + pinhole camera, `tests/rootTracking.test.ts`)

| Movement | Estimate |
|---|---|
| 0.5 m forward / back | −0.47 / +0.48 m (deadband lag about 2–3 cm) |
| 0.4 m lateral | 0.39 m |
| 0.25 m crouch | y −0.24 m, depth 0.007 m |
| Turn from side-on to facing the camera | < 1 cm translation |
| 30° lean toward the camera (facing it) | pelvis 0.00 m; shoulders z about −0.15 m (the true shift is −0.25 m; relative z is down-weighted to 0.6) |
| Mirrored feed after unmirror | identical to the raw feed |
| A one-frame jump of 1.8 m | moved < 15 cm (slew limit) |
| 62° vfov camera, 0.5 m step | about −0.6 m (scale error, direction kept) |

Real MediaPipe output from a rendered avatar (`tools/v3trace.mjs`):
- Raw distance on a still body ranged 3.03–3.38 m (about ±5 %).
- During a swing it ranged 2.73–3.70 m, because the torso leans and shortens, and MediaPipe's relative z only partly corrects for that.
- After a median of 5 and a **sticky** 10 cm deadband, a still body's bat offset showed 0 cm sideways and 0.9 cm vertical spread. Depth re-settled twice in 16 s by up to about 13 cm.
- The bat offset is built as pelvis + a separately filtered lean vector. Filtering the shoulders and pelvis independently had produced 25 cm of depth spread on the bat.
- These depth figures are the reason Full body is opt-in (beta).

## Limitations

The metric scale relies on the assumed torso length and field of view. The ground cue needs visible, planted ankles and some depth movement to learn. MediaPipe depth is weak. A different camera height or tilt changes the ground fit, which relearns online. No real-human figure exists yet.

## Stage 5.3: depth stability (2026-12-04)

### Reproduction and cause
At tag `stage6-baseline`, real MediaPipe inference of the still avatar clip (`tools/v3trace.mjs`, 25 s) gave a root depth spread of **17.4 cm**; the earlier report said 13 cm. Lateral spread was 0, and the bat's vertical spread was 2.6 cm. The cause is that depth comes from one cue, the torso's image length. Even after a 5-frame median, the distance still had an sd of 6.2 cm (range 24 cm at 3.2 m). It also wanders slowly by about ±10 cm, because MediaPipe's video-mode output is temporally correlated. The 10 cm sticky deadband was exceeded by those excursions. A straight-drive swing and its held follow-through changed the torso image length enough to read as 0.24–0.39 m steps.

### Method (`DepthGate`, `packages/body-tracking/track.ts`)
Depth moves only when **all** of these hold:
1. The 0.5 s median of the raw depth differs from the output by more than **15 cm**, for at least **300 ms**.
2. The torso shape (image lean angle, and shoulder width relative to torso length) matches the shape when depth was last settled. A translation only scales the body; a swing, bend or follow-through changes the shape.
3. The shape is not changing quickly: lean > 0.6 rad/s or ratio > 0.8/s pauses updates during the change and for 0.4 s after.
4. No swing is recognised (`SwingIntent.swinging` from the bat tracker).

Once moving, the output follows the median at up to 2.5 m/s until it is within 3 cm **and** the median itself has stopped moving (at most 2.5 s). Lateral (x) and height (y) keep their previous filters, which were already stable.

### Rejected variants (each measured on real inference)
| Variant | Result |
|---|---|
| Follow persistent offsets above 5 cm (slow re-convergence) | Followed the slow wander: 12.7 cm still spread |
| Adaptive threshold 4σ, σ from residual MAD (2 s / 6 s windows) | A step's own ramp and swing frames between holds inflated σ to 0.11–0.37 m and **blocked real steps** |
| σ from frame-to-frame differences | Underestimates correlated wander: 15.7 cm still spread |
| Hold on raw bat-tip speed | Camera or body motion moves the hands in the image, so it blocked real steps |
| Foot-stepping evidence | The hidden back foot of a side-on batter flickered "moving", keeping the gate open: 21 cm |

### Results (rendered avatar, real MediaPipe lite inference, headed Chrome)
| Clip | Before (stage6-baseline) | After |
|---|---|---|
| Still, depth spread | 17.4 cm (94 poses) | **0.000 m** in two 30 s runs (304 and 322 poses) |
| Still, bat-root depth spread | 17.4 cm | **0.000 m** |
| Moving: 0.5 m camera dolly | followed, plus false swing steps | followed as 0.42–0.50 m; **both swings ignored** (raw distance dipped to 2.64–2.92 m) |
| Moving: 0.4 m sideways step | 0.33 m | 0.33 m (unchanged) |
| Synthetic 0.5 m step: onset delay | – | about 0.6 s after the movement starts (`tests/rootStability53.test.ts` bounds it below 1.2 s) |

### Limits
Without visible feet, depth changes **under 15 cm are not reproduced**, and depth follows real steps about 0.5–1 s late. Lateral and vertical movement are prompt. A stride taken *during* a recognised swing is picked up after the swing. The bat's lateral and vertical position never depend on the depth gate.

### Stage 6 revalidation (final pipeline and render settings)
Re-measuring after the Stage 6 pipeline changes exposed two problems:
1. **The ground-plane cue had silently become active.** The Stage 5.3 foot fix planted the front foot most of the time, so the cue (65 % blend into depth, plus the learned horizon for height) started running on a front ankle that jitters about 11.5 cm per frame. The still clip showed 16.7 cm of depth spread, and the moving clip 0.35 m of vertical spread. **The cue is now off** (`GROUND_CUE = false` in `root.ts`). Height assumes a level camera, with a few cm of bias on forward and back steps.
2. **Depth excursions from slow wander.** An extra condition was added: the 1.0 s median must also differ by **8 cm** (`LONG_STEP`), on top of the 0.5 s median's 15 cm. The root reference is now the **median of the first 12 frames** (it was the mean of 8), after a start-up transient put the reference about 20 cm off in one run.

Final results, same clips, real inference:
| Run | Depth spread | Notes |
|---|---|---|
| Still, run A (30 s, 297 poses) | **0.000 m** | – |
| Still, run B (30 s, 288 poses) | 0.165 m | One move at 5.7 s and a partial return at 12.0 s. Raw distance wandered slowly between 3.21 and 3.40 m |
| Moving clip (30 s) | dolly followed as about 0.47–0.50 m; **all swings ignored**; vertical spread 0.075 m | – |
| Synthetic 0.5 m step | onset under 1.2 s (`tests/rootStability53.test.ts`) | – |

**Honest status:** the ≤ 2 cm target is met in some still runs, but not in every run. Slow monocular-depth wander of about ±10 cm cannot be told apart from a slow 15 cm step using one cue. Further threshold increases would delay real steps past about 1.2 s. **Recommended next step:** add a second, independent depth cue, such as reliable visible feet (once ankle noise is solved) or a head-size cue. Full body stays **beta and off by default**. The bat's lateral and vertical position, which decide most contacts, are unaffected (lateral spread 0.000–0.004 m).
